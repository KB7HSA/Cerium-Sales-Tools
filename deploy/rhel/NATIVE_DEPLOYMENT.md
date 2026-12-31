# RHEL 10 host-native deployment (no Docker)

This guide runs the whole application directly on RHEL 10:

```
Browser --HTTPS 443--> nginx (static Angular files)
                         \--/api/--> Node.js backend (127.0.0.1:3000) --TLS 1433--> SQL Server
```

It has not yet been validated on a live RHEL 10 host. Run it on a test server
first.

Do not use `deploy/rhel/install.sh`, `install-prerequisites.sh`, or
`setup-database-docker.sh` for this path. They install or require Docker.

## 1. Before you start

| Item | Requirement |
|---|---|
| Server | RHEL 10 x86_64, registered, with BaseOS and AppStream enabled |
| Memory | 4 GB minimum; 8 GB recommended if SQL Server runs on the same host |
| Database | Azure SQL, an existing SQL Server, or SQL Server 2025 CU1 or later on this host |
| DNS and TLS | A hostname (this guide uses `sales.example.com`) with a trusted certificate and unencrypted private key |
| Azure AD | Access to edit the application registration |
| Outbound access | Red Hat repositories, npm, Microsoft packages and sign-in, Azure |

Confirm that the RHEL deployment files and latest application changes are
committed and pushed to the repository you will clone.

## 2. Install packages

```bash
sudo dnf install -y git nodejs npm nginx firewalld openssl policycoreutils curl
node --version    # must be 22.12 or later
```

Leave the distribution `nginx` service disabled. The application installs its
own `cerium-nginx` service.

## 3. Create the service account and get the code

```bash
sudo useradd --system --create-home --home-dir /var/lib/cerium --shell /sbin/nologin cerium
sudo install -d -o cerium -g cerium -m 0755 /opt/cerium-sales-tools
sudo -u cerium git clone <repo-url> /opt/cerium-sales-tools
cd /opt/cerium-sales-tools
```

For a private repository, use a read-only deploy key for the `cerium` account.
Do not put a token in the clone URL.

## 4. Set up the database

Choose **4A** or **4B**, then continue with 4C.

### 4A. Azure SQL or an existing SQL Server

1. Create an empty database named `CeriumSalesTools` with collation
   `SQL_Latin1_General_CP1_CI_AS`.
2. Allow this server's outbound IP address in the database firewall, or use a
   private endpoint.
3. Install the command-line tools (first two commands in 4B step 3).

### 4B. SQL Server 2025 on this host

1. Install and configure SQL Server. The Developer edition is not licensed for
   production; choose an edition that matches your license.

   ```bash
   curl -fsSL https://packages.microsoft.com/config/rhel/10/mssql-server-2025.repo | sudo tee /etc/yum.repos.d/mssql-server-2025.repo
   sudo dnf install -y mssql-server mssql-server-selinux
   sudo /opt/mssql/bin/mssql-conf setup
   ```

2. Give SQL Server a certificate for `localhost`. Use a certificate from your
   internal CA if you have one. The following creates a self-signed certificate
   that is then explicitly trusted, so certificate validation stays enabled.
   Renew it before it expires.

   ```bash
   sudo openssl req -x509 -nodes -newkey rsa:2048 -days 365 \
     -subj '/CN=localhost' \
     -addext 'subjectAltName=DNS:localhost' \
     -addext 'extendedKeyUsage=serverAuth' \
     -keyout /etc/pki/tls/private/mssql.key \
     -out /etc/pki/tls/certs/mssql.pem
   sudo chown mssql:mssql /etc/pki/tls/private/mssql.key /etc/pki/tls/certs/mssql.pem
   sudo chmod 600 /etc/pki/tls/private/mssql.key
   sudo chmod 644 /etc/pki/tls/certs/mssql.pem

   sudo /opt/mssql/bin/mssql-conf set network.tlscert /etc/pki/tls/certs/mssql.pem
   sudo /opt/mssql/bin/mssql-conf set network.tlskey /etc/pki/tls/private/mssql.key
   sudo /opt/mssql/bin/mssql-conf set network.forceencryption 1
   sudo systemctl restart mssql-server

   sudo cp /etc/pki/tls/certs/mssql.pem /etc/pki/ca-trust/source/anchors/cerium-mssql.pem
   sudo update-ca-trust
   ```

   If an internal CA issued the certificate, add the CA certificate to the trust
   store instead.

