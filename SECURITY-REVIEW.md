# Cerium Sales Tools - STRIDE Security Review

**Review date:** 2026-12-30 (reassessment)

**Scope:** Angular frontend, Express/TypeScript backend, MSSQL database configuration, deployment scripts and containers, Azure AD authentication, RBAC, document handling, and external integrations.

## Summary

Five high-severity areas remain open or require deployment decisions: credentials
in a local environment file, two document-conversion TLS bypasses, document
authorization gaps, and an HTTP-by-default public deployment configuration.
Historical items 5-7 have code or configuration changes, but deployment
verification remains outstanding. The Key Vault integration is currently an
isolated test; credential validity and exposure have not been independently
verified.

No SQL injection finding was confirmed in the routes reviewed. The backend generally uses parameterized `mssql` requests.

## STRIDE Summary Table

| # | Severity | File | Lines | Vulnerability | Confidence |
|---|----------|------|-------|---------------|------------|
| 1 | 🟠 HIGH | backend/.env | 5, 29 | Database and Azure OpenAI credentials are stored in a local environment file; exposure and rotation status are unverified | 10/10 |
| 2 | 🟠 HIGH | backend/src/services/adobe-pdf.service.ts | 67-68, 123-125 | TLS certificate verification is disabled during Adobe PDF API calls, enabling interception or endpoint impersonation | 9/10 |
| 3 | 🟠 HIGH | backend/src/services/convertapi.service.ts | 24-32 | TLS certificate verification is disabled during ConvertAPI calls, enabling interception or endpoint impersonation | 9/10 |
| 4 | 🟠 HIGH | backend/src/routes/api.routes.ts | 928-1018, 1155-1164, 1325-1334, 1548-1598 | Document routes lack consistent application-role or object authorization, and debug endpoints lack role restrictions | 9/10 |
| 5 | 🟡 MEDIUM | backend/src/routes/api.routes.ts | 49-69 | Historical unauthenticated profile-sync vulnerability: code now requires authentication and checks the token email | 9/10 |
| 6 | 🟡 MEDIUM | docker-compose.yml | 38-41 | Historical SQL transport misconfiguration: secure client flags are configured, but production certificate provisioning and connectivity require verification | 9/10 |
| 7 | 🟡 MEDIUM | docker-compose.yml | 52 | Historical mutable production image tags: production image references now use digests; pulls and deployment have not been verified | 9/10 |
| 8 | 🟠 HIGH | nginx.conf | 2 | Default public-facing configuration serves HTTP unless HTTPS termination is separately configured | 9/10 |

## Remediation Status

- **Item 5 — resolved:** `/auth/microsoft/sync` now requires a verified Azure AD bearer token, and the profile email must match the verified token email.
- **Item 6 — configuration changed; deployment verification required:** Docker Compose and generated production environment configuration require SQL encryption and certificate validation. A trusted certificate matching the SQL hostname must be provisioned; live connectivity has not been tested.
- **Item 7 — production references pinned; deployment verification required:** SQL Server, Node.js, and nginx production container references use immutable image digests. Actual image pulls and runtime behavior have not been tested.
- **Items 1-4 and 8 — open:** See the detailed findings and deployment requirements below.

## Azure Key Vault Deployment Requirement

Before deploying, migrate application secrets to
`https://sales-kv.vault.azure.net/` using a dedicated backend managed identity.
The existing Key Vault command is an **isolated test only**; application startup
still reads environment-based configuration. Neither vault access nor migration
of application credentials has been verified by this review.

1. Rotate potentially exposed database passwords and integration API keys;
   investigate prior distribution and Git history without publishing values.
2. Grant the backend managed identity only the secret-read access it needs,
   using the vault's configured access-policy or Azure RBAC model. This identity
   is separate from application users' MSAL identities. Restrict vault networking,
   enable auditing and protect the vault from accidental deletion.
3. Implement and verify backend secret loading before database and integration
   configuration is initialized. Define explicit behavior for unavailable or
   missing secrets; do not silently fall back to stale or insecure credentials.
4. Plan separately for the SQL Server container's initialization and password
   rotation: retrieving a password in the backend alone does not configure the
   SQL Server container or migrate its existing account. Replace `sa` for the
   application connection with a least-privilege account.
5. Test a non-sensitive secret from the actual deployment environment, then
   verify startup, database access, integrations, rotation and restart behavior.
   Remove migrated secrets from deployment environment files, Compose inputs,
   logs and artifacts only after the new flow is working.
6. Plan for `CONNECTION_SETTINGS_KEY` separately: if unset, the connection
   profile service stores its generated key alongside encrypted profile data.
   Keep the key and data in separate access-control boundaries.

## Threat Model

### Assets

- Microsoft 365 identities and authorization decisions
- Customers, quotes, assessments, SOWs, renewals, and E-Rate records
- Database credentials and integration API keys
- Uploaded and generated DOCX/PDF documents
- Azure OpenAI and vendor API capacity

### Trust Boundaries

