# Standard User Management — API v1

The [React client](user-management-frontend-api.md) uses the profile, friends,
avatar, presence and search APIs. See the [integration record](user-management-acceptance.md).

**Source:** `en.subject.pdf`, IV.3 User Management (Major: 2 points).
See also [authentication](auth-and-users.md) and [API conventions](api-conventions.md).

## Scope and requirements

- Signed-in users can edit their own profile information.
- Users can upload an avatar and have a default avatar if none was uploaded.
- Users can add other users as friends and see whether friends are online.
- Users have a profile page displaying their information.

The profile and friends screens use the existing server-side session. Separate contracts cover [GitHub OAuth](github-oauth.md), [two-factor authentication](two-factor-authentication.md) and [direct messaging](direct-messaging-v1.md).

## Existing interfaces (do not duplicate)

- `POST /api/v1/auth/register`; `POST /api/v1/auth/login`; `POST /api/v1/auth/logout`; `GET /api/v1/auth/me`; `GET /api/v1/auth/session` (public startup check, see `auth-and-users.md`).
- `PATCH /api/v1/users/me`: update own `displayName` (1–64 chars).
- `GET /api/v1/users/:id`: `{ id, displayName, avatarUrl }` with no email.
- `User.avatarUrl` is nullable and defaults to `null`.
- A global session guard protects new endpoints by default. JSON success responses use `{data:...}`, errors use `{error:...}`.

## Friends API — implemented

All endpoints below require a valid HTTP session and use the existing `/api/v1` prefix.
Success JSON is wrapped as `{ "data": ... }`; error responses use `{ "error": ... }`.
The accepted friends list also returns `isOnline: boolean` per friendship.
The value is derived from authenticated Socket.IO connections, not HTTP sessions.

| Method | Route | Success | Purpose |
|---|---|---|---|
| GET | `/api/v1/users/me/friends` | 200 | Accepted friends, acceptance times and online status |
| GET | `/api/v1/users/me/friend-requests` | 200 | Pending incoming/outgoing requests |
| POST | `/api/v1/users/me/friend-requests` | 201 | Send a request; JSON `{ "targetUserId": "UUID" }` |
| POST | `/api/v1/users/me/friend-requests/:id/accept` | 200 | Recipient accepts a pending request |
| DELETE | `/api/v1/users/me/friend-requests/:id` | 204 | Sender cancels, or recipient declines |
| DELETE | `/api/v1/users/me/friends/:userId` | 204 | Either user removes an accepted friendship |

The accepted friends response is a list of
`{ id: friendshipId, user: { id, displayName, avatarUrl }, friendsSince, isOnline }`.
The pending requests response has `{ incoming: [], outgoing: [] }`; each entry
contains `{ id, status: "pending", direction, user, createdAt }`.
Accepting yields `{ id, status: "accepted", user, acceptedAt }`.
The `user` object always contains *only* the public profile fields, never email.
Timestamps are serialized as ISO 8601 UTC strings.

Writes are limited to 30 requests per minute per endpoint/client. Duplicate,
opposite-direction, or already-accepted pairs return 409 `FRIENDSHIP_ALREADY_EXISTS`.
An unknown target user returns 404 `USER_NOT_FOUND`. Inaccessible, expired,
or already-accepted friend requests return 404 `FRIEND_REQUEST_NOT_FOUND`.
Removing a missing or non-accepted friendship returns 404
`FRIENDSHIP_NOT_FOUND`. Invalid UUIDs and self-friending are rejected with 400.

## Avatar API — implemented

| Method | Route | Success | Purpose |
|---|---|---|---|
| POST | `/api/v1/users/me/avatar` | 201 | Upload or replace: `multipart/form-data` with exactly one `file` field |
| GET | `/api/v1/users/:id/avatar` | 200 | Returns canonical WebP bytes; not a JSON envelope |
| DELETE | `/api/v1/users/me/avatar` | 204 | Remove an avatar; `avatarUrl` becomes null |

JPEG/PNG/WebP images up to 2 MiB are accepted. Input dimensions must not exceed
4096x4096 and are resized inside 1024x1024, with EXIF and other metadata
removed by server-side WebP re-encoding. The output is capped at 2 MiB and
stored as PostgreSQL `bytea` in `user_avatars`, never inline in user JSON.
No extra multipart fields or files are accepted. Mutations require a session,
verify browser Origin / Fetch Metadata and are rate-limited.

`avatarUrl` is `/api/v1/users/<UUID>/avatar` when the user has an avatar and
null otherwise; the frontend should render the default initials/avatar
placeholder when null. GET of a missing avatar returns 404 `AVATAR_NOT_FOUND`.
Successful GET includes `image/webp`, `Cache-Control: private, no-store`,
`X-Content-Type-Options: nosniff` and a sandbox CSP to avoid stale or
unsafe responses. Browser upload uses the same authenticated HTTPS origin;
Postman requests may omit browser-only Origin headers.

