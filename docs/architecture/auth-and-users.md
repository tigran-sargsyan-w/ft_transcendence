# Authentication and User Contract

NestJS authenticates browser requests with server-side sessions. The React client uses the same HTTPS origin for REST and Socket.IO.

## Mandatory foundation

The application must support secure user registration and login with email and password.

### Registration

- Email is required and must be validated.
- Registration trims and lowercases the email before validation. The normalized address must be unique.
- Passwords must never be stored in plaintext.
- Backend validation is authoritative even if the frontend also validates.
- Registration failures return structured, non-sensitive errors.

### Login

- Password login accepts an email address and password.
- Credentials are verified server-side.
- Invalid credentials must not expose password hashes or internal implementation details.
- Successful first-factor login establishes a server-side session only if 2FA is disabled; otherwise a short-lived second-factor challenge is issued.

### Logout

`POST /api/v1/auth/logout` invalidates the current session, disconnects its sockets and clears the session cookie. Success returns `204`.

### Current user

Use `GET /api/v1/auth/me` for the authenticated account and `GET /api/v1/users/:id` for a public profile visible to signed-in users.

## Password handling

The backend hashes passwords with Argon2id. See [ADR 0002](../adr/0002-server-side-sessions.md).

## Session mechanism

Server-side sessions with an opaque `HttpOnly` cookie, see [ADR 0002](../adr/0002-server-side-sessions.md). Endpoints: `POST /api/v1/auth/login`, `POST /api/v1/auth/logout`, `GET /api/v1/auth/me`, `GET /api/v1/auth/session`.

`GET /api/v1/auth/me` is protected: without a valid session it answers `401`. `GET /api/v1/auth/session` is public and is the frontend's startup check: it answers `200` (`Cache-Control: no-store`) whether or not a session exists, with `data.user` containing the same account returned in `data` by `/me`, or `data.user` set to `null` without a valid session (no cookie, unknown, logged out or expired). An anonymous visit then logs no error in the browser console (subject § III.2). If the check fails because of a network or server error, the frontend shows “Cannot verify your session” with a Retry button.

### Cookie in development and production

The `sid` cookie is `HttpOnly`, `Secure` and `SameSite=Lax`. `Secure` is only turned off with `COOKIE_SECURE=false`, for local development over plain HTTP; in production (HTTPS) keep the default. `SESSION_TTL_HOURS` sets the session lifetime (default `168`, 7 days). The guarded Docker deployment supplies both variables from `config/.env` via the validated configuration loader and requires `COOKIE_SECURE=true`. The backend defaults apply to isolated tests or standalone runs without these variables.

### Error codes

Login and session failures use `AUTH_INVALID_CREDENTIALS`, `UNAUTHORIZED` and `TOO_MANY_REQUESTS`, listed in [API conventions](./api-conventions.md#error-codes).

### Public routes

Every route needs a session: a global guard (`SessionGuard`, registered as `APP_GUARD`) checks it. A route is opened with the `@Public()` decorator (`auth.decorators.ts`). Registration, password login, the startup session check (`GET /api/v1/auth/session`), health, second-factor verification (`POST /api/v1/auth/2fa/verify`) and the explicitly public OAuth provider discovery, start and callback routes do not require a local session. A new route is protected by default and needs an explicit `@Public()` to be open.

## Conceptual user data

The minimal conceptual model currently includes:

- stable user identifier
- email
- password hash (nullable for OAuth-only users)
- optional external identities (unique provider and stable provider user ID)
- display name: 1 to 64 characters after trimming (`class-validator` counts a surrogate pair, such as an emoji, as 1; a combined emoji such as a family counts more), without NUL characters, not unique, stored trimmed but otherwise as typed (the client escapes it when it displays it). Optional at registration: without one, the user is named `User ` followed by the first 8 characters of their id
- avatar URL: `null` until an avatar exists
- creation/update timestamps

Additional profile fields should be introduced only when product requirements are known.

### Profile endpoints

- `GET /api/v1/users/:id`: the profile of any user, for any logged-in user: `{ id, displayName, avatarUrl }` and nothing else. The email is never part of it. An id that is not a UUID gives `400 BAD_REQUEST`, an unknown one `404 USER_NOT_FOUND`.
- `PATCH /api/v1/users/me`: `{ displayName }`, the only field a user can change. The route has no id: a user can only change their own profile. It returns the same object as `GET /api/v1/auth/me`.

Registration, completed password login and `/me` return `displayName` and `avatarUrl`. A login that requires a second factor returns `data.twoFactorRequired` instead of a user.

## GitHub OAuth

Issue #197 adds GitHub authentication and explicit linking to the existing session mechanism. See [the OAuth contract](./github-oauth.md). Password login remains supported; both methods use the shared authentication completion boundary and enforce the same local 2FA policy.

## Two-factor authentication

Issue #198 adds optional TOTP and single-use recovery codes for password and GitHub OAuth accounts. A pending challenge is not an authenticated session. See [the 2FA contract](./two-factor-authentication.md) for the HTTP contract, session revocation, Vault delivery, limits and acceptance evidence.

## User features

[Profiles, avatars, friendships and presence](user-management-v1.md) share
the authenticated account. [Advanced search](advanced-search.md) filters the
directory, and [direct messaging](direct-messaging-v1.md) defines access to
conversations and message history.

## Explicitly deferred

These are optional/future decisions and are not part of this foundation contract:

- refresh-token design
- roles/permissions beyond what the product requires
