# User management — integration acceptance

Status: implementation prepared; record actual results after running the checks below.

## Runtime preparation

Use the configured HTTPS application origin (default `https://localhost:8443`), not an HTTP Vite proxy. Same-origin cookies, Origin checks and WAF must remain enabled. Apply frontend dependency changes and build updated frontend/backend images using the reviewed maintenance procedure; reload/recreate only the intended gateway after validating the configuration. `make up` is not an image upgrade. Do not reset persistent volumes, reinitialize Vault, or change application origin to bypass checks. Run `make health` before and after maintenance.

The authenticated tree owns one Socket.IO connection; other frontend features should reuse `useRealtime()` in `features/realtime/RealtimeContext.ts`. Presence is visible only for accepted friends, and a disconnected client hides stale statuses until the friends snapshot is refreshed. Relationship lists are refreshed after writes, on focus and every 10 seconds while the tab is visible, since the server currently has no friendship-change event. Search requests are debounced by 300 ms and cancelled when superseded.

## Automated checks

```sh
(cd frontend && npm ci && node --no-experimental-strip-types --import ./tests/register-typescript.mjs --test tests/user-management-*.test.mjs && npm run lint && npm run build)
make health
python3 scripts/dev/verify_user_management_gateway.py --ca "$(mkcert -CAROOT)/rootCA.pem"
```

The gateway probe requires a disposable existing test account with no avatar. It performs real writes, removes the test avatar and logs out. It must be run against the updated local HTTPS gateway. No credentials are placed on the command line. Verify effective ModSecurity body limits and request-body inspection in the running gateway; no CRS exclusions are introduced by this change.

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
