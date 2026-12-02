# Demo user data seeding (development/evaluation only)

Issue #191. This tooling helps demonstrate User Interaction (IV.1) and
Standard User Management (IV.3). It is not a separately claimed module and
does not start or modify the infrastructure Demo Lab.

## Usage

On an initialized, unsealed local Ubuntu development VM with the current
application running:

```sh
make demo-seed
make demo-seed-status
```

The first command verifies trusted application HTTPS readiness, registers
synthetic accounts, uploads generated PNG avatars through the regular upload
API, creates friend requests/acceptances and sends actual direct messages.
It verifies the resulting dataset before marking local state complete.
Do not interact with newly created demo accounts until initial seeding
finishes. A protected-route probe also detects an older runtime without
the required messaging/user-interaction API before registering accounts.
The second command logs in to confirmed demo accounts and reports current
profiles, avatars, relationships and conversation/message counts among
those accounts. It does not repair or overwrite the data. Both commands
can offer to show verified demo-only credentials in the local controlling
terminal after an explicit yes. Redirected output and CI must never receive
passwords. Status requires temporary authenticated sessions, closed on a
best-effort basis (normal session expiry applies if a response is lost).

## Initial dataset

| Data | Count |
|---|---:|
| Synthetic users | 8 |
| Custom avatars | 6 |
| Default avatars | 2 |
| Accepted friendships | 10 |
| Pending requests | 4 |
| Conversations | 4 |
| Direct messages | 24 |

All emails use the reserved `example.test` domain. Custom avatars are
deterministically generated geometric PNG identicons, normalized by the
existing application into WebP. No external services or images.

| Demo email | Initial role |
|---|---|
| alex.morgan@example.test | Primary A, custom avatar |
| sarah.chen@example.test | Primary B, custom avatar, accepted friend of A |
| marcus.reed@example.test | Initially unrelated to everyone, default avatar |
| emma.laurent@example.test | Incoming request to A, custom avatar |
| daniel.brooks@example.test | Outgoing request from A, default avatar |
| olivia.wells@example.test | Accepted friend of A, chat history |
| noah.patel@example.test | Accepted friend of A, pending request to B |
| maya.singh@example.test | Accepted friend of B, chat history, pending request to A |

Four conversations (Alex/Sarah, Alex/Olivia, Sarah/Maya, Emma/Olivia)
contain six alternating messages each.

## Evaluation walkthrough

1. Initialize the development VM and run `make demo-seed`. Review the
   verified counts and answer yes at the local credentials prompt if needed.
2. Open the configured application HTTPS origin in two independent browser
   profiles. Sign in as Alex and Sarah, respectively.
3. Show public profiles, custom/default avatars, profile editing and avatar
   upload/removal. Search for Demo Marcus and inspect the unrelated profile.
4. On Alex's Friends page, show accepted friends, incoming requests (Emma
   and Maya), and outgoing request (Daniel). Accept/decline/cancel as desired.
5. Open Messages from Friends and a public profile. Inspect existing
   history and send messages both ways in real time. Refresh/reconnect.
6. Observe actual friend presence when Sarah connects/disconnects. Login
   alone does not fabricate online presence; the browser socket drives it.
7. Remove a friendship with history and verify read-only history. Reaccept
   and verify sending works again.
8. Run `make demo-seed` again: it must not restore the initial demo state.
   Use `make demo-seed-status` to inspect the actual changed data.

## Security and state

- The commands use the existing strict development configuration, local
  Docker context, trusted Nginx/backend readiness checks, and the public
  mkcert CA. Connections are pinned to 127.0.0.1 with hostname verification.
  No arbitrary URL, remote Docker context, proxy or redirect is supported.
- No direct SQL, database secret access, new Vault roles, changes to schema,
  WAF exclusions, new services or privileged containers.
- All passwords are independently generated 192-bit random values and
  hashed by the application's Argon2id registration flow. No passwords in
  source, arguments, stdout or CI logs. Local passwords are recoverable
  plaintext, not encrypted storage; protect the operator account and disk.
- State: `${XDG_STATE_HOME:-$HOME/.local/state}/transcendence/dev/demo-seed/`.
  The directory is 0700; credentials.json, manifest.json and seed.lock are
  0600. Files are ownership/type/mode checked and atomically persisted.
  The credentials.json password mapping uses full email addresses for
  convenient copy-and-paste during evaluation. Valid legacy files using
  short account keys are migrated atomically without changing passwords
  or account identities.
  The journal is tied to the checkout and origin; registered UUIDs must
  match authenticated accounts before any subsequent dataset mutation.