- Internet users to Nginx and Angular
- Frontend identity and role state to Express API authorization
- Authenticated users to protected API routes
- Express backend to MSSQL
- Express backend to Azure OpenAI, ConvertAPI, Adobe PDF Services, USAC, and TD SYNNEX
- User-supplied DOCX/PDF content to parsing and conversion services

### STRIDE Analysis

#### Spoofing

- Azure AD JWT verification is implemented with tenant, issuer, audience, signature, algorithm, and expiration checks.
- The Microsoft sync route now requires authentication and compares the profile email to the verified token email.
- Database and integration credentials stored in the environment require rotation and centralized secret management.

#### Tampering

- Profile synchronization accepts caller-provided Microsoft profile fields and can update existing profile and admin-user fields.
- Certificate verification bypasses allow network-positioned attackers to alter document conversion traffic or responses.
- Production SQL Server, Node.js and nginx references use pinned digests; update and provenance controls still need to be maintained.
- Global role checks exist for some mutation routes, but object-level ownership and tenant checks are not consistently enforced across document routes.

#### Repudiation

- Security and operational event logging should be verified for authentication failures, profile synchronization, role changes, document downloads, and administrative mutations.
- The static review found no consistent evidence of immutable audit trails for all sensitive operations.

#### Information Disclosure

- Most document, assessment, SOW, and converted-document routes run behind authentication but do not consistently authorize the requested object.
- Debug routes expose raw and branded document files and are not role-restricted.
- Production Compose requires database encryption and certificate validation; the deployed server certificate and connectivity have not been verified.
- The local environment file contains database and Azure OpenAI credential values; their validity and exposure are unverified.
- Default Nginx deployment serves HTTP unless a secure termination configuration is explicitly selected.

#### Denial of Service

- Global, authentication, and AI-specific rate limits are configured.
- Body size is limited to 10 MB.
- External vendor and document-processing calls should still be bounded with request timeouts and concurrency controls to prevent resource exhaustion.

#### Elevation of Privilege

- Authenticated role checks exist for many administrative and destructive operations.
- Several business-object routes rely only on global authentication or omit role/object checks entirely.
- Frontend route guards must not be treated as an authorization boundary because backend enforcement is authoritative.

## Detailed Findings

### 1. Secrets present in backend/.env

**Severity:** 🟠 HIGH  
**STRIDE:** Spoofing / Information Disclosure  
**Confidence:** 10/10

**Evidence**

- `backend/.env` contains `DB_PASSWORD` and `AZURE_OPENAI_API_KEY` values. Their validity and exposure were not verified.
- The file is ignored by Git, but an ignored file can still be included in archives, backups, deployment packages, disk images, or support bundles.
- The repository's deployment scripts create or align environment files and may copy credentials into other local or host locations.

**Risk**

An attacker or unauthorized person obtaining repository or deployment artifacts could use the database or Azure OpenAI credentials according to network and service permissions.

**Recommendation**

1. Rotate both credentials immediately.
2. Remove secrets from local files and Git history where they were committed.
3. Use an approved secret manager or runtime secret injection.
4. Use least-privilege database and Azure OpenAI identities.
5. Add secret-scanning to CI and pre-commit workflows.

### 2. TLS verification disabled for Adobe PDF Services

**Severity:** 🟠 HIGH  
**STRIDE:** Tampering / Information Disclosure  
**Confidence:** 9/10

**Evidence**

- `backend/src/services/adobe-pdf.service.ts:67-68,123-125` temporarily sets `NODE_TLS_REJECT_UNAUTHORIZED=0`.
- The setting is process-wide and changes Node's default verification behavior for concurrent outbound HTTPS operations.

**Risk**

A network-positioned attacker can impersonate the Adobe endpoint or observe and modify document payloads and conversion responses.

**Recommendation**

Remove the bypass. Configure a trusted corporate CA bundle or SDK-specific HTTPS CA if required, and verify Adobe endpoints normally. Consider pinning a CA bundle and removing the process-wide environment mutation.

### 3. TLS verification disabled for ConvertAPI

**Severity:** 🟠 HIGH  
**STRIDE:** Tampering / Information Disclosure  
**Confidence:** 9/10

**Evidence**

- `backend/src/services/convertapi.service.ts:24-32` temporarily sets `NODE_TLS_REJECT_UNAUTHORIZED=0` around conversion calls.
- The setting is process-wide and is restored only after the conversion operation.

**Risk**

Uploaded document contents and vendor credentials are exposed to interception or modification.

**Recommendation**

Remove the bypass and configure trusted certificate authorities explicitly. Add integration-specific TLS configuration and test certificate failures without weakening verification.

### 4. Inconsistent document object authorization and debug artifact access

**Severity:** 🟠 HIGH  
**STRIDE:** Elevation of Privilege / Information Disclosure / Tampering  
**Confidence:** 9/10

**Evidence**

- SOW, assessment, and generated-document list and retrieval routes are behind global authentication but do not consistently enforce role or object ownership.
- Converted-document download and debug routes have no role middleware.
- `converted-documents/debug` lists and downloads raw and branded DOCX files from disk.
- Document mutation routes do not consistently bind the requested object to the authenticated user or permitted customer.

**Risk**

