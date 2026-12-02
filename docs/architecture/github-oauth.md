# GitHub OAuth — authentication and deployment contract

Issue #197. Implementation branch: feat/197-github-oauth.
Acceptance is pending; this document specifies expected behavior, not a passed evaluation.

## Authentication

The existing email/password and server-side session contract remains in place.
GitHub uses Authorization Code Flow with PKCE S256. State, browser binding and
verifier are independently generated. Flows are single-use, expire after five
minutes, are limited to 1024 pending entries and live in the backend process.
A backend restart invalidates pending flows. Multiple backend replicas would
require shared flow storage or appropriate routing; neither is introduced here.

The provider endpoints are fixed HTTPS URLs. Requests reject redirects, have
bounded response size and timeout, and do not forward provider error details.
Only read:user and user:email are requested. The backend verifies the stable
GitHub numeric user ID. New accounts require a verified primary email; matching
a local email never implicitly links an account. Returning users are identified
by the provider ID, not their current email or login name.

OAuth-only accounts have a nullable password hash. Password verification
retains a dummy-hash check and cannot authenticate such accounts. An existing
password account can connect GitHub from Profile > Sign-in methods only after
confirming its password. The linking flow is bound to the initiating session;
a different or expired session is rejected. Unlink also requires password
confirmation. An OAuth-only account cannot unlink its sole login method.

Both login methods pass through AuthService.completeAuthentication and issue
the existing opaque sid cookie. Issue #198 will extend this boundary with 2FA;
no 2FA is implemented here. Provider access and refresh tokens are not stored
in the database or sent to the frontend. The application does not implement
provider-token refresh or revocation; provider tokens expire according to the
provider configuration. Local logout invalidates the application session.

## HTTP contract

All paths below are relative to /api/v1/auth.

| Method | Path | Authorization | Result |
| --- | --- | --- | --- |
| GET | /providers | Public | github boolean; local configuration readiness only |
| GET | /oauth/github/start | Public, no active local session | 303 to GitHub |
| GET | /oauth/github/callback | Public, valid one-use browser-bound flow | 303 to a fixed local destination |
| GET | /oauth/connections | Session | github and hasPassword booleans |
| POST | /oauth/github/link | Session and current password | authorizationUrl and flow cookie |
| DELETE | /oauth/github/link | Session and current password | 204 |

The start and callback routes use no-store and no-referrer headers. The flow
cookie is Secure, HttpOnly and SameSite=Lax, with a five-minute lifetime.
Login success redirects to /dashboard; linking success to /profile?oauth=linked.
Cancellation and failure use fixed local destinations and status markers.
Sensitive OAuth endpoints retain throttling. Provider discovery never tests
external availability. An outage at GitHub must not prevent password login.

## Provider registration and public configuration

Register a GitHub OAuth App once:
https://github.com/settings/developers

- Homepage: https://localhost:8443
- Authorization callback: https://localhost:8443/api/v1/auth/oauth/github/callback
- Disable wildcard redirect matching and device authorization; enable token expiry
  when the provider offers these controls.

Set the public GITHUB_CLIENT_ID in config/development.env. Never put the Client
Secret in that file, Git, an environment variable or an argument. The callback
uses the validated APP_ORIGIN. A changed origin requires matching registration
at GitHub.

Until a public Client ID is configured, password authentication remains
available and OAuth discovery reports false. A registered Client ID is required
for GitHub OAuth evaluation.

## Initial secret provisioning

Run `make initialize` from an interactive terminal. Keep the GitHub OAuth App
Client Secret available privately for the first initialization. During the
existing Vault secrets stage, the helper checks Vault first. Only if a Client
ID is configured and the matching credential is missing will it request:

    GitHub Client Secret (input hidden):

Paste the secret at that prompt and press Enter. Terminal echo is disabled;
initialization refuses input if a foreground terminal or hidden input is
unavailable, or the value is invalid. Ctrl+C cancels the initialization.
Previously provisioned credentials remain intact; rerun `make initialize` to
resume. No host import file, command argument or environment variable is needed.
Never paste the secret into a command line, ticket, chat or test report.

The credential is passed through stdin to a restricted private-network helper,
which uses verified TLS, KV v2 CAS=0, and a read-back check.

Vault record: kv/ft-transcendence/dev/oauth/github
Fields: client_secret and client_id (public binding metadata).

An existing record is preserved. A mismatched Client ID or missing secret in a
configured deployment fails readiness instead of silently overwriting credentials.
The existing backend AppRole is granted read access to precisely this additional
path. Neither the migrator nor the PostgreSQL provisioner receives it.
The existing Backend Agent delivers github_client_secret with mode 0440 in its
rendered volume. NestJS reads /run/secrets/backend/github_client_secret through
the existing read-only mount. No new Vault service, AppRole or secret volume is
required. The previous host import file, if present, is no longer read or
needed by initialization. It is not deleted automatically; handle it according
to operator policy and retain a recoverable credential in secure storage if
needed.

Repeated `make initialize`, normal start, health, check and recovery reuse an
existing valid Vault credential without prompting for the GitHub Client Secret.
Credential rotation and a changed Client ID require a separately reviewed
operator procedure; automatic rotation is not introduced.

## Existing deployment upgrade

Do not reset existing volumes or reinitialize Vault. An existing pre-OAuth
installation requires a reviewed, one-time deployment update:
1. Verify existing service identities, repository state and backup/recovery readiness.
2. Build the new application images; explicitly apply the reviewed Vault policy
   transition, initial secret import, migration and grant reconciliation using
   existing bootstrap stages.
3. Recreate only the verified backend Agent, backend and frontend as needed,
   preserving the existing named volumes. Wait for Agent health before backend
   startup. Routine initialization/start does not silently recreate containers.
4. Verify local readiness, then perform real GitHub browser acceptance.

The policy transition accepts only the exact committed legacy backend policy;
unrelated policy drift fails closed. Legacy container identity acceptance is
available only as an explicit verification argument for a reviewed upgrade;
routine checks retain strict OAuth configuration validation.

## Data and privilege changes

Migration 20261201150000_add_oauth_identities preserves existing users and
sessions, makes passwordHash nullable and creates OAuthIdentity with uniqueness
on (provider, providerUserId) and (userId, provider). The application role has
SELECT, INSERT and DELETE on the new table, not UPDATE, TRUNCATE, REFERENCES,
TRIGGER or MAINTAIN. Existing role grants remain in place. The bootstrap audit
checks ownership and effective privileges.

## Acceptance checklist (not yet executed)

- Backend Prisma generation, lint, unit tests, build; full disposable-DB E2E
  suite including migration from the preceding schema.
- Frontend lint, unit tests and build.
- Infrastructure Python tests, Compose validation and PostgreSQL ACL integration.
- Existing deployment migration, data preservation, local readiness and
  controlled recreation. No changes to unrelated services.
- Real HTTPS browser: first OAuth login, repeat login, logout, cancellation,
  existing-email conflict, explicit link/unlink, password login regression.
- Invalid, expired and replayed state, browser binding, provider outage and
  throttling. Check that logs and evidence contain no sensitive callback query,
  provider token, cookie, secret or password.
- Fresh VM: hidden first input with configured Client ID, repeated initialize
  without prompting, routine health and restart/recovery without GitHub secret
  input; prove persisted identity and local authentication still work. Check
  absent-provider behavior, no TTY, invalid input and cancellation separately.
- Coordinate shared authentication contract with the backend owner before merge.

References: [GitHub OAuth authorization](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps),
[OAuth App registration](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app),
[Vault delivery](./vault-secret-delivery.md), [Auth contract](./auth-and-users.md).