- Initial creation is one-shot, with an exclusive local lock and durable
  before/after mutation journal. Completed runs are a no-write, no-login
  application fast path (legacy credential format migration is local only).
  Status separately verifies current data; a completed manifest
  alone is not proof that the database still contains the dataset.
- Existing email conflicts stop creation. The seeder never adopts an
  unknown account, resets passwords or overwrites existing data. Earlier
  confirmed synthetic records may remain after a later collision/failure.
- If initial seeding is interrupted, the journal reports incomplete state
  and status can inspect confirmed accounts. No automatic replay or reset:
  a lost HTTP response is ambiguous, and users may have changed data.
  Missing or invalid credentials are reported; never silently regenerate.
  For a fresh repeatable demonstration use a separately initialized VM,
  not a destructive reset of an existing environment.
- Status counts only relationships and conversations between confirmed demo
  identities, excluding unrelated real users and their content. It is an
  observation over several API reads, not a transactional snapshot during
  concurrent user changes. It fails rather than silently truncate beyond
  the pagination safety bound.

## Rate limits and expected performance

A fresh seed requires eight logins, six avatar uploads, fourteen friend
requests, ten acceptances and twenty-four message sends. These fit the
existing per-route/IP minute limits (10/10/30/30/30) if no other requests
have used those quotas. No mandatory sleep on the healthy fast path.
The seed verifies counts with its existing sessions; no second login round.

An immediately following status invocation or browser login may encounter
the shared login limit. The initial seed can display verified credentials
directly, so status need not be run immediately. On HTTP 429 the CLI allows
one bounded 61s wait per invocation; further rate rejection fails safely.
No retries of ambiguous transport/5xx responses. Initial seed latency
and WAF compatibility must be measured on the target VM; no fixed speed
guarantee is claimed.

## Tests and acceptance

Run focused offline tests without Docker or real accounts:

```sh
python3 -m unittest discover -s scripts/dev -p 'test_demo_seed*.py' -v
make -n demo-seed demo-seed-status
```

### Recorded acceptance — 2026-11-29

Implementation revision: 370929d.

Validated on an existing development VM and a separate freshly
initialized Ubuntu VM.

| Verification | Result |
|---|---|
| Focused demo seeding regression tests | 27/27 PASS |
| Full development infrastructure regression | 947/947 PASS |
| Fresh VM initialization | 21/21 stages completed |
| Fresh VM health | 8/8 PASS |
| Fresh VM readiness | 8/8 PASS |
| Initial dataset counts on both VMs | 7/7 PASS |
| Repeated seeding without duplicate records | PASS on both VMs |
| Actual dataset status verification | PASS on both VMs |
| Credential file ownership and permissions | PASS on both VMs |
| Legacy credential format migration | PASS |
| Full email credentials on fresh installation | PASS |
| Existing VM browser functional acceptance | 18/18 PASS |

Both installations produced the expected eight accounts, six custom
avatars, two default avatars, ten accepted friendships, four pending
requests, four conversations and twenty-four direct messages.

### Measured performance

| Operation | Existing VM | Fresh VM |
|---|---:|---:|
| Initial seeding | 32.834 s | 13.441 s |
| Repeated seeding | 0.118 s | 0.157 s |
| Status verification | 22.307 s | 10.488 s |
| Rate limit waiting during initial seed | 0 s | 0 s |

Measurements are wall-clock observations, including readiness checks
and any interactive confirmation time. They are not performance guarantees.
Legacy credential migration completed in 0.147 s without application
writes, login requests or password regeneration.

### Acceptance scope and limitations

- Manual changed-state preservation was skipped by operator decision;
  the corresponding automated regression test passed.
- Browser acceptance was completed on the existing VM. Repetition on
  the fresh VM was intentionally skipped.
- Fresh VM reboot/recovery testing was skipped because this tooling does
  not modify startup, recovery or persistent infrastructure.
- Backend, frontend, database schema, Vault policies, WAF rules and API
  rate limits were not changed by this issue.
- Non-demo account protection is covered by offline regression tests;
  no exhaustive live audit of unrelated account data was performed.

Local acceptance is complete within the agreed scope.
Final pull request review and CI validation remain required before merge.
