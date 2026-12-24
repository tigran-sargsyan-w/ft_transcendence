# GitHub OAuth — authentication and deployment contract

> GitHub OAuth merged into `main` in [PR #200](https://github.com/tigran-sargsyan-w/ft_transcendence/pull/200). Review and CI notes below describe the original validation period.

Issue #197. Implementation branch: feat/197-github-oauth.
Implementation and scoped runtime acceptance are recorded below. PR CI,
team review and official module evaluation remain separate.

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

Both login methods pass through `AuthService.completeAuthentication`. Since
issue #198, accounts with 2FA enabled receive a short-lived challenge instead
of an authenticated `sid`; the OAuth callback redirects to `/?twoFactor=required`.
The session is issued only after a valid second factor. See the
[2FA contract](./two-factor-authentication.md). Provider access and refresh
tokens are not stored in the database or sent to the frontend. The application
does not implement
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

Set the public GITHUB_CLIENT_ID in config/.env. Never put the Client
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

## Acceptance checklist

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

## Recorded acceptance — 2026-12-02

Issue #197, PR #200, branch `feat/197-github-oauth`.
Results are based on operator-provided terminal output and browser reports.
The final clean-VM runtime checkpoint is
`ace3dc1dd22c69451f1921ebdf41ef89dda15941`. Its working tree was clean before
and after acceptance. Earlier verification below predates this checkpoint;
the exact SHA of the earlier full-suite run is not established in this record.
The subsequent acceptance-record change is documentation-only.

### Earlier automated verification and existing deployment upgrade

The implementation-stage report recorded the following results on 2026-12-01,
before the hidden-input provisioning change and final clean-VM acceptance.

| Check | Result |
| --- | --- |
| Backend unit tests | 236/236 PASS |
| Frontend tests | 29/29 PASS |
| Backend E2E (disposable database) | 264/264 PASS |
| Infrastructure tests | 1236/1236 PASS |
| **Total automated tests in that run** | **1765/1765 PASS; 43 new tests** |
| Backend/frontend lint and build | PASS |
| Fresh database migrations | 8/8 PASS |
| PostgreSQL incident ACL integration | PASS |

The existing development deployment was also upgraded. The migration made
`passwordHash` nullable and created an initially empty `OAuthIdentity` table.
The operator's pre/post migration record reported the following preserved rows:

| Table | Before | After |
| --- | ---: | ---: |
| users | 13 | 13 |
| sessions | 8 | 8 |
| friendships | 15 | 15 |
| user_avatars | 8 | 8 |
| direct_messages | 81 | 81 |
| incidents | 0 | 0 |
| incident_events | 0 | 0 |
| **Total** | **125** | **125** |

Preservation was checked by counts and IDs, not by byte-for-byte comparison.
The existing backend and migrator database credentials were preserved. The
earlier runtime report recorded healthy/readiness checks and successful real
GitHub login, repeat login and cancellation; account linking passed 9/9 checks
and unlinking passed 10/10 checks. These are earlier deployment results, not
new browser checks on the final clean VM.

### Hidden-input change — automated and direct terminal verification

The final provisioning change was tested in the working tree based on
`56cd84580e6c55e8663e6d8b222ad06c2cc9b882`, before its implementation and
subsequent documentation commits. The tested implementation patch was
verified before commit. The following three offline CI-aligned groups passed:

| Suite | Tests | Duration |
| --- | ---: | ---: |
| `scripts/dev/test_*.py` | 993/993 | 33.724 s |
| `tests/benchmarks/test_*.py` | 48/48 | 0.486 s |
| `tests/dev/test_bootstrap*.py` | 50/50 | 0.040 s |
| **Total** | **1091/1091** | **34.250 s** |

The targeted four-module run passed 141/141 tests (1.308 s), including the
GitHub secret helper, child-process handling, unified orchestration and Vault
secrets stages. It overlaps the 1091-test run and is not added to that total.
The earlier 1765-test run is also separate and must not be added to 1091 as a
count of unique tests or represented as a rerun on the final SHA.

Reproduce the offline verification from the repository root:

```sh
bash -n scripts/bootstrap.sh
PYTHONDONTWRITEBYTECODE=1 PYTHONPATH="$PWD/scripts/dev:$PWD/infra/postgres" python3 -m unittest -v test_github_oauth_secret test_bootstrap_process test_bootstrap_unified test_bootstrap_vault_secrets
PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s scripts/dev -p 'test_*.py' -v
PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s tests/benchmarks -p 'test_*.py' -v
PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s tests/dev -p 'test_bootstrap*.py' -v
```

Bash syntax validation and Git whitespace checks passed. Direct foreground
terminal tests using a synthetic secret confirmed hidden input, Ctrl+C exit
status 130 and restored terminal echo. Automated tests cover invalid input,
no usable TTY, unsafe echo fallback, cancellation and existing-record reuse.
The direct function tests are distinct from the full initialization workflow.

### Fresh VM initialization — final runtime checkpoint

Environment: Ubuntu 26.04 LTS (amd64), kernel 7.0.0-43-generic, ordinary user
(UID 1000). Git, Make and Python 3 were installed; Docker was absent. The
checked project state, data and configuration directories were absent, as was
the legacy GitHub Client Secret import file. The branch was cloned and its
HEAD matched the final runtime checkpoint before initialization.

| Operation | Observed result | Duration |
| --- | --- | ---: |
| First `make initialize` | Dependencies installed; session refresh required | 26.6 s |
| Resume after VM reboot | 21/21 stages; INITIALIZATION READY | 567.7 s |
| Vault secrets stage | Hidden GitHub Client Secret prompt; DONE | 28.0 s |
| Initial `make health` | 8/8; DEVELOPMENT HEALTHY | 30.3 s |
| Initial `make check-all` | 8/8; UNIFIED STACK READY | 26.6 s |
| Repeated `make initialize` | 21/21; 20 CACHED, 1 SKIPPED | 70.2 s |

The initial exit status 2 requested a new login session after Docker group
membership was configured. After reboot, initialization continued without
manual dependency installation. The two invocations took 594.3 s in total,
excluding reboot time. The successful invocation included the operator's
secret-entry time. The optional Vault UI stage was intentionally skipped.
Prometheus reported COLLECTOR_SCRAPE_PENDING once and reached readiness
within the existing wait budget; no workaround was needed.

The real GitHub Client Secret was entered only at the hidden terminal prompt
in the Vault secrets stage. No secret appeared in the supplied output. The
old file at `~/.config/ft-transcendence/oauth/github-client-secret` remained
absent. Repeated initialization did not request the secret again.

### Vault delivery and browser acceptance

The read-only `--check-vault-secrets` reported preserved backend, migrator
and GitHub OAuth Vault credentials, with KV v2, ACL and four AppRole checks
passing. `--check-backend-agent` reported BACKEND VAULT AGENT READY, including
PostgreSQL roles, Prisma migrations and readable rendered DSN. The actual
GitHub browser login additionally exercised the delivered OAuth credential;
secret contents were not displayed or compared in the acceptance report.

Operator-reported browser checks through `https://localhost:8443`:

| Scenario | Result |
| --- | --- |
| Browser HTTPS without certificate warning | PASS |
| GitHub login button visible | PASS |
| Redirect to GitHub authorization | PASS |
| Successful OAuth login | PASS |
| Dashboard redirect | PASS |
| Correct profile data | PASS |
| Logout | PASS |
| Repeat GitHub login | PASS |
| Same local account reused | PASS |
| Authorization cancellation | PASS |
| **Total** | **10/10 PASS** |

### Startup and initialization idempotency

Both modes ran on the healthy clean-VM deployment:

```sh
make acceptance
python3 scripts/dev/verify_startup_idempotency.py --initialize --runs 3
```

| Stage | Startup | Initialization |
| --- | ---: | ---: |
| Healthy baseline | 46.1 s | 26.8 s |
| Attempt 1 | 54.2 s | 92.4 s |
| Attempt 2 | 54.0 s | 90.7 s |
| Attempt 3 | 62.9 s | 91.4 s |
| Total | 217.3 s | 301.3 s |
| Result | 3/3 PASS | 3/3 PASS |

Both runs finished 4/4 stages (including the baseline), with no container
recreation, restart or migration history drift. Resource inventory, volume
and network lifecycle metadata and health were checked. These checks do not
compare Vault secret values or application data rows. See
[startup idempotency](../dev-startup-idempotency.md) for the safety boundary.

### Reboot recovery and persistence

After a controlled VM reboot, `make recover` successfully restored the existing
stack. Vault was initialized but sealed; two distinct Shamir shares (2-of-3)
were entered at hidden Vault CLI prompts. GitHub Client Secret was not requested.
The initial application readiness probe reported NOT READY before the recovery
stage resumed existing services; the subsequent checks passed without manual
repair. The recovery output reported REBOOT RECOVERY READY.

| Operation | Result | Duration |
| --- | --- | ---: |
| `make recover` | 13/13 stages completed | 248.5 s |
| Manual Vault unseal (included above) | PASS | 42.9 s |
| Resume existing services (included above) | PASS | 198.8 s |
| Post-recovery `make health` | 8/8 PASS | 26.5 s |
| Post-recovery `make check-all` | 8/8 PASS | 26.4 s |
| Post-recovery `--check-vault-secrets` | GitHub and DB credentials preserved | PASS |

Post-recovery browser acceptance (operator-reported):

| Scenario | Result |
| --- | --- |
| HTTPS without certificate warning | PASS |
| Existing GitHub account retained | PASS |
| GitHub authentication works | PASS |
| Dashboard opens | PASS |
| User data retained | PASS |
| Logout works | PASS |
| No repeated GitHub Client Secret request | PASS |
| **Total** | **7/7 PASS** |

The final Git check reported an empty working-tree status and the same
runtime checkpoint SHA. No repository changes were needed on the test VM.

### Scope decisions and remaining checks

- The clean-VM initialization, real OAuth browser flow, repeated initialization,
  both idempotency modes and reboot recovery passed. No functional blocker was
  observed in the executed scope.
- The full earlier application test suite and existing deployment upgrade were
  not repeated on the final clean-VM SHA. The latest 1091-test run was the
  offline infrastructure regression, not the complete PR CI pipeline.
- No-TTY, invalid-input and cancellation paths are covered by automated tests
  and partially by direct terminal tests, not all by full fresh initialization.
- The final clean VM used configured GitHub OAuth. Separate fresh-VM runs
  without provider configuration, manual password-login regression and
  explicit link/unlink or email-conflict scenarios were not part of its
  10/10 and 7/7 browser checklists. Earlier link/unlink evidence is above.
- Credential rotation, destructive failure injection, production backup and
  restoration, and multi-replica flow storage were not evaluated here.
  Recovery remains operator-assisted (manual Shamir unseal).
- The evidence is limited to the reported checks, not a comprehensive secret
  leakage audit, penetration test or byte-for-byte persistence proof. Never
  include secret values, tokens, cookies, callback queries, DSNs or unseal
  shares in documentation or PR evidence.
- PR CI and team review (including shared authentication contract review)
  remain pending at documentation time. Module credit is subject to school
  evaluation; this acceptance record is not an official evaluation result.

References: [GitHub OAuth authorization](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps),
[OAuth App registration](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app),
[Vault delivery](./vault-secret-delivery.md), [Auth contract](./auth-and-users.md).
