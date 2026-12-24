# API Conventions

The React client calls the NestJS application through the same-origin
[HTTPS gateway](nginx-routing.md). Internal Collector and Graph Engine APIs
have their own contracts.

## Base path and versioning

Application HTTP routes use `/api/v1`. Paths below omit that prefix.

## Naming

- Use lowercase resource names.
- Prefer plural nouns for collections, for example `/users`.
- Use path parameters for resource identity, for example `/users/{id}`.
- Keep actions in HTTP semantics where practical instead of embedding verbs in every path.

## Success responses

The [response interceptor](../../backend/src/shared/api-envelope.ts) wraps JSON
results in `data`. For example, an anonymous `GET /auth/session` returns
`{"data":{"user":null}}`. A `204` response has no body. Avatar downloads return
WebP bytes. OAuth browser redirects use `303`.

## Error responses

Errors should have a stable machine-readable code and a user/developer-readable message:

```json
{
  "error": {
    "code": "AUTH_INVALID_CREDENTIALS",
    "message": "Invalid credentials"
  }
}
```

Do not expose stack traces, secrets, SQL details, password hashes, or internal infrastructure information to clients.

`error.details` is optional. It is only present for the codes below that define it, and its shape depends on the code.

## Error codes

The `code` is stable and machine-readable. An error that defines its own code uses it; any other error uses the name of its HTTP status (`404` gives `NOT_FOUND`). This table covers application errors and selected Socket.IO acknowledgements. The [GitHub callback](github-oauth.md) maps OAuth failures to fixed redirects, so browser clients do not receive internal callback errors as JSON.

| Code | Status | When | `details` |
|------|--------|------|-----------|
| `VALIDATION_ERROR` | 400 | Invalid body, or a property the endpoint does not accept | `{ "<field>": ["<message>"] }` |
| `EMAIL_ALREADY_EXISTS` | 409 | Registration with an email already in use | none |
| `AUTH_INVALID_CREDENTIALS` | 401 | Login with an unknown email or a wrong password (same answer for both) | none |
| `UNAUTHORIZED` | 401 | Missing, unknown or expired session on a protected route | none |
| `TOO_MANY_REQUESTS` | 429 | An endpoint exceeds its request budget | none |
| `OAUTH_UNAVAILABLE` | 503 | GitHub sign-in is unavailable | none |
| `OAUTH_INVALID_FLOW` | 401 | Invalid or expired OAuth flow | none |
| `OAUTH_REAUTH_REQUIRED` | 401 | Password or session confirmation failed | none |
| `OAUTH_ACCOUNT_CONFLICT` | 409 | The identity cannot be linked or used for sign-in | none |
| `TWO_FACTOR_INVALID` | 401 | Invalid or expired challenge or factor | none |
| `TWO_FACTOR_REAUTH_REQUIRED` | 401 | Confirm password or sign in again | none |
| `TWO_FACTOR_CONFLICT` | 409 | Two-factor settings changed | none |
| `TWO_FACTOR_LIMITED` | 429 | Attempt budget exhausted or verification already in progress | none |
| `TWO_FACTOR_UNAVAILABLE` | 503 | Two-factor operation unavailable | none |
| `GRAPH_ENGINE_FAILURE` | 502 | The engine failed or rejected a validated request | none |
| `ANALYSIS_UNAVAILABLE` | 503 | Engine unavailable, timed out or returned an unusable result | none |
| `SERVICE_UNAVAILABLE` | 503 | `GET /health` cannot reach a dependency, cannot read the migrations of the repository (`{ "migrations": "unavailable" }`), or the database has migrations that are not applied | `{ "<dependency>": "unavailable" }`, or `{ "migrations": "pending" }` |
| `INTERNAL_ERROR` | 500 | Unexpected server error. The message is always `Internal server error`; the real error is only logged | none |
| `BAD_REQUEST` | 400 | Malformed request, such as invalid JSON, or an id in the path that is not a UUID | none |
| `NOT_FOUND` | 404 | Unknown route | none |
| `USER_NOT_FOUND` | 404 | Unknown user in the profile read or friendship request | none |
| `FRIENDSHIP_ALREADY_EXISTS` | 409 | A pair already has a pending request or accepted friendship | none |
| `FRIEND_REQUEST_NOT_FOUND` | 404 | A pending request is missing or unavailable to the current user | none |
| `FRIENDSHIP_NOT_FOUND` | 404 | No accepted friendship for the current user and target | none |
| `CONVERSATION_NOT_FOUND` | 404 | No accepted friendship or accessible conversation for the authenticated user | none |
| `MESSAGE_ID_CONFLICT` | 409 | An idempotency key was already used for a different recipient or content | none |
| `AVATAR_NOT_FOUND` | 404 | No uploaded image for a user | none |
| `AVATAR_TOO_LARGE` | 413 | Image or decoded/processed output exceeds size limit | none |
| `INVALID_ORIGIN` | 403 | An avatar or messaging request fails its origin check | none |
| `PAYLOAD_TOO_LARGE` | 413 | Request body over the size limit | none |
| `INCIDENT_NOT_FOUND` | 404 | No incident has that id (routes of `/incidents`, and `incident:join`) | none |
| `INCIDENT_VERSION_CONFLICT` | 409 | `PATCH /incidents/:id` with a `version` that is not the current one | the current incident |
| `TOPOLOGY_UNKNOWN_ENVIRONMENT` | 404 | An `environmentId` the server does not follow: `topology:subscribe` (in the acknowledgement), the analyses, `POST /incidents` | none |
| `TOPOLOGY_UNAVAILABLE` | 503 | No topology yet: `topology:subscribe` (in the acknowledgement), the analyses, `POST /incidents` | none |
| `TOPOLOGY_NOT_SUBSCRIBED` | — | `topology:resync` from a socket that has not subscribed | none |

