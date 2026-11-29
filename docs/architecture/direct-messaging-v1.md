# Direct Messaging v1

**Status:** implementation and runtime acceptance completed for #190.
Final review, pull request and CI validation are pending.
Not a claim of official Subject validation.

**Subject:** IV.1 Web — Allow users to interact with other users (Major, 2 points).
Together with the existing profiles and accepted-friends workflows, private text
messaging completes the intended functionality. Incident Room chat (#181), group
chat, attachments, edit/delete, reactions, typing, read receipts and the
Advanced Chat module are outside this scope.

## User experience and access

The authenticated Messages page (`/messages`, selected peer: `?user=<UUID>`)
lists existing conversations and accepted friends. Friends and Public Profile
provide a Message link for accepted friends. No new session, socket, container
or external port is required.

Only accepted friends may create messages; both participants can retain and
read any existing history after friendship removal. Former friends with
history cannot send new messages until the friendship is accepted again.
Pending requests without history and unrelated users have no access.
The caller's identity comes exclusively from the authenticated session.
The target is a user UUID, not a raw room name or friendship ID.

## Data and consistency

`direct_messages` has a server UUID, sender and recipient user FKs, a client
UUID idempotency key, plain-text content (1–2000 Unicode code points), and a
server-generated creation timestamp. Preserve whitespace within non-blank
content; reject NUL and unpaired UTF-16 surrogates. Database constraints
reject self-messages, blank content and duplicate (senderId, clientMessageId).
Two directional composite indexes support participant history and its
(createdAt, id) ordering. No separate conversation table is necessary in v1.

Foreign keys restrict user deletion and ID changes while messages exist.
Friendship removal does not cascade to messages. A future explicit account
deletion/GDPR policy is required if account deletion is implemented.

A new message checks and locks the canonical accepted friendship with
`SELECT ... FOR SHARE` in the same Read Committed transaction as insertion.
Removal either wins before the lock (reject send) or waits for the send to
commit. Identical retries are recognized before friendship authorization
because they return a previously stored message, not a new write.
Concurrent retries use INSERT ON CONFLICT DO NOTHING and a subsequent lookup;
a reused key with changed recipient or content is a 409. Broadcast only
after successful commit, and only for a newly created row.

The existing migrator role owns the table. The runtime role receives SELECT
and INSERT only, not UPDATE, DELETE, TRUNCATE or schema modification.
Grant reconciliation and bootstrap ownership/ACL audit include the new table.
Use reviewed migration/bootstrap procedures; do not use db push, reset,
delete volumes or manually grant privileges to bypass checks.

## HTTP API

All paths below are relative to `/api/v1`. Existing HttpOnly session cookie,
same-origin HTTPS, JSON-only writes, response envelopes and strict DTO
validation apply. Explicit untrusted Origin or Fetch Metadata on send is
rejected. Non-browser clients may omit browser metadata. Responses are
`Cache-Control: private, no-store`.

| Method | Path | Response |
|---|---|---|
| GET | /messages/conversations?limit=50&before=UUID | 200, { items, nextCursor } |
| GET | /messages/:userId?limit=50&before=UUID | 200, { canSend, messages, nextCursor, hasMore } |
| POST | /messages/:userId | 201 new message; 200 identical retry |

A message is `{ id, senderId, recipientId, clientMessageId, content, createdAt }`.
All IDs are UUIDs, timestamps are ISO 8601 UTC. Send only
`{ clientMessageId, content }`; the server determines sender and recipient.
Each conversation summary contains `{ user: { id, displayName, avatarUrl },
canSend, lastMessage: { id, senderId, content, createdAt } }`.
No private email, password hash or session information is returned.

Both reads default to 50 items (range 1–50) and return newest first, using
descending (createdAt, id). The opaque before cursor is a message UUID
from a previous page; verify membership in the requested history or in
the caller's own messages. nextCursor is null at the end. History ordering
is stable for existing rows; conversation-list ordering may change as new
messages arrive, so refresh the list after changes/reconnect.

Errors: 400 VALIDATION_ERROR for invalid input, cursor or self-send;
400 BAD_REQUEST for malformed HTTP input; 401 UNAUTHORIZED for missing or
expired session; 403 INVALID_ORIGIN for untrusted browser metadata;
404 CONVERSATION_NOT_FOUND for an unavailable conversation; 409
MESSAGE_ID_CONFLICT for changed content/recipient under an existing key;
429 TOO_MANY_REQUESTS when throttled. The send limit is 30/min per client
IP; each read route is 120/min per client IP, using existing throttling.
Shared IPs share limits. No per-user distributed rate limiter in v1.

## Realtime and recovery

Use the existing authenticated Socket.IO provider and gateway.
Server-only event `message:created` uses the standard
`{ event, payload, timestamp }` envelope, with the full message as payload.
Deliver only to server-assigned `user:<senderId>` and
`user:<recipientId>` rooms (all active tabs/sessions).
There are no client messaging socket commands and no changes to incident
room subscriptions. Session revocation/expiry remains managed by the
existing gateway.

Attach listeners before loading history; merge REST and events by message
ID, sort ascending for display, and reload history on reconnect/focus.
For a long disconnect, page back to the oldest previously loaded boundary
to reconcile missed messages. A failed send retains its draft and UUID
while that conversation stays mounted; retry with the same key. Leaving
the page discards unsent local drafts; after an uncertain send and reload,
inspect persisted history before composing a new send.

PostgreSQL is authoritative; no durable event outbox, delivery receipts,
end-to-end encryption or cross-instance pub/sub. A process crash between
commit and broadcast may delay visibility until REST reconciliation.
The current WAF stays enabled; attack-looking content may be rejected by
CRS. Render accepted text as text, never HTML. Do not weaken rules to
make a demonstration pass. No raw message content in messaging service
logs; existing minimal WAF audit logging remains in force. See recorded
checks for the limited live log confidentiality verification.

## Verification and evaluation

Use a disposable E2E database for automated backend tests, never a live
Vault-backed development database with existing user data. Follow the
existing E2E environment and CI setup in .github/workflows/ci.yml.

From the repository root:

```sh
(cd frontend && npm ci && node --no-experimental-strip-types --import ./tests/register-typescript.mjs --test tests/user-management-*.test.mjs tests/messaging-*.test.mjs && npm run lint && npm run build)
(cd backend && npm ci && npm run prisma:generate && npm run lint && npm run test && npm run build)
python3 -m unittest discover -s scripts/dev -p 'test_bootstrap_migrations.py' -v
bash tests/integration/test_incident_acl.sh
```

After provisioning a separate disposable PostgreSQL E2E database with
its own DATABASE_URL (no Vault credentials), apply migrations and run
`npm run test:e2e -- --no-file-parallelism` from backend. The ACL script
uses a separate uniquely named, ephemeral PostgreSQL Docker container.

For live acceptance use the configured HTTPS/WAF origin and two
independent browser profiles plus a third unrelated user:

1. Sign in A, B, C. Create/accept a friendship between A and B.
2. A opens Messages from Friends; B opens it from A's profile.
3. Exchange text both ways. Check live updates in a second tab; reload
   and sign out/in to verify persisted history. C must not see the conversation.
4. Send exactly 2000 code points; reject empty/blank/2001-code-point drafts.
   Verify safe literal rendering for benign markup; malicious probes may be
   blocked by the WAF and must not execute or weaken WAF rules.
5. Load history beyond 50 messages; create new messages while paging.
   Disconnect B, send messages to B, reconnect B and check missed history.
   Test retry after a lost HTTP response, matching message ID once only.
6. Remove friendship; both participants retain history, neither can send.
   Reaccept; the same conversation can continue. Verify outsider and
   forged-sender rejection, session revocation, rate limit and no new
   console JavaScript errors during normal operation.
7. Verify existing profiles, avatars, friends, presence and incident/topology
   functionality. Use a unique synthetic text marker to check application
   and WAF logs for inadvertent content leakage without printing raw logs.
8. Test existing-database migration with preserved data, least-privilege
   grants, clean Ubuntu VM initialization, make health, make check-all,
   make acceptance, reboot and make recover. Verify history persists.

The feature branch does not include demo seeding (#191).
Do not mark any runtime acceptance or CI check as passed without running it.

### Recorded checks

Acceptance performed on 2026-11-29 at implementation revision `5abab60`.

#### Automated verification

| Check | Result |
|---|---|
| Prisma schema validation and client generation | PASS |
| Backend lint and build | PASS |
| Backend unit tests | 213/213 PASS |
| Backend E2E tests (disposable PostgreSQL 18) | 232/232 PASS |
| Frontend tests using the project CI loader | 18/18 PASS |
| Frontend lint and build | PASS (four existing lint warnings) |
| Development infrastructure unit tests | 920/920 PASS |
| Vault infrastructure unit tests | 155/155 PASS |
| PostgreSQL ACL integration regression | PASS |
| Total automated unit/E2E tests | 1538/1538 PASS |

The ACL integration test verifies migration ownership, database
constraints, grant reconciliation and runtime SELECT/INSERT access
without UPDATE, DELETE or unauthorized schema changes.

#### Existing-environment acceptance

- PostgreSQL backup created and verified through an isolated restore.
- Pending migration applied without resetting existing data or Vault.
- HTTPS API smoke checks: 6/6 PASS.
- Basic messaging: 11/11 PASS.
- Authorization and security: 14/14 PASS.
- Validation and realtime synchronization: 17/17 PASS.
- Pagination UI: 6/6 PASS.
- Live API security and rate limiting: 10/10 PASS.
- Lost HTTP response and UI retry: 9/9 PASS.
- Cross-origin rejection: PASS.
- Synthetic message marker absent from inspected backend and WAF logs.
- Health and readiness checks: 8/8 PASS each.
- Startup idempotency: 3/3 PASS.

The lost-response test simulated a client-side network failure after
the server committed the message. Retrying preserved the original
message ID and produced no duplicate database row.

#### Clean-room acceptance

Platform: separate Ubuntu 26.04 LTS VM, fresh repository clone,
without importing existing project data or credentials.

- Fresh initialization: 21/21 stages completed, optional Vault UI skipped.
- All database migrations applied successfully.
- Health and readiness checks: 8/8 PASS each.
- Routine startup: 8/8 stages completed.
- Startup idempotency: 3/3 PASS.
- Functional acceptance: 17/17 PASS, including browser HTTPS,
  registration, friendship, messaging, reconnect synchronization,
  mobile viewport and basic keyboard accessibility.
- Full VM reboot and Vault-backed recovery: 13/13 stages completed.
- Post-recovery health and readiness: PASS after a transient
  Prometheus readiness failure.
- Post-recovery functional acceptance: 8/8 PASS.
- Existing accounts, friendships and message history preserved.
- Bidirectional realtime messaging operational after recovery.

#### Acceptance summary

- Automated unit/E2E tests: 1538/1538 PASS.
- Counted live functional checks across both environments: 98/98 PASS.
- Startup idempotency across both environments: 6/6 PASS.
- Existing and fresh database migration scenarios: PASS.
- Reboot recovery and message persistence: PASS.

#### Observations and remaining verification

- An initial clean-room attempt was blocked by a Docker Engine
  BuildKit/bbolt startup panic. The fresh installation succeeded
  on a subsequent attempt without project code changes. The underlying
  cause of the Docker failure was not established.
- The first post-recovery health check failed at Prometheus.
  Standalone verification and repeated health/readiness checks
  succeeded without intervention. Follow-up: #192.
- Log confidentiality verification covers the inspected synthetic
  marker and observation window, not every possible logging path.
- Mobile viewport and keyboard checks are not a full accessibility audit.
- Session revocation is covered by automated E2E tests.
- A separate exhaustive incident/topology browser regression was
  not recorded as part of this acceptance.
- Final team review, pull request CI and official Subject evaluation
  remain pending.
