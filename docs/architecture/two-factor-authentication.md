# Two-factor authentication — architecture and deployment contract

> Two-factor authentication merged into `main` in [PR #201](https://github.com/tigran-sargsyan-w/ft_transcendence/pull/201). Review and CI notes below describe the original validation period.

Issue #198 implements optional local two-factor authentication for password and
GitHub OAuth accounts. This is the single-backend development deployment, not
an externally audited production MFA or disaster-recovery system. See also
[Authentication and User Contract](./auth-and-users.md),
[GitHub OAuth](./github-oauth.md) and [Vault secret delivery](./vault-secret-delivery.md).

## Authentication and enrollment

```mermaid
flowchart TD
    A[Password or GitHub OAuth] --> B[Verify first factor]
    B --> C{Local 2FA enabled?}
    C -->|No| F[Create server-side session and sid cookie]
    C -->|Yes| D[Issue short-lived challenge cookie]
    D --> E[Verify TOTP or single-use recovery code]
    E -->|Valid and committed| F
    E -->|Invalid| G[No new authenticated session]
```

Both login methods use `AuthService.completeAuthentication`. A password login
for an enrolled account returns `{data: {twoFactorRequired: true}}` rather than
an authenticated user. The GitHub callback redirects to `/?twoFactor=required`.
Neither branch creates a new `sid` until the second factor succeeds. Pending
challenges cannot authorize the normal session-protected HTTP or WebSocket APIs.

From Profile, a signed-in user requests setup, scans the locally rendered QR
code (or enters the manual secret), and confirms a current TOTP. Password
accounts must confirm their password; OAuth-only accounts must have a session
created less than five minutes ago for initial setup. The enrollment challenge
is bound to the initiating session. Enabling 2FA stores the encrypted secret and
recovery verifiers, consumes the enrollment time step and revokes existing
sessions. The user saves the eight recovery codes and signs in again.

Disabling 2FA requires a valid TOTP or unused recovery code, plus password
confirmation for password accounts. It deletes the credential and its recovery
verifiers and revokes all existing sessions. Session revocation also notifies
the existing real-time gateway. Regenerating recovery codes requires a fresh
TOTP (and password confirmation for password accounts), atomically replaces
all old codes, and does not revoke sessions. OAuth-only users confirm subsequent
settings changes with the second factor rather than a nonexistent password.

## HTTP contract

All paths below are relative to `/api/v1/auth/2fa`. Successful JSON responses
use the existing API data envelope. Code inputs are strings (preserve leading
zeroes and recovery-code case). `password` is required by the service for
password accounts where applicable; it may be omitted for OAuth-only accounts.

| Method and path | Authorization | Request body | Successful response data |
| --- | --- | --- | --- |
| `GET /status` | Session | None | `enabled`, `hasPassword`, `recoveryCodesRemaining` |
| `POST /setup` | Session + reauthentication | `{password?}` | `{secret, uri}`; enrollment cookie |
| `POST /enable` | Session + bound enrollment cookie | `{code}` | `{recoveryCodes}`; clears session and challenge cookies |
| `POST /verify` | Login challenge cookie, no valid session | `{method, code}` | Public user; sets `sid` and clears challenge cookie |
| `POST /disable` | Session + reauthentication + second factor | `{method, code, password?}` | HTTP 204; clears session and challenge cookies |
| `POST /recovery-codes` | Session + reauthentication + fresh TOTP | `{code, password?}` | `{recoveryCodes}` |

`method` is `totp` or `recovery`. The status response never includes stored
secrets. The setup response is intentionally sensitive. Setup and verification
use `Cache-Control: no-store`; the UI displays enrollment and recovery material
only for the current flow. QR rendering uses `qrcode.react`, not an external QR
service. Recovery codes must be saved by the user; they cannot be retrieved
from the database in plaintext later.

| Error code | HTTP status | Meaning |
| --- | --- | --- |
| `TWO_FACTOR_INVALID` | 401 | Invalid or expired challenge or factor |
| `TWO_FACTOR_REAUTH_REQUIRED` | 401 | Password confirmation or a fresh session required |
| `TWO_FACTOR_CONFLICT` | 409 | Credential state changed |
| `TWO_FACTOR_LIMITED` | 429 | Attempt budget exhausted or conflicting verification in progress |
| `TWO_FACTOR_UNAVAILABLE` | 503 | Capacity, crypto, persistence or other internal failure |

DTO validation, session guards and the existing HTTP throttler can return
other standard API errors. Unexpected crypto/library/database exceptions are
mapped to fixed, non-sensitive error messages at the 2FA service boundary.

## Challenges, limits and replay prevention

The backend issues a random 32-byte opaque challenge token in the
`__Host-ft_2fa` cookie (`Secure`, `HttpOnly`, `SameSite=Lax`, path `/`, no
Domain). Only the token hash is stored in the in-memory challenge map; pending
enrollment secrets remain in memory. Login challenges bind to the user and the
current credential generation; enrollment challenges bind to the user and
session hash. Challenges expire after five minutes, with at most one outstanding
challenge per account and purpose. The challenge and account-budget maps each
have a capacity of 1024 entries.

The corrected policy at commit `d8026d9` is a five-minute account/purpose
budget of ten reservations for login verification and a separate ten for
enrollment verification. Each challenge also has a ten-attempt cap. Reservation
occurs synchronously before asynchronous verification, so concurrent requests
cannot consume the same challenge simultaneously. Failed or aborted attempts
retain their charge. Only a committed success refunds its own reservation,
not previous failures; an expired reservation cannot refund a newer budget.
Replacing a challenge or logging out does not reset the account budget.
The window begins when the first reservation creates a budget; it is not a
sliding window. A separate management budget permits ten setup/disable/regenerate
requests per account in five minutes and charges successful operations as well.
The existing HTTP rate limiter (ten requests per minute on its guarded routes)
is independent. Restarting the backend clears in-memory flows and budgets.

TOTP uses `otplib` 13.6.0, a 20-byte random secret encoded as 32 uppercase
Base32 characters, SHA-1, six digits and a 30-second period. The issuer is
`ft_transcendence`. The verifier accepts the current or adjacent time step and
returns the matched step. PostgreSQL atomically consumes only a step greater
than `lastUsedStep`; a successfully used step cannot be accepted again. The
session is issued only after the consumption transaction succeeds.

Eight recovery codes are generated per enrollment or regeneration. Each has a
public random 64-bit selector (16 lowercase hexadecimal characters), a dot,
and an independent random 128-bit private part (22 base64url characters). The
selector locates a single Argon2id verifier. The private part is never stored in
plaintext in PostgreSQL. Consumption deletes the matching verifier atomically;
a used code cannot be replayed, including after a backend restart.

## PostgreSQL and encryption

Migration `20261202120000_add_two_factor_auth` adds:

| Table | Persisted fields and constraints |
| --- | --- |
| `two_factor_credentials` | UUID id, unique userId, encryptedSecret, nonnegative lastUsedStep, enabledAt; user deletion cascades |
| `two_factor_recovery_codes` | selector primary key, credentialId foreign key with cascade, codeHash; indexed credentialId |

The backend database role receives SELECT/INSERT/UPDATE/DELETE on credentials
and SELECT/INSERT/DELETE on recovery codes. Migration ownership and grant
reconciliation stay with the existing migrator/administrator workflow. No
schema-changing privileges are added to the backend. Settings changes and
factor consumption coordinate through the user row lock and transactional
credential generation/conditional update or delete checks.

`two-factor-crypto.ts` uses AES-256-GCM with a random 12-byte nonce, a 16-byte
authentication tag and associated data `ft-transcendence:totp:v1:<userId>`.
The envelope is `v1.nonce.ciphertext.tag` (base64url components). The user ID
binding prevents copying a ciphertext to another user. Key and envelope formats
are validated; a missing, invalid or non-authenticating key fails the applicable
TOTP operation closed. The plaintext user secret is not persisted in PostgreSQL.
The key and decrypted material are necessarily accessible to the trusted
backend process; this does not protect against a compromised backend or host.

## Vault integration

```mermaid
flowchart LR
    A[Vault KV v2] -->|TLS and backend AppRole| B[Vault Backend Agent]
    B -->|0440 rendered key| C[Dedicated backend secret volume]
    C -->|Read-only mount| D[NestJS backend]
    D -->|Encrypted TOTP and hashed recovery verifiers| E[PostgreSQL]
```

| Item | Contract |
| --- | --- |
| Logical KV path | `kv/ft-transcendence/dev/auth/2fa` |
| ACL path | `kv/data/ft-transcendence/dev/auth/2fa` |
| Field | `encryption_key` |
| Format | Canonical base64url encoding of 32 random bytes |
| Application policy | `backend-readonly`, read only |
| Agent output | `/vault/rendered/two_factor_encryption_key`, mode 0440 |
| Backend file | `/run/secrets/backend/two_factor_encryption_key` |
| Configuration variable | `TWO_FACTOR_ENCRYPTION_KEY_FILE` (path, not value) |
| Backend runtime identity | UID 10001, GID 20000 |

The private-network provisioning helper creates the key with CAS=0 when the
KV record is absent and verifies the write by reading it back. Existing valid
values are preserved. No new AppRole, container, volume or operator secret
input is required. The Agent's health check compares the rendered key with
Vault and verifies its format; the bootstrap access probe checks readability
under the backend UID/GID. Backend startup and health checks validate key
availability in the Vault-backed deployment. `--check-vault-secrets` is
read-only. `make start` and `make recover` are not key-provisioning commands.

**Key-loss safety boundary:** do not delete, destroy or replace this KV record.
CAS=0 prevents overwriting an existing record, but if the entire KV record and
its metadata are destroyed, the apply helper can create a different key even
when encrypted credentials already exist in PostgreSQL. It does not check the
credential table before that write. This is not a key-recovery mechanism. If
the key is missing on an enrolled deployment, stop provisioning and escalate
to the infrastructure owner; restore the original key from an authorized secure
backup before resuming. Do not initialize a new key against existing ciphertext.
A joint Vault/database backup and restore plan, and a fail-closed guard for
this destructive scenario, remain separate hardening work.

## Existing deployment upgrade

The following order was exercised on the trusted pre-2FA development stack.
It is an operator-reviewed maintenance procedure, not routine `make start`.
Coordinate downtime; do not run concurrent bootstrap/migration commands.
Verify resource identities, expected Git checkpoint, migration history, Vault
and PostgreSQL readiness and the absence of preexisting 2FA credentials before
initial key provisioning. If the deployment already contains enrolled users,
require the existing key instead; do not use this first-key upgrade procedure.

1. Apply the reviewed backend policy with `--prepare-vault-config`; run
   `--prepare-vault-secrets` only for this first-key upgrade. Verify both with
   the corresponding `--check-*` commands; repeat provisioning only while
   confirming the existing key is preserved.
2. Stop only the verified backend container, quiesce application database
   writes, record existing table counts and create a private PostgreSQL
   custom-format backup outside Git (`umask 077`). Verify its archive inventory
   with `pg_restore --list`; preserve the backup throughout acceptance.
3. Run `python3 scripts/dev/bootstrap_migrations.py plan` and then `apply`,
   followed by `bash scripts/bootstrap.sh --check-migrations`. The generic
   `--prepare-migrations` also plans the backend Agent, which can reject the
   known pre-2FA Agent identity. The direct driver retains the Vault/DB
   prerequisites, migration lock, checksums and grant reconciliation. Do not
   bypass any migration error. Confirm existing row counts, nine migrations
   and the two initially empty 2FA tables.
4. Build backend and frontend images using the validated Compose environment
   (`bootstrap_backend_agent.app_compose`, `safe_env`, `run`). Verify old Agent
   and backend identities using `allow_legacy_2fa=True` only for this known
   transition. Recreate only `vault-backend-agent` with `--no-deps`,
   `--force-recreate`, `--no-build`; wait for strict Agent health and run
   `--check-backend-agent`.
5. Recreate the verified backend, wait for strict health and run
   `--check-backend`; then recreate the verified frontend and run
   `--check-frontend`. Use the same targeted Compose invocation and validated
   environment. Preserve Vault, PostgreSQL, other services and named volumes.
6. Run `make health`, `make check-all` and browser acceptance over HTTPS.
   Stop on any unexpected result; do not use raw Compose or delete volumes
   as a repair. Retain the protected backup until acceptance is complete.

## Fresh deployment and recovery

On a separate fresh supported Ubuntu VM, clone the reviewed branch and run
`make initialize` as the normal user. Refresh the login session if Docker
membership requires it. A configured missing GitHub Client Secret is entered
through the hidden terminal prompt; the 2FA key is generated automatically.
Run `make health`, `make check-all`, and the focused Vault/Agent/migration
checks. Enroll a test account, save recovery codes privately and test login.

On the healthy initialized VM, run `make acceptance` and
`python3 scripts/dev/verify_startup_idempotency.py --initialize --runs 3`.
After a reboot, run `make recover` and enter the original two distinct Shamir
unseal shares only into hidden Vault CLI prompts. Recheck health, readiness,
key delivery and migrations. Test the same existing account and Authenticator
without re-enrollment; verify an unused recovery code succeeds and a previously
consumed code remains rejected. Keep recovery material securely off-VM.

## Recorded acceptance — 2026-12-02

Runtime checkpoint: `d8026d943c192d5bd017481a0e0e8d7a4f3eee72`.
The first browser run reached 15/27 before a rate-limit usability defect was
found: successful verifications consumed the shared account budget. The
corrective commit changed the limit to ten, refunded committed successes and
added four unit and two E2E regression tests. The corrected backend was rebuilt
and only that container was recreated. The corrected browser run passed 30/30.

| Automated suite | Passed / total |
| --- | ---: |
| Backend unit (27 files; 6.98 s) | 260/260 |
| Backend E2E (22 files; 125.11 s) | 281/281 |
| Frontend | 32/32 |
| Infrastructure scripts, bootstrap, benchmarks and Vault offline suites | 1256/1256 |
| Cumulative automated total | 1829/1829 |

The total is cumulative across the recorded suites, not a single CI run at the
final checkpoint. The two backend suites were rerun after the corrective commit;
other unchanged suites were run earlier. Lint and build passed; frontend had
four preexisting lint warnings and a bundle-size warning. The real PostgreSQL
E2E environment applied all nine migrations. Targeted ACL checks and Compose
validation also passed; overlapping tests are not added to the total.

| Existing deployment | Result |
| --- | --- |
| Vault configuration, key creation and repeated provisioning | PASS; existing DB/OAuth credentials preserved |
| Protected PostgreSQL backup | 155661 bytes, mode 0600; archive inventory checked |
| Migration and restricted grants | 9/9 migrations; 126/126 existing application rows by count |
| Controlled Agent/backend/frontend upgrade | PASS; other service uptimes preserved |
| Corrected backend health / readiness | 8/8 (33.9 s) / 8/8 (34.2 s) |
| Corrected browser run | 30/30 |
| Scoped Docker-log inspection | 5/5 services; no tested literal matches |

| Clean VM (Ubuntu 26.04 amd64) | Result |
| --- | --- |
| Initial invocation | Expected session refresh required (28.7 s) |
| First completed initialization | 21/21 stages, 622.2 s; optional Vault UI skipped |
| Health / readiness | 8/8 (28.4 s) / 8/8 (26.5 s) |
| Vault key, Agent and migrations | PASS |
| Browser acceptance | 12/12 |
| Routine startup idempotency | 3/3, 187.9 s; no recorded resource or migration drift |
| Initialize idempotency | 3/3, 300.2 s; no recorded resource or migration drift |
| Reboot recovery | 13/13, 159.1 s; manual Shamir 2-of-3 unseal |
| Post-recovery health / readiness | 8/8 (33.3 s) / 8/8 (28.9 s) |
| Post-recovery browser acceptance | 10/10; original Authenticator and unused codes work, used code rejected |

The three successful browser checklists total 52/52: 30 existing-deployment,
12 fresh-deployment and 10 post-recovery checks. They cover password and GitHub
OAuth login, enrollment, session invalidation, recovery-code single-use and
regeneration, disable and normal application regression. The first interrupted
15/27 run is recorded separately, not added to the passing total.

The backup inventory check is not a restore drill; row counts are not a
byte-for-byte data comparison. Log inspection searched available Docker logs
for the key and `otpauth://` marker over two hours, with optional exact test
setup/recovery values; the operator output did not confirm whether optional
values were supplied. This is not proof of absence of all secret leakage.
Idempotency checks cover resource identities and migration metadata, not every
DB row or Vault KV value. Successful post-recovery TOTP is functional evidence
that the original enrollment remains decryptable.

## Scope and remaining hardening

- One TOTP method plus recovery codes; no SMS, email OTP, WebAuthn, remembered
  devices, mandatory enrollment or account-recovery support workflow.
- Challenges and rate limits are process-local; a restart clears them. A
  replicated deployment would need shared, atomic rate-limit/challenge state.
- No automatic encryption-key rotation, key-version migration or destructive
  key-loss recovery; follow the key-loss safety boundary above.
- Previously reported dependency audit findings remain unresolved. The backend
  production-only audit reported 15 findings (1 moderate, 12 high, 2 critical);
  the full frontend audit reported 13 (6 moderate, 6 high, 1 critical). These
  counts are historical audit output, not proof of exploitability or current
  dependency status. Do not apply unreviewed `npm audit fix` changes.
- The acceptance evidence is for the reviewed development deployment. Team
  review and PR CI remain required; no production security certification is
  implied.

## Implementation references

- `backend/src/modules/auth/auth.service.ts`, `auth.controller.ts`,
  `oauth/oauth.controller.ts`: shared login and session boundary.
- `backend/src/modules/auth/two-factor/two-factor.controller.ts`, `two-factor.service.ts`,
  `two-factor-challenges.ts`, `two-factor-errors.ts`, `two-factor-http.ts`:
  HTTP, enrollment, attempt reservation and management.
- `backend/src/modules/auth/two-factor/two-factor-crypto.ts`, `two-factor-totp.ts`,
  `two-factor-recovery.ts`, `two-factor-persistence.ts`: crypto, verification
  and atomic persistence.
- `backend/prisma/schema.prisma`, migration `20261202120000_add_two_factor_auth`,
  `infra/postgres/reconcile-grants.sql`: schema and privileges.
- `infra/vault/policies/backend-readonly.hcl`, `infra/vault/agent/backend.hcl`,
  `scripts/dev/vault_secrets_helper.py`, `scripts/dev/bootstrap_vault_secrets.py`,
  `scripts/dev/bootstrap_backend_agent.py`, `scripts/dev/bootstrap_backend.py`,
  `compose.yml`: provisioning and delivery.
- `frontend/src/features/auth/components/`: `TwoFactorSettings.tsx`,
  `TwoFactorLogin.tsx`, `RecoveryCodes.tsx`; `frontend/src/features/auth/`:
  `two-factor-api.ts`, `AuthContext.tsx`: frontend flow and transient display.
- `backend/test/auth/two-factor-*.spec.ts`,
  `backend/test/two-factor-auth.e2e-spec.ts`,
  `backend/test/two-factor-persistence.e2e-spec.ts`,
  `tests/integration/test_incident_acl.sh`: automated regression evidence.