A `—` in the status column marks a code that only travels in the acknowledgement of a Socket.IO command, never in an HTTP response (see [Realtime topology protocol](./realtime-topology.md#errors)).

## Validation errors

Field validation errors should be structured rather than returned as an unparseable text blob. A validation failure returns `VALIDATION_ERROR`, with `error.details` mapping each invalid field to the list of its messages:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request validation failed",
    "details": {
      "email": ["email must be an email"],
      "password": ["password must be longer than or equal to 8 characters"]
    }
  }
}
```

Known limit: only flat request bodies are supported. A nested object that fails validation appears under its top-level field with an empty list (`"address": []`); its inner messages are not reported. Use the field names reported by the server.

## HTTP status expectations

Common application responses include the following statuses.

- `200` successful read/update when a body is returned
- `201` resource created
- `204` successful operation with no response body
- `303` OAuth browser redirect
- `400` malformed/invalid request
- `401` unauthenticated
- `403` authenticated but not authorized
- `404` resource not found
- `409` state/uniqueness conflict
- `413` payload or avatar exceeds the allowed size
- `429` rate limit exceeded
- `500` unexpected server failure
- `502` upstream analysis failure
- `503` service or dependency unavailable

## Identifiers and timestamps

- IDs must be stable and treated as opaque by clients.
- Timestamps exchanged through APIs should use a single documented format; ISO 8601 UTC is the default direction unless an ADR chooses otherwise.

## Pagination

| Resource | Query | Result inside `data` |
|---|---|---|
| [Basic user search](user-management-v1.md) | `search` required, `limit` defaults to 20 | Array of public profiles |
| [Advanced search](advanced-search.md) | `page` starts at 1, `limit` defaults to 10 and caps at 20 | `items` and `pagination` with page, limit, total and totalPages |
| [Direct messages](direct-messaging-v1.md) | Send the previous `nextCursor` as `before`. The default and maximum `limit` are 50. | Conversation list uses `items`, history uses `messages`. A null `nextCursor` ends traversal. |
| [Incident list and timeline](incidents-api.md) | Endpoint-specific filters and timeline order | No page or cursor parameter in v1 |

See the [analysis errors](analysis-api.md#errors), [incident errors](incidents-api.md#errors)
and [two-factor contract](two-factor-authentication.md) for recovery behavior.
