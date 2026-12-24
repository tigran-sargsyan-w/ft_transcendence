# Advanced Search — User Management

> Advanced search merged into `main` in [PR #199](https://github.com/tigran-sargsyan-w/ft_transcendence/pull/199). Review and CI notes below describe the original validation period.

Issue #196 — Minor module (1 point), subject v21.2, section IV.1 (Web).
The module provides search with filters, sorting and pagination in
**Friends → Find people**. Module credit is subject to evaluation.

## Scope

Extend the existing authenticated user directory; no global search engine,
avatar filter, global presence filter, database migration, new dependency,
Vault policy or infrastructure change. Existing friendship actions and
public profile navigation remain available.

## HTTP contract

`GET /api/v1/users/search`

Requires an existing authenticated session. Rate limit: 60 requests per
minute per client for this endpoint. The original `GET /api/v1/users`
keeps its required search string, limit and array response. The literal
`search` route is registered before the UUID profile route.

| Query | Default | Accepted values |
|---|---|---|
| search | empty | Trimmed empty string or 2–64 Unicode code points; no NUL |
| relationship | all | all, friends, none, incoming, outgoing |
| sort | name_asc | name_asc, name_desc, newest, oldest |
| page | 1 | Canonical decimal integer 1–1000 |
| limit | 10 | Canonical decimal integer 1–20 (UI: 5, 10, 20) |

Repeated parameters, unknown fields, invalid enum values, invalid search
text and malformed integers return 400 VALIDATION_ERROR. A missing or
invalid session returns 401; rate-limit exhaustion returns 429.

Example:

```http
GET /api/v1/users/search?search=Alex&relationship=friends&sort=name_asc&page=1&limit=5
```

```json
{
  "data": {
    "items": [
      { "id": "<user-uuid>", "displayName": "Alex Morgan", "avatarUrl": null }
    ],
    "pagination": { "page": 1, "limit": 5, "total": 1, "totalPages": 1 }
  }
}
```

An empty search lists other users, optionally constrained by relationship.
Matching is a case-insensitive substring on displayName only. Percent,
underscore and backslash are treated literally. The signed-in user is
excluded.

### Relationship semantics

- all: all matching other users.
- friends: accepted friendship with the authenticated user.
- none: neither an accepted friendship nor a pending request with that user.
- incoming: pending request sent to the authenticated user.
- outgoing: pending request sent by the authenticated user.

Predicates follow both sides of the canonical Friendship pair and are
anchored to the server-authenticated viewer. Relationships between third
parties have no effect on a viewer's filters.

### Ordering and consistency

Name orders use the PostgreSQL displayName collation in ascending or
descending order. Newest/oldest use createdAt descending/ascending.
All four orders use id ascending as the final tiebreaker. Registration
timestamps are not included in the public response.

Prisma applies the same WHERE predicate to count and items in one
RepeatableRead transaction containing only reads. Filtering and sorting
precede skip/take. The returned total is the full matching count;
totalPages is ceil(total / limit), zero for no matches. A valid but
out-of-range page returns an empty list and the actual pagination metadata,
not a silently substituted page. The UI offers navigation back to the last
available page (or page 1 if empty). It limits navigation to 1000 pages and
asks the user to narrow the search if more pages exist.

Offset pagination is deterministic on a stable dataset; it is not a
snapshot shared across separate HTTP requests. Concurrent registrations,
profile changes and relationship changes may move entries between pages.
The bound limits the maximum offset to 19,980 rows. Count and case-insensitive
substring matching still scale with the dataset; no large-scale performance
claim is made.

## Frontend

The existing authenticated API client and useUserQuery hook are reused.
The query identity includes text, relationship, sort, page and limit.
A 300 ms debounce and AbortController prevent superseded responses from
replacing the active result. Changing criteria resets page to 1.
Reset search restores all defaults; an invalid one-character term
does not send a request. Previous/Next, current page, total count and
page-size controls are accessible through the existing UI.

Friendship changes invalidate the active search when the existing
UserManagementProvider publishes an updated membership snapshot. Changes
from another browser are discovered by that provider's periodic/focus/
reconnect refresh; they are not claimed to be instant friendship events.
Presence-only events do not trigger search requests. Existing presence
indicators still use the authorized friends snapshot, not search data.
Changes outside relationship membership are seen on a new search or reload.

## Security

Public fields only: id, displayName, avatarUrl. No email, password hash,
registration timestamp, session token or stranger presence is returned.
All predicates are validated and parameterized through Prisma; no raw SQL
or new DB privileges. The current HTTPS/WAF and session architecture is
unchanged. No endpoint is added to an unauthenticated allowlist.

## Verification

Run the existing repository test commands (from the repository root):

```sh
(cd backend && npm ci && npm run prisma:generate && npm run lint && npm run test && npm run build)
(cd frontend && npm ci && node --no-experimental-strip-types --import ./tests/register-typescript.mjs --test tests/user-management-*.test.mjs tests/messaging-*.test.mjs tests/auth-session.test.mjs && npm run lint && npm run build)
```

Follow [Backend E2E testing](../development/backend-e2e.md) for a disposable
PostgreSQL 18 database with all existing migrations. Never run these E2E
suites against the Vault-backed development database. The new
advanced-user-search suite covers both canonical pair directions, outsider
relationships, positive and empty results, all sort orders, duplicate
names/timestamp ties, page boundaries, strict validation, the legacy API,
real rate limiting and relationship updates. The frontend test filename
matches the existing CI glob.

### Runtime acceptance checklist

Use the trusted local HTTPS origin. For changes affecting provisioning,
startup, recovery or persistence, include fresh-VM initialization and reboot
acceptance. Otherwise agree on a risk-based scope and record skipped checks.
Use the existing [demo seed](../dev-demo-user-seeding.md) procedure on a disposable
evaluation dataset; no reset of existing accounts or secrets is required.

- [ ] Open Friends → Find people. An empty query shows other users; use a
  case-insensitive partial display name, an unmatched name and invalid
  one-character input. Verify the signed-in user is excluded.
- [ ] With the initial Alex demo account, test all five relationship
  options against the actual seed/status report. Verify pending requests
  appear on the appropriate side and unrelated users are not friends.
- [ ] Combine a name query with each meaningful relationship filter.
- [ ] Test all four sort options, including changes while on page 2.
- [ ] With seven other demo users, set page size to 5; verify 5 then 2
  results, total, ranges, Prev/Next boundaries, and page reset on changes.
  Check 10 and 20 as well. If the dataset contains additional accounts,
  use a known synthetic name prefix and adapt expected counts.
- [ ] Accept an incoming request, cancel an outgoing request, and remove a
  friend using synthetic accounts; active search results/counts must
  reflect the refreshed relationship snapshot. Verify changes in a second
  authenticated browser, allowing the existing refresh cadence.
- [ ] Exercise an out-of-range page after a relationship change, if feasible;
  verify recovery to an available page. Automated tests cover the contract
  even if the demo dataset is too small for this case.
- [ ] Rapidly change search criteria, switch pages, simulate a temporary
  browser network failure, retry and restore connectivity. No stale results
  should replace the latest query. Verify normal operation introduces no
  new JS errors, and check keyboard navigation and a narrow viewport.
- [ ] Verify 401/400 errors and public-only response fields using the real
  protected API; check legitimate search requests traverse Nginx/WAF.
  Do not disable WAF or expose credentials to logs to make a test pass.
- [ ] Regression: choose checks based on changed shared components; cover
  existing public profiles, conversation history and bidirectional messaging
  at minimum, in addition to the automated regression suites.
- [ ] Existing VM deployment: health, check-all, data availability and
  startup idempotency. Record whether fresh-VM and reboot checks are required.
- [ ] PR CI and team review pass.

## Recorded acceptance — 2026-11-30

Tested implementation: `add06b2f3c055b9b8d6bc6ab654f100845721dda`
on `feat/196-advanced-search`, based on `6cb4571`.
Results below are from operator-provided terminal output and browser
acceptance reports. The subsequent acceptance-record commit is docs-only.

### Automated verification

| Check | Result |
|---|---|
| Branch synchronization and git diff --check | PASS; clean, 5 commits, 15 files |
| Backend dependency installation and Prisma generation | PASS |
| Backend lint | PASS; 0 warnings, 0 errors |
| Backend unit tests | 223/223 (10 new; 13/13 UsersService tests) |
| Backend production build | PASS |
| Frontend dependency installation | PASS |
| Frontend lint | PASS; 4 existing warnings, 0 errors |
| Frontend tests | 26/26 (8 new) |
| Frontend TypeScript and Vite production build | PASS |
| Disposable PostgreSQL 18 migrations | 7/7 |
| Backend HTTP/Socket.IO E2E | 248/248 (16 new; 19 suites; 104.56 s) |
| Infrastructure tests, scripts/dev | 972/972 (34.877 s) |
| Infrastructure tests, tests/dev | 50/50 (0.092 s) |
| **Total automated tests** | **1519/1519; 34 new; no failures or skips reported** |

The real E2E rate-limit test passed (HTTP 429 after 60 successful
requests). E2E uses a disposable database, not the existing development
database or its Vault credentials. Production-schema and dependency files
are unchanged; no new migration or database privilege was introduced.

### Existing VM update and readiness

| Check | Result |
|---|---|
| Pre-update make health | 8/8; 37.7 s |
| Pre-update make check-all | 8/8; 45.9 s |
| Targeted backend/frontend image build | PASS; 14.1 s |
| Targeted application container update | PASS; 2/2 started |
| Post-update make health | 8/8; 30.5 s |
| Post-update make check-all | 8/8; 27.9 s |
| Core containers after update | 12/12 running; backend healthy |

The first manual update command failed at Python import time, before
the lock or Docker operations; a corrected local module search path
allowed the update to proceed. No repository fix was needed. The update
used the existing safe environment, Compose project and provisioning lock,
verified existing backend/frontend identities, built both images, then
recreated only those services with no dependency recreation. Container
ages confirmed the other ten core containers were retained.

Before the update, Prometheus reported one COLLECTOR_SCRAPE_DOWN wait
during health (15.3 s stage) and two during check-all (24.3 s stage).
Both recovered within the existing readiness budget without manual
intervention. Root cause was not established. After the update, both
checks passed without reported retries.

### Browser functional acceptance

Operator-reported results through the existing application HTTPS origin:

| Area | Result |
|---|---|
| Search: empty, self-exclusion, partial/case-insensitive, unmatched, short input | 6/6 |
| All five relationship filters and combined search | 6/6 |
| All four sorts | 4/4 |
| Page sizes, navigation, counts/ranges, boundaries and criteria resets | 11/11 |
| Reset, stale-response protection, accept/cancel/remove, cross-browser refresh, out-of-range recovery | 7/7 |
| Network error/retry, keyboard, responsive layout, normal-operation JS errors | 5/5 |
| **Total** | **39/39 PASS** |

### Live API and WAF acceptance

Executed through https://localhost:8443 from an authenticated browser
using same-origin fetch, with credentials omitted for the anonymous probe.

| Probe | Expected / observed |
|---|---|
| Authenticated search | 200 / 200 |
| Public-profile fields only | PASS |
| Anonymous search | 401 / 401 |
| Invalid relationship | 400 / 400 |
| Invalid sort | 400 / 400 |
| Invalid page | 400 / 400 |
| Page above maximum | 400 / 400 |
| Limit above maximum | 400 / 400 |
| Unknown parameter | 400 / 400 |
| Repeated parameter | 400 / 400 |
| One-character search | 400 / 400 |
| WAF XSS probe | 403 / 403 |
| **Total** | **12/12 PASS** |

Expected HTTP errors appeared in the browser console during negative
tests; these are distinct from normal-operation JavaScript errors.
No WAF exception or security configuration change was made. This is a
targeted security check, not an exhaustive penetration test. Live gateway
rate-limit exhaustion was not separately repeated; the real backend
rate limiter passed in E2E.

### Data availability and targeted regression

`make demo-seed-status` returned DEMO DATA STATUS VERIFIED after the
update and browser relationship tests.

| Data | Initial seed | Observed |
|---|---:|---:|
| Users | 8 | 8 |
| Custom avatars | 6 | 6 |
| Default avatars | 2 | 2 |
| Accepted friendships | 10 | 10 |
| Pending requests | 4 | 4 |
| Conversations | 4 | 4 |
| Messages | 24 | 25 |

The existing accounts, relationship records and conversation data remained
accessible. This compares counts and availability, not a byte-for-byte
pre/post database snapshot. Browser actions can legitimately change data.
No reseed, reset or credential disclosure is necessary for acceptance.
Keep demo credentials local and do not include them in logs or PRs.

Targeted browser regression (operator-reported): 3/3 PASS — existing
public profile, existing conversation, and sending/receiving messages
between two demo accounts. The full unrelated manual regression checklist
was waived in favor of these checks and the complete automated suites.

### Startup idempotency

`make acceptance`: 4/4 PASS in 193.9 s.

| Stage | Result |
|---|---|
| Healthy baseline and inventory | PASS (28.5 s) |
| Startup 1 | PASS (55.4 s) |
| Startup 2 | PASS (54.5 s) |
| Startup 3 | PASS (55.4 s) |

All three starts reported no container recreation, restart or migration
history drift. The baseline recorded container, volume, network and
migration inventory.

### Scope decisions and remaining checks

- Existing-VM acceptance: PASS. Automated tests: 1519/1519. Browser,
  live security and targeted regression checks: 54/54 (39 + 12 + 3).
  Startup idempotency: 4/4, reported separately.
- Fresh VM initialization, fresh-VM browser acceptance and reboot/recovery/
  persistence acceptance: SKIPPED by agreed risk-based scope. No schema,
  migrations, Dockerfiles, dependencies, Compose, Vault, WAF or bootstrap
  scripts changed. The previous #192 clean-room results are not new
  evidence for #196. No claim of fresh-VM or reboot acceptance is made.
- Dependency audit: NOT COMPLETED. Backend npm installation reported 24
  vulnerabilities (2 low, 7 moderate, 14 high, 1 critical); frontend
  reported 8 (6 moderate, 2 high). Runtime exposure and remediation were
  not analyzed. Dependency and lock files are unchanged; do not run
  npm audit fix or force-upgrade dependencies as part of this feature.
- Non-blocking toolchain notices: local Node 22.22.1 below the Angular
  DevKit 22.22.3 minimum in the installed Node 22 range; deprecated
  tsconfck, Vite tsconfig-paths notice, Prisma major RC update notice,
  frontend Vite __dirname config-loader warning and four existing
  Fast Refresh lint warnings. Builds and tests passed despite these notices.
- PR CI and team review: PENDING at documentation time. Module credit
  remains subject to evaluation.

No functional blocker was observed in the executed acceptance scope.