3. Install the command-line tools (the RHEL 9 repository is Microsoft's
   documented source for RHEL 10) and create the empty database. Enter the `sa`
   password when prompted.

   ```bash
   curl -fsSL https://packages.microsoft.com/config/rhel/9/prod.repo | sudo tee /etc/yum.repos.d/mssql-release.repo
   sudo ACCEPT_EULA=Y dnf install -y mssql-tools18 unixODBC-devel

   /opt/mssql-tools18/bin/sqlcmd -S localhost -U sa -b \
     -Q "CREATE DATABASE CeriumSalesTools COLLATE SQL_Latin1_General_CP1_CI_AS"
   ```

Do not open port 1433 in the firewall.

### 4C. Load the schema (new, empty database only)

**Never run this against a database that holds data.** At least one migration
deletes assessment records.

```bash
cd /opt/cerium-sales-tools
export DB_SERVER=localhost          # or yourserver.database.windows.net
export DB_ADMIN=sa                  # or your database administrator
read -rsp "Database admin password: " SQLCMDPASSWORD; echo
export SQLCMDPASSWORD

(
  set -euo pipefail
  for file in db/mssql-schema.sql db/mssql-triggers.sql db/migrations/*.sql; do
    echo "Applying $file"
    /opt/mssql-tools18/bin/sqlcmd -S "$DB_SERVER" -U "$DB_ADMIN" \
      -d CeriumSalesTools -I -b -i "$file"
  done
)
```

The loop stops at the first error. Fix the cause and start again with an empty
database.

Then create a dedicated application login. Do not run the application as `sa`.
Open an interactive session so the password does not land in shell history:

```bash
/opt/mssql-tools18/bin/sqlcmd -S "$DB_SERVER" -U "$DB_ADMIN" -d CeriumSalesTools
```

For **SQL Server**:

```sql
CREATE LOGIN cerium_app WITH PASSWORD = '<strong-password>';
CREATE USER cerium_app FOR LOGIN cerium_app;
GO
```

For **Azure SQL**, use a contained user instead:

```sql
CREATE USER cerium_app WITH PASSWORD = '<strong-password>';
GO
```

Then, for either:

```sql
ALTER ROLE db_datareader ADD MEMBER cerium_app;
ALTER ROLE db_datawriter ADD MEMBER cerium_app;
ALTER ROLE db_ddladmin ADD MEMBER cerium_app;
GRANT EXECUTE TO cerium_app;
GO
EXIT
```

`db_ddladmin` is required because the backend creates or alters some tables at
runtime. Finish with `unset SQLCMDPASSWORD`. For a local server, create a
separate administrator login and then disable `sa`.

## 5. Configure the backend

```bash
cd /opt/cerium-sales-tools
sudo install -o cerium -g cerium -m 0600 deploy/ubuntu/env.production.example backend/.env
sudo -u cerium vi backend/.env
```

| Setting | Value |
|---|---|
| `DB_HOST` | `localhost`, or your database server's full name (must match its certificate) |
| `DB_USER` / `DB_PASSWORD` | `cerium_app` and its password |
| `DB_ENCRYPT` / `DB_TRUST_CERT` | `true` / `false` |
| `SERVER_HOST` | `127.0.0.1` |
| `CORS_ORIGIN` | `https://sales.example.com` (no trailing slash) |
| `AZURE_AD_TENANT_ID` / `AZURE_AD_CLIENT_ID` | From the application registration |

Add these lines:

```
# Encrypts saved database connection profiles; generate with: openssl rand -hex 32
CONNECTION_SETTINGS_KEY=<random-value>
# Only for a self-signed or internal-CA SQL certificate
NODE_EXTRA_CA_CERTS=/etc/pki/tls/certs/mssql.pem
```

