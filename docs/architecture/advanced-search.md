# Advanced Search — User Management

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
(cd frontend && npm ci && node --no-experimental-strip-types --import ./tests/register-typescript.mjs --test tests/user-management-*.test.mjs tests/messaging-*.test.mjs && npm run lint && npm run build)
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

Use the trusted local HTTPS origin. On a fresh test VM, initialize using
the documented one-command workflow and run health/check-all. Use the
existing [demo seed](../dev-demo-user-seeding.md) procedure on a disposable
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
- [ ] Regression: sign in/out, profile, avatar, friends, requests, presence
  and bidirectional direct messaging. Existing API consumers continue to work.
- [ ] Existing VM deployment and clean-room initialization: health,
  check-all and functional acceptance. Existing data must remain intact.
- [ ] PR CI and team review pass.

## Acceptance record

Implementation and test cases are committed. Execution of automated
suites, runtime acceptance, clean-room checks and PR CI remains pending.
Record observed results, tested commit, failures, skips and limitations
before requesting final review. Do not equate the presence of tests with
passing tests.