Any authenticated user who knows or enumerates a document ID can attempt to read or mutate documents outside their authorized scope. Debug files can disclose customer content and internal generated artifacts.

**Recommendation**

1. Implement server-side role and object-authority checks for every document route.
2. Scope list and retrieval operations to authorized customers, teams, or ownership relationships.
3. Remove debug routes and debug artifact persistence in production.
4. If debug data is required, restrict it to a dedicated admin role and short-lived private storage.
5. Return generic not-found responses when authorization fails to reduce ID enumeration.

### 5. Microsoft sync previously permitted unauthenticated updates

**Severity:** 🟡 MEDIUM  
**STRIDE:** Spoofing / Tampering  
**Confidence:** 9/10

**Status:** The route now uses `authMiddleware` and rejects a missing or
mismatched token email. Confirm the behavior with deployed authentication tests.
The original unauthenticated update path is no longer present in the reviewed code.

### 6. Production database transport: configuration updated, verification pending

**Severity:** 🟡 MEDIUM  
**STRIDE:** Information Disclosure / Tampering  
**Confidence:** 9/10

**Evidence**

- `docker-compose.yml:40-41` sets `DB_ENCRYPT=true` and `DB_TRUST_CERT=false`.
- `backend/src/config/database.ts:31-32` applies these settings to the SQL connection.
- The production SQL Server certificate, trust chain and hostname have not been verified.

**Risk**

If the SQL server lacks a trusted certificate for the configured hostname,
the secure connection can fail. The client flags alone do not prove a working
or correctly authenticated deployed connection.

**Recommendation**

Provision a trusted SQL Server certificate matching the connection hostname and
verify encrypted connectivity without certificate bypass. Use a private endpoint
and a least-privilege SQL account instead of `sa`.

### 7. Mutable container image tags: production references pinned

**Severity:** 🟡 MEDIUM  
**STRIDE:** Tampering / Supply Chain  
**Confidence:** 7/10

**Evidence**

- `docker-compose.yml:52`, `frontend.Dockerfile`, and `backend/Dockerfile` use digest-pinned images.
- Image pulls, deployed images and supply-chain verification were not tested.

**Risk**

Digest pinning prevents tags from silently changing the selected image, but it
does not establish image provenance, eliminate vulnerabilities, or apply updates.

**Recommendation**

Verify image provenance/signatures, retain an SBOM, and establish a reviewed
digest-update and vulnerability-management process.

### 8. Public deployment defaults to HTTP

**Severity:** 🟠 HIGH  
**STRIDE:** Spoofing / Information Disclosure / Tampering  
**Confidence:** 9/10

**Evidence**

- `nginx.conf:2` listens on HTTP port 80, and `docker-compose.yml:10,17`
  publishes ports and mounts that configuration by default.
- `deploy/setup-env.sh:65,77` accepts or defaults to an HTTP application URL.
- `deploy/nginx-https.conf:11-15` requires certificate files; the included
  self-signed certificate setup is not a trusted public production certificate.

**Risk**

If deployed publicly using these defaults without a separate trusted TLS
terminator, browser traffic, bearer tokens and API data can be intercepted or
modified. Publishing port 443 alone does not configure HTTPS.

**Recommendation**

Require HTTPS for non-local deployment, provision a trusted certificate,
configure HTTPS termination and HTTP-to-HTTPS redirection, and align the
application URL and Azure AD redirect URI. Verify the actual deployed path,
including any upstream load balancer.

## Positive Controls

- Azure AD JWT verification checks issuer, audience, tenant, expiration, RSA signature, and the RS256 algorithm.
- The main API router applies authentication before protected routes.
- Most SQL values use named parameters with `mssql.Request.input`.
- Fixed collection/table names use allowlists in relevant dynamic SQL code.
- JSON and URL-encoded body limits are set to 10 MB.
- Helmet and CORS middleware are enabled.
- Global, authentication, and AI-specific rate limiting is configured.
- Zod validation removes unknown keys in schemas that use `validateBody`.
- Sensitive connection-profile passwords are masked and AES-256-GCM encrypted at rest.
- Technical-resource paths use base-directory containment checks.
- Production error handling suppresses raw error details in global responses.
- Frontend route guards exist, and `/auth/user/:email` includes caller-self/admin ownership logic.

## Static Review Limitations

- This is a risk-focused static reassessment, not an exhaustive audit or proof
  that unreported code is free of vulnerabilities.
- The backend TypeScript build, isolated Key Vault diagnostic tests and 12
  connection-settings tests passed during this reassessment. These are not
  end-to-end security tests.
- No live Azure tenant, database, Nginx, or network configuration was tested.
- Dynamic authorization and IDOR testing was not performed against a running instance.
- Azure AD app-registration settings, redirect URIs, conditional access, and token policies were not independently verified.
- SQL Server encryption, certificate trust, firewall exposure, and container network isolation could not be observed live.
- Third-party SDK behavior was reviewed statically; no network interception test was performed.
- Uploaded or external DOCX/PDF parsing libraries were not fuzzed.
- Secret presence in Git history or deployed host environments was not verified.
- Availability and denial-of-service findings are outside the scope of this static review.
