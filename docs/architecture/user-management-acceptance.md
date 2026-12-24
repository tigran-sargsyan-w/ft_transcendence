# User management — integration acceptance

> User Management integration merged into `main` in [PR #189](https://github.com/tigran-sargsyan-w/ft_transcendence/pull/189). The record below preserves the original test scope, results and pre-merge status.

Status: local integration acceptance completed on 2026-11-28; final review and PR CI validation pending.

## Runtime preparation

Use the configured HTTPS application origin (default `https://localhost:8443`), not an HTTP Vite proxy. Same-origin cookies, Origin checks and WAF must remain enabled. Apply frontend dependency changes and build updated frontend/backend images using the reviewed maintenance procedure; reload/recreate only the intended gateway after validating the configuration. `make up` is not an image upgrade. Do not reset persistent volumes, reinitialize Vault, or change application origin to bypass checks. Run `make health` before and after maintenance.

The authenticated tree owns one Socket.IO connection; other frontend features should reuse `useRealtime()` in `features/realtime/RealtimeContext.ts`. Presence is visible only for accepted friends, and a disconnected client hides stale statuses until the friends snapshot is refreshed. Relationship lists are refreshed after writes, on focus and every 10 seconds while the tab is visible, since the server currently has no friendship-change event. Search requests are debounced by 300 ms and cancelled when superseded.

## Automated checks

```sh
(cd frontend && npm ci && node --no-experimental-strip-types --import ./tests/register-typescript.mjs --test tests/user-management-*.test.mjs tests/auth-session.test.mjs && npm run lint && npm run build)
make health
python3 scripts/dev/verify_user_management_gateway.py --ca "$(mkcert -CAROOT)/rootCA.pem"
```

The gateway probe requires a disposable existing test account with no avatar. It performs real writes, removes the test avatar and logs out. It must be run against the updated local HTTPS gateway. No credentials are placed on the command line. Verify effective ModSecurity body limits and request-body inspection in the running gateway; no CRS exclusions are introduced by this change.

## Recorded acceptance results — 2026-11-28

Tested revision: `b024371` (Issue #187, including the Issue #163 avatar gateway fix). Backend and frontend images were rebuilt and deployed to the local Vault-backed Docker environment. Nginx used the updated template with HTTPS and WAF enabled.

| Check | Result |
| --- | --- |
| Frontend user management unit tests | 15/15 passed |
| Backend unit tests | 213/213 passed |
| Backend E2E tests (isolated PostgreSQL 18; all six migrations applied) | 222/222 passed |
| Frontend lint and build | Passed; four pre-existing lint warnings |
| Backend lint and build | Passed |
| Infrastructure health after deployment | 8/8 passed |
| HTTPS/WAF avatar gateway assertions | 16/16 passed |
| PR CI | Pending verification |

All 450 automated tests passed locally. The gateway probe accepted 1.5 MiB and exactly 2 MiB uploads (201), returned normalized WebP, rejected anonymous (401), cross-origin (403), malformed/extra-field (400), and oversized (413) uploads, preserved the stored avatar after rejected writes, and completed removal, cleanup and logout.

### Browser acceptance results

Two independent authenticated sessions in Chrome and Opera were used through the local HTTPS gateway. The following counts are the tester-reported results of the executed browser matrix:

| Suite | Passed |
| --- | --- |
| Profile management | 6/6 |
| Avatar management | 7/7 |
| Search and public profiles | 7/7 |
| Friends management | 8/8 |
| Real-time presence | 10/10 |
| Regression and responsive UI | 8/8 |
| Total | 46/46 |

No failures were reported in that matrix. Session handling was manually verified by logging out in another tab of the same session (revocation), not by waiting for natural expiry. Natural expiry and server-side socket disconnection/offline notification passed backend E2E tests; natural expiry in a browser was not manually verified.

During deliberate DevTools Offline simulation, the browser reported `net::ERR_INTERNET_DISCONNECTED` for REST and Socket.IO requests. Network recovery and presence refresh passed; no new JavaScript errors were reported during normal operation. These network failures are not treated as JavaScript execution errors.

The checklist below remains a reusable acceptance procedure, not a claim that every additional edge case was separately exercised in a browser. Explicit manual checks of all HTTP error codes, special-character and superseded search queries, and natural session expiry were not individually recorded. Final review and CI validation remain outstanding.

## Two-account browser acceptance

Use separate browser profiles (or normal and private windows) with two disposable accounts A and B. Use a third non-friend account to verify presence isolation.

- [ ] A and B register/sign in; protected routes reject anonymous access.
- [ ] A changes display name; profile/header agree; reload retains changes; B can search for A by the new name, with no email exposed.
- [ ] A uploads/replaces/removes avatar; header and profile synchronize; reload retains the stored result; B can see the avatar/fallback on revisiting A's profile.
- [ ] Empty names, unsupported/malformed or too-large avatars are rejected. Gateway probe passes and no invalid write changes a saved avatar.
- [ ] Search is case-insensitive, handles no results and special characters; stale search responses do not replace a new query. Direct public-profile URL loads independently of search.
- [ ] A sends request to B; B sees it after refresh/focus or within the refresh interval while visible. Duplicate/self requests are rejected. B accepts; both lists show friendship. Repeat decline, cancellation and removal separately.
- [ ] Both accepted friends show online. Close B's last authenticated tab; after the server's five-second grace period A sees offline. Reopen B, observe online. Two active tabs keep B online when only one closes.
- [ ] Interrupt A's network; presence becomes unavailable, not falsely offline. Reconnect and verify a fresh friends snapshot. Verify polling and WebSocket transports through the gateway.
- [ ] Log out B; A observes offline when no other authenticated connection remains. Test expired/revoked session via an approved test setup; protected UI returns to login and socket disconnects. No private presence events reach non-friends.
- [ ] Test 400/401/404/409/413/429 and temporary network failures using disposable accounts; errors appear without false success or duplicate mutations. Check no new browser JS errors on normal flows.
- [ ] Desktop, tablet, mobile and keyboard operation; Dashboard, Topology, auth navigation and existing incident features do not regress.
- [ ] Backend user/avatar/friend/presence E2E, relevant infrastructure checks, frontend lint/build and CI pass. Record results and known limitations before claiming Subject IV.3.

Do not attach cookies, credentials, raw WAF request logs or private account data to the report.