For an internal CA, point `NODE_EXTRA_CA_CERTS` at the CA certificate. Omit it
for Azure SQL. systemd and Node parse this file differently for quotes and
special characters, so use long passwords made of letters, digits, `-`, and `_`.
Add optional Azure OpenAI and ConvertAPI settings if you use those features.

## 6. Configure the frontend

This writes `src/environments/environment.prod.ts`. It needs only Node.js, even
though the script's header mentions Docker.

```bash
sudo -u cerium env \
  APP_URL=https://sales.example.com \
  AZURE_AD_TENANT_ID=<tenant-id> \
  AZURE_AD_CLIENT_ID=<client-id> \
  node deploy/write-frontend-env.mjs
```

In the Azure portal, open the application registration and add these under the
**Single-page application** platform:

- `https://sales.example.com/auth-callback`
- `https://sales.example.com/signin`

## 7. Build and deploy

```bash
cd /opt/cerium-sales-tools
sudo APP_USER=cerium bash deploy/rhel/build-and-deploy.sh
curl -f http://127.0.0.1/api/health
```

The script installs npm dependencies, builds both applications, copies the
frontend to `/var/www/html/cerium-sales-tools`, sets SELinux labels and
`httpd_can_network_connect`, and starts `cerium-backend` and `cerium-nginx`.
Keep SELinux enforcing.

## 8. Enable HTTPS

Complete this before opening the firewall. Microsoft sign-in does not work over
plain HTTP from a remote browser.

1. Install the certificate (full chain) and key:

   ```bash
   sudo install -m 0644 fullchain.pem /etc/pki/tls/certs/cerium.pem
   sudo install -m 0600 privkey.pem /etc/pki/tls/private/cerium.key
   sudo restorecon -v /etc/pki/tls/certs/cerium.pem /etc/pki/tls/private/cerium.key
   ```

2. Create `/etc/nginx/cerium-nginx-tls.conf` with `sudo vi`. This is a separate
   file because each deployment overwrites `cerium-nginx.conf`.

   ```nginx
   user nginx;
   worker_processes auto;
   error_log /var/log/nginx/cerium-error.log;
   pid /run/nginx.pid;

   events {
       worker_connections 1024;
   }

   http {
       include /etc/nginx/mime.types;
       default_type application/octet-stream;
       sendfile on;
       server_tokens off;
       access_log /var/log/nginx/cerium-access.log;

       server {
           listen 80 default_server;
           listen [::]:80 default_server;
           server_name sales.example.com;
           return 301 https://sales.example.com$request_uri;
       }

       server {
           listen 443 ssl default_server;
           listen [::]:443 ssl default_server;
           http2 on;
           server_name sales.example.com;

           ssl_certificate     /etc/pki/tls/certs/cerium.pem;
           ssl_certificate_key /etc/pki/tls/private/cerium.key;
           ssl_protocols TLSv1.2 TLSv1.3;

           root /var/www/html/cerium-sales-tools;
           index index.html;
           client_max_body_size 20m;

           add_header Strict-Transport-Security "max-age=31536000" always;
           add_header X-Content-Type-Options "nosniff" always;

           location /api/ {
               proxy_pass http://127.0.0.1:3000/api/;
               proxy_http_version 1.1;
               proxy_set_header Host $host;
               proxy_set_header X-Real-IP $remote_addr;
               proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
               proxy_set_header X-Forwarded-Proto $scheme;
               proxy_read_timeout 120s;
           }

           location / {
               try_files $uri $uri/ /index.html;
           }

           location ~* \.(js|css|png|jpg|jpeg|gif|ico|svg|woff|woff2|ttf|eot)$ {
               expires 7d;
               add_header Cache-Control "public, immutable";
               add_header Strict-Transport-Security "max-age=31536000" always;
               add_header X-Content-Type-Options "nosniff" always;
               try_files $uri =404;
           }
       }
   }
   ```

3. Point the service at it with a systemd override:

   ```bash
   sudo install -d /etc/systemd/system/cerium-nginx.service.d
   sudo tee /etc/systemd/system/cerium-nginx.service.d/tls.conf >/dev/null <<'EOF'
   [Service]
   ExecStartPre=
   ExecStartPre=/usr/sbin/nginx -t -c /etc/nginx/cerium-nginx-tls.conf
   ExecStart=
   ExecStart=/usr/sbin/nginx -c /etc/nginx/cerium-nginx-tls.conf -g "daemon off;"
   EOF
   sudo /usr/sbin/nginx -t -c /etc/nginx/cerium-nginx-tls.conf
   sudo systemctl daemon-reload
   sudo systemctl restart cerium-nginx
   ```

