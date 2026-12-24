# Incident Room — integration acceptance (Issue #208)

> Incident Room integration merged into `main` in [PR #222](https://github.com/tigran-sargsyan-w/ft_transcendence/pull/222). The record below preserves the original test scope, results and pre-merge status.

Status: local implementation and acceptance completed on 2026-12-08.
PR CI, team review and merge remain pending at the time of this record.

## Scope and evidence

- Issue: [#208 — real incident and incident room data integration](https://github.com/tigran-sargsyan-w/ft_transcendence/issues/208).
- Branch: `feat/208-real-incident-data-integration`.
- Tested implementation: `99859f60151a9f6680c4f21a74d88dc91306b8be`.
- Base: `c797e6c` (merge of PR #220). At the final pre-PR fetch, the
  implementation branch was 0 commits behind and 12 ahead of `origin/main`.
- Implementation diff: 53 frontend files, 3,255 insertions, 802 deletions,
  including 98 additional frontend regression tests. These figures exclude
  the subsequent documentation-only changes.
- Runtime: initialized Ubuntu developer VM, Vault-backed Docker application,
  trusted HTTPS at `https://localhost:8443`, two independently authenticated
  sessions in Chrome and Opera.

This record consolidates the operator's terminal output, reported browser
checklists and selected screenshots from the actual local deployment. Browser
results are manual acceptance, not automated browser CI; screenshots were not
archived for every assertion. No final PR CI result is claimed.

## Implemented integration

The existing [Incidents API](./incidents-api.md) and
[Incident Room contract](./incident-room-contract.md) remain authoritative.
No backend, database schema, deployment or realtime protocol changes are
introduced by #208.

- Incident list and detail routes use authenticated REST data, with explicit
  loading, refresh, last-known, not-found and error states. Create incidents
  with actual topology node IDs; origin IDs remain immutable after creation.
- Title, severity, status and commander writes use versioned PATCH requests.
  Stale drafts require explicit review; conflicts do not silently overwrite
  another user's changes. Notes are persisted through the timeline endpoint.
- The room controller reuses the shared Socket.IO connection, installs its
  listeners before joining, waits for acknowledgement, loads the incident and
  timeline via REST, and reconciles buffered and subsequent live events.
  Version gaps trigger bounded resynchronization. Timeline entries are
  deduplicated by ID and ordered by sequence. Reconnection repeats the join
  and authoritative read; disposal removes only the room's own listeners.
- Incident REST calls have finite deadlines. Uncertain mutation outcomes are
  reconciled rather than automatically retried. Room edits and notes cannot
  start while synchronization is incomplete or another mutation is pending.
- The impact panel reuses [live topology](./realtime-topology.md) and the
  [Analyses API](./analysis-api.md), using the incident's environment and
  recorded origins. Only current matching analysis results drive impact
  highlights and counts. Missing origins are not silently replaced.
- Incident-related Dashboard cards and navigation use real incidents. Runtime
  incident fixtures are removed. Remaining infrastructure and team Dashboard
  cards are explicitly labelled as demo data (#209).

Implementation entry points are under `frontend/src/features/incidents/`
(`api.ts`, `protocol.ts`, `state.ts`, `list-state.ts`, `room-state.ts`,
`room-transport.ts`, `impact-state.ts`, `validation.ts`) and the Incidents,
Dashboard and Topology pages. Graph presentation is shared under
`frontend/src/features/topology/`.

## Recorded automated regression results

The final local `make test` ran against the tested implementation with a clean
working tree. The runner reported **26/26 suites, 2369/2369 counted tests passed**.

| Counted test group | Result |
| --- | ---: |
| Test runner | 82/82 |
| Frontend | 217/217 |
| Backend unit | 260/260 |
| Backend E2E | 290/290 |
| Collector | 79/79 |
| Graph Engine | 24/24 |
| Development tooling | 1056/1056 |
| Legacy | 135/135 |
| Benchmarks | 48/48 |
| Vault | 156/156 |
| Demo Lab Python | 16/16 |
| Demo Lab Node.js | 6/6 |
| **Total** | **2369/2369** |

The remaining 14 suites (infrastructure preflight, frontend/backend lint and
build, Collector typecheck/build, public configuration, infrastructure static
checks, ACL, PostgreSQL provisioning, WAF, Prometheus configuration and rules)
also passed. They do not add to the counted-test total.

Frontend test count increased from 119 to 217. The new suites cover incident
protocol and reconciliation, list/room lifecycle, creation, optimistic edits,
notes, realtime subscriptions, deadlines, Dashboard derivation, live impact
and graph/commander/timeline presentation. Test count is not a code-coverage
percentage.

| Additional recorded check | Result |
| --- | --- |
| `make test-frontend` after final graph refinement fix | 3/3 suites, 217/217 counted tests |
| `make refresh` at the tested revision | 8/8 stages, development refreshed (173.6 s) |
| `git diff --check c797e6c...HEAD` | Passed |
| Final Git status and implementation commit count | Clean, 12 commits |
| Final PR Unified CI | Pending |

Local reports (runner-generated, not committed artifacts):

- `.test-results/run-2026-12-08_20-38-16_UTC-frontend-t4pi6d_2/report.json`
- `.test-results/run-2026-12-08_21-51-28_UTC-all-h6x61p1x/report.json`

The runner explicitly excluded `tests/dev/test_windows_ca_trust.py` because
native Linux is the supported evaluation platform. This is a platform
exclusion, not a failed test or evidence of Windows/WSL acceptance.

## Manual browser acceptance

The following totals are the operator-confirmed results of the executed
checklists, including the additional UI/UX verification. The ten main stages
account for 186 checks; UI/UX adds 26.

| Scenario | Passed | Main observations |
| --- | ---: | --- |
| 1. Incident creation and persistence | 11/11 | Real origin selection, creation, persistence after reload and list refresh |
| 2. Incident editing and lifecycle | 15/15 | Title, severity, commander, status transitions, reopening, timeline and cross-client updates |
| 3. Timeline and notes | 14/14 | Persisted notes, multiline text, live delivery, filters and no visible duplicates |
| 4. Two-user realtime synchronization | 15/15 | Bidirectional updates, different-room UI isolation, repeated navigation and no duplicate display; rate-limit observation below |
| 5. Optimistic locking | 15/15 | Concurrent drafts, stale-save prevention, explicit reload of current values, persisted final edit |
| 6. Disconnect and reconnect | 20/20 | Retained last-known state, blocked writes, missed updates recovered automatically and resumed live delivery |
| 7. Live topology and Blast Radius | 23/23 | Matching origins, real analysis, freshness, graph modes, independent rerun and reload |
| 8. Infrastructure failure and recovery | 25/25 | Demo Lab outage, two-client updates, stale result invalidation, recovery and cleanup |
| 9. Dashboard navigation | 24/24 | Real incident counts, banner, list filters, links and explicit refresh |
| 10. Error handling and edge cases | 24/24 | Invalid/nonexistent routes, form validation, cancellation, anonymous redirect and login recovery |
| Additional UI/UX verification | 26/26 | Commander selection, timeline colors/filters, graph modes, node details and long labels |
| **Total** | **212/212** | **All reported checklist items passed** |

The UI/UX refinements were made after the initial three scenarios, then checked
on the updated runtime before continuing with scenario 4. The full automated
regression above covers the final implementation. The browser checks are not
an assertion that each original step was rerun from scratch at the final SHA.

Scenario 5 verifies client-side stale-draft prevention and reconciliation;
actual HTTP `409 INCIDENT_VERSION_CONFLICT` handling is covered by automated
regression. A browser-side HTTP 409 race was not separately recorded.

Scenario 6 was reported passing without a manual page refresh. Exact network
outage duration, heartbeat detection latency and individual transport frames
were not captured in this record.

### Infrastructure failure and freshness

Scenario 8 uses the disposable [Demo Lab](../../demo-lab/README.md) (see also its
[terminal acceptance evidence](../demo-lab-e2e.md)). A dedicated incident
uses `svc:ft-demo-lab:api` as its recorded origin. With both browsers connected,
stop only the lab API, observe API Down / Web Degraded / DB Healthy, invalidate
previous analysis and run a fresh analysis. Restart the lab API, observe
recovery and repeat analysis after the topology stabilizes. Resolve the test
incident, remove the lab and verify the core application's health.

All 25 checklist items were reported passing. Exact topology revisions and
individual Docker command outputs for this run were not separately captured.
The lab uses real Docker containers and healthchecks with mock HTTP services;
this is not a failure of the application's actual database or a causal attack
simulation. Graph Engine results describe potential structural impact.

## Observed issues and decisions

- During the graph refinement, the first frontend run reported 211/212 counted
  tests: the Node ESM runner could not resolve the extensionless
  `./graph-presentation` import from `topologyToFlowElements.ts`. Adding `.ts`
  fixed the module load; the rerun passed 217/217, lint and build. The fix is
  included in `99859f6`. The initial run's unusually long duration was not
  diagnosed; subsequent runs completed normally.
- During scenario 4, rapid Back to list / reopen navigation triggered a
  `TOO_MANY_REQUESTS` room-join error. The operator reported recovery after a
  browser reload. The shared gateway allows 10 commands per 10-second sliding
  window per connection; a room cycle sends leave and join commands. The exact
  number of commands and server-side room membership were not captured.
  The guard is intentionally retained. Allow the window to expire before
  retrying a rejected join. Manual recovery without a reload was not separately
  recorded for this rate-limit event.
- During scenario 9, the operator confirmed that new incidents and edits in a
  different session do not update the incident list or Dashboard until
  navigation/refresh. This matches the v1 contract: there is no global incident
  list stream. Open incidents counts only `open`, while Active incidents also
  includes `investigating`. The operator accepted these behaviors unchanged for
  #208. No extra realtime list or Dashboard changes are included.

No blocking defects were reported at the end of local acceptance.

## Repeatable acceptance procedure

Use disposable development accounts and the configured HTTPS origin. Run from
the repository root with the trusted application already initialized:

```sh
make test
make refresh
make health
```

1. In two separate authenticated sessions, create an incident using a current
   graph node. Refresh the second client's list, open the same room and verify
   persistence, edits, lifecycle transitions, notes and bidirectional events.
2. Open concurrent editors. Save in one session, verify the other cannot
   overwrite with a stale draft, then load current values and save explicitly.
3. Switch one client between two rooms; verify notes remain in their intended
   room and repeated navigation does not duplicate visible events. Pace room
   commands to respect the gateway limit.
4. Interrupt one client's network/transport while keeping the other online.
   Confirm an actual disconnection, keep last-known data visible with writes
   disabled, make changes in the connected client, restore connectivity and
   verify automatic join and REST reconciliation without a page reload.
5. Run Blast Radius in each room session. Compare results at the same current
   revision, inspect both graph projections and verify that node selection
   does not change recorded origins. Reload and rerun the analysis.
6. Perform the lab-only outage procedure below; allow Docker healthchecks and
   Collector updates to settle between commands. Verify both browsers without
   reloading during live transitions.
7. Verify Dashboard/list counters and filters after explicit refresh, links to
   the correct incident, invalid and nonexistent UUIDs, form validation and
   authentication. Use existing data rather than deleting incidents.

```sh
make demo-up
make demo-status
# Create a test incident with origin svc:ft-demo-lab:api; obtain Current analysis.
make demo-stop SERVICE=api
make demo-status
# Check Down/Degraded, stale analysis and recompute after stabilization.
make demo-start SERVICE=api
make demo-status
# Check recovery and recompute; resolve the test incident.
make demo-down
make health
```

Use only the lab-specific lifecycle commands. Do not run `make down`, reset
application volumes or reinitialize Vault for this test. Never inject a fault
into the actual Backend, PostgreSQL, Vault, Collector or Nginx services.

## Known limitations and outstanding work

- Room event filtering is not incident authorization or tenant isolation.
  Under v1 any authenticated user can read, join and edit any incident.
- No automatic incident creation, room roles/participants, incident chat,
  runbook, mutable origin IDs, topology history/replay or stored analyses are
  provided by the implemented contract. Direct messaging is separate.
- Analysis results are per-view, on demand and not persisted in incident
  records; infrastructure changes do not automatically create timeline entries.
- Incident lists and Dashboard incident summaries remain REST snapshots.
  Non-incident Dashboard integration and remaining runtime mock cleanup are
  tracked separately in #209 and #210.
- Empty incident data is covered by automated tests; a completely empty
  production-like browser list was not tested by deleting existing records.
- No separate responsive viewport matrix, natural session expiry, Collector
  outage with an otherwise connected socket, or fresh-install acceptance is
  claimed here. The documented manual tests do not establish production
  readiness or comprehensive failure-mode coverage.
- Final PR CI and team review are outstanding. Update their status only when
  actual results are available; the recorded implementation SHA remains the
  reference for the local results.

Do not commit passwords, cookies, Vault secrets, raw private logs or test
account details in acceptance evidence.