## User Search API — implemented

| Method | Route | Success | Purpose |
|---|---|---|---|
| GET | `/api/v1/users?search=...&limit=20` | 200 | Find users by public display name |

Search requires an authenticated HTTP session. The `search` query parameter
is required, trimmed, and must contain **2–64 characters** after trimming;
it must not contain NUL. Matching is a case-insensitive substring search
on `displayName` only (never `email`). Literal percent signs, underscores
and backslashes are escaped so they cannot widen a LIKE search.

`limit` is an optional decimal integer from **1 through 20** (default 20).
Unknown query parameters, repeated/array values, malformed limits and invalid
search terms return 400 `VALIDATION_ERROR`. Missing or invalid sessions
return 401 `UNAUTHORIZED`. Searches are rate-limited to 60 requests
per minute per client; exceeding that limit returns 429.

Results are ordered by `displayName` ascending and then `id` ascending.
The signed-in user is excluded. The response is wrapped in `{ "data": [...] }`;
each entry contains only `{ id, displayName, avatarUrl }`. Neither email,
session details nor online status of strangers is disclosed.

No schema migration or dependency is required. Search is backed by the
existing PostgreSQL `users` table and Prisma client.

Issue #196 adds a separate [Advanced Search endpoint](./advanced-search.md)
with relationship filtering, selectable sorting and server-side pagination.
The original endpoint and its validation/array response are retained.

### Friendship behavior

The recipient must accept the request before either user appears in the
other's friends list. The [database migration](../../backend/prisma/migrations/20261120161500_add_friendships/migration.sql)
enforces one ordered pair (`userLowId`, `userHighId`), checks that
`requestedById` belongs to that pair and validates the pending or accepted state.
This prevents self-friendships and duplicate requests in either direction.

### Presence behavior — implemented

- **Online:** at least one active, authenticated Socket.IO connection. HTTP login or an unexpired session without a socket does not count.
- Connections from multiple browser tabs, devices and sessions share one presence state per user. Disconnecting one socket does not change the status while another is connected.
- After the last ordinary transport disconnect, the user remains online for **5 seconds** to allow reconnection. A reconnect in that window cancels the pending offline transition.
- An explicit logout immediately removes sockets belonging to that session; session expiry immediately removes the expiring socket. Other live sessions remain online.
- `GET /api/v1/users/me/friends` returns a top-level `isOnline` value for each **accepted** friend; the nested public `user` object and `GET /users/:id` have no presence field.
- On a transition, the gateway emits `presence:changed` only to sockets in server-managed `user:<UUID>` rooms of the user's **currently accepted friends**. The server looks up friendship authorization on each transition; pending/removed friendships cannot subscribe or receive these updates.
- A client must read the friends snapshot on initial load and after reconnect, as Socket.IO may miss events while disconnected.

The notification uses the standard Socket.IO server envelope:

```json
{
  "event": "presence:changed",
  "payload": { "userId": "<UUID>", "isOnline": true },
  "timestamp": "2026-11-20T19:00:00.000Z"
}
```

Presence is in memory for **one NestJS backend process** and is not written to PostgreSQL. Horizontal scaling requires shared presence state and pub/sub (e.g. Redis) before it can be enabled.

### Avatar safety

The [avatar service](../../backend/src/modules/users/avatar/avatar.service.ts)
decodes and re-encodes the upload before saving the WebP bytes. See the
[Avatar API](#avatar-api--implemented) for input and output limits. Test uploads
through the [HTTPS gateway](nginx-routing.md) so the multipart limit and WAF apply.

## API and security conventions

- Backend validates all requests; use UUID parsing and an allowlist for mutation DTOs.
- Own-profile mutation only; `GET /users/:id` never reveals email or password hash.
- Handle friendship and avatar failures using the [API error codes](api-conventions.md#error-codes).
- Do not expose presence to strangers. Do not derive identity or friendship authorization from client-supplied IDs.
- Keep tests for duplicate/self requests, concurrent friendship updates, role restrictions, multi-tab presence, expired/logout sessions, malformed uploads, and storage persistence.

## Implementation stages

The backend landed in [PR #153](https://github.com/tigran-sargsyan-w/ft_transcendence/pull/153), the UI in [PR #188](https://github.com/tigran-sargsyan-w/ft_transcendence/pull/188) and integration in [PR #189](https://github.com/tigran-sargsyan-w/ft_transcendence/pull/189). The [acceptance record](user-management-acceptance.md) lists the checks performed and their limits.
