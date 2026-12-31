# RHEL 10 deployment

These instructions support a RHEL 10 x86_64 host. The existing Ubuntu 24.04
deployment remains available. Container images are unchanged; RHEL is the host
operating system, not the base image inside the containers.

To deploy without Docker, follow the
[host-native deployment guide](./NATIVE_DEPLOYMENT.md).

## Prerequisites

- RHEL 10 with enabled BaseOS and AppStream repositories, sudo, and outbound
  access to Docker, npm, Microsoft, and Azure endpoints.
- An x86_64 host for the included SQL Server container, adequate disk space,
  and at least 4 GB RAM recommended.
- Azure AD application registration and its HTTPS redirect URL.
- A trusted TLS certificate for the web endpoint and a trusted SQL Server
  certificate matching the configured database hostname. The SQL container's
  default self-signed certificate is not trusted by the backend configuration.

Docker CE and the Compose plugin come from Docker's RHEL repository. Existing
conflicting packages are not automatically removed: resolve any package
conflicts after reviewing their impact. Membership in the `docker` group grants
root-equivalent access.

## Option A: Docker Compose

```bash
git clone <repo-url> "$HOME/cerium-sales-tools"
cd "$HOME/cerium-sales-tools"
sudo bash deploy/install-docker.sh
bash deploy/setup-env.sh
bash deploy/deploy.sh
```

After Docker installation, start a new login session before running Docker as a
user newly added to the `docker` group. Alternatively, use an appropriately
authorized administrative account. `deploy/deploy.sh --install-docker` also
supports RHEL 10.

The Compose bind mounts use Docker's shared SELinux relabel option (`z`) so
containers can access the configuration, certificate directory, SQL files, and
health-check script on SELinux hosts. Docker changes the host SELinux labels on
these paths, including a custom `NGINX_CONF` if supplied; do not point that
variable at a system-wide file that must retain its existing label. Keep
SELinux enforcing and configure Docker's SELinux support according to your
host policy.

## Option B: Native backend and nginx, with optional SQL container

```bash
git clone <repo-url> "$HOME/cerium-sales-tools"
cd "$HOME/cerium-sales-tools"
sudo bash deploy/rhel/install.sh
```

The installer installs RHEL packages and Docker, optionally initializes a SQL
Server container, and prompts you to configure `backend/.env`. Configure
`src/environments/environment.prod.ts` with the production API URL, tenant,
client ID, and redirect URIs **before** the build. The native SQL initializer
uses the SQL Server image's `sqlcmd`, binds SQL to localhost, and applies the
schema and migrations only when the application database does not already
exist. It refuses to overwrite an existing database or use an unrelated
container with the same name. If initialization fails after creating the
database, inspect and recover it explicitly rather than rerunning initialization
against the partially created database.

To run the stages separately:

```bash
sudo bash deploy/rhel/install-prerequisites.sh
sudo bash deploy/rhel/setup-database-docker.sh  # optional
sudo cp deploy/ubuntu/env.production.example backend/.env
sudo chmod 600 backend/.env
# Configure backend/.env and src/environments/environment.prod.ts.
sudo bash deploy/rhel/build-and-deploy.sh
```

The backend runs as the invoking sudo user by default; set `APP_USER` to an
appropriate account if necessary. The account must be able to read the project
and build the frontend and backend. The backend service reads the environment
file through systemd. The dedicated `cerium-nginx` service serves built files
from `/var/www/html/cerium-sales-tools` and proxies to the backend. The script
refuses to proceed while the distribution's `nginx` service is active or
enabled, rather than changing an existing web server automatically. Review
and stop/disable it yourself, or integrate the app with your existing proxy.

On SELinux-enabled hosts, the native installer restores the web content labels
and enables `httpd_can_network_connect` persistently for nginx's API proxy.
This boolean affects the entire SELinux HTTP domain, not only this app; review
it against your host policy.

## Firewall and HTTPS

After verifying that SSH access is allowed and firewalld is running, run:

```bash
sudo bash deploy/configure-firewall.sh
```

This opens the configured application ports in the default firewalld zone;
adjust the zone and network rules to match your environment. Docker-published
ports can bypass host firewall rules, so also restrict access at the network
perimeter.

The provided web configurations default to HTTP. Before public deployment,
configure a trusted HTTPS reverse proxy or trusted certificates and update the
application URL, CORS origin, and Azure AD redirect URIs. The self-signed
helper is intended for lab use only.

For SQL Server, provision a certificate trusted by the backend whose name
matches `DB_HOST`. Do not bypass certificate validation to make the
connection work. Confirm connectivity before considering the deployment ready.

## Secrets

The application still reads its existing environment files. Before production
deployment, migrate secrets to Azure Key Vault using the backend's managed
identity and verify the SQL container's separate startup-credential workflow.
The Key Vault command documented in `backend/README.md` is only a connectivity
test; it does not migrate application secrets.

## Verification

```bash
sudo systemctl status docker
# Compose deployment:
docker compose ps
docker compose logs backend
# Native deployment:
sudo systemctl status cerium-backend cerium-nginx
curl -f http://127.0.0.1/api/health
```

The health endpoint alone does not verify database access. Check application
logs and a database-backed operation after configuring the SQL certificate.
Neither deployment path has been validated on a live RHEL 10 host in this
workspace.