## 9. Open the firewall

Confirm SSH is allowed **before** reloading, so you do not lock yourself out.

```bash
sudo systemctl enable --now firewalld
sudo firewall-cmd --permanent --add-service=ssh
sudo firewall-cmd --permanent --add-service=http
sudo firewall-cmd --permanent --add-service=https
sudo firewall-cmd --reload
sudo firewall-cmd --list-all
```

Leave ports 3000 and 1433 closed. Apply matching rules to any cloud network
security group.

## 10. Create the first administrator

New users are assigned the `pending` role. Sign in once at
`https://sales.example.com`, then run the following as the database
administrator, connected to `CeriumSalesTools`:

```sql
UPDATE dbo.AdminUsers SET RoleName = 'admin' WHERE Email = N'you@yourdomain.com';

UPDATE r SET Permissions = 'view,create,edit,delete,admin'
FROM dbo.UserRoleAssignments r
JOIN dbo.AdminUsers u ON u.Id = r.UserId
WHERE u.Email = N'you@yourdomain.com';
GO
```

Sign out and back in.

## 11. Verify

```bash
sudo systemctl status cerium-backend cerium-nginx --no-pager
sudo journalctl -u cerium-backend -n 50 --no-pager    # expect "Connected to SQL Server"
curl -f https://sales.example.com/api/health
sudo ss -tlnp | grep -E ':(80|443|3000|1433)\b'
```

The health check does not test the database. Also sign in and open a page that
loads data, such as Customers. Reboot once and confirm that all services return.

## 12. Azure Key Vault (test, then migrate)

The application still reads secrets from `backend/.env`. For a server in Azure:

1. Enable the VM's **system-assigned managed identity**.
2. In the `sales-kv` vault, grant that identity the secret **Get** permission.
3. Create a test secret, then run:

   ```bash
   cd /opt/cerium-sales-tools/backend
   sudo -u cerium npm run keyvault:test -- <test-secret-name>
   ```

A server outside Azure needs Azure Arc or another approved identity method.
Moving secrets out of `backend/.env` requires an application change that has not
been made yet.

## Updates and rollback

Back up the database, `backend/.env`, and `backend/data/` first. Then:

```bash
cd /opt/cerium-sales-tools
git rev-parse HEAD                                    # record for rollback
sudo -u cerium git checkout -- src/environments/environment.prod.ts
sudo -u cerium git pull --ff-only
# Repeat step 6.
sudo APP_USER=cerium bash deploy/rhel/build-and-deploy.sh
```

Apply only the **new** files in `db/migrations/`, one at a time, after reviewing
each. To roll back the code, check out the recorded commit, repeat step 6, and
rerun the deployment script. Restore the database backup if a migration must be
reversed.

## Troubleshooting

| Symptom | Check |
|---|---|
| Deploy script says nginx is running or enabled | `sudo systemctl disable --now nginx`, if nothing else uses it |
| `502 Bad Gateway` | `journalctl -u cerium-backend`; `getsebool httpd_can_network_connect` |
| Backend exits at start | Azure AD IDs are missing from `backend/.env` |
| Database certificate error | `DB_HOST` matches the certificate name; `NODE_EXTRA_CA_CERTS` is correct. Keep `DB_TRUST_CERT=false` |
| `403` on the web page | File permissions and `sudo restorecon -RF /var/www/html/cerium-sales-tools` |
| Sign-in redirect error | Redirect URIs and `APP_URL` match exactly; rebuild after changes |
| SELinux denial | `sudo ausearch -m avc -ts recent` |
| Shell script reports `\r` errors | The files were copied from Windows; use `git clone` instead |

## Security items still open

This deployment does not by itself resolve the open findings in
[SECURITY-REVIEW.md](../../SECURITY-REVIEW.md). Review them before production use.
