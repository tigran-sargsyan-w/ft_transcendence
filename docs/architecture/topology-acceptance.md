# Live topology — integration acceptance (Issues #207 and #212)

> Live topology and analysis merged into `main` in [PR #214](https://github.com/tigran-sargsyan-w/ft_transcendence/pull/214). The record below preserves the original test scope, results and pre-merge status.

Status: local functional acceptance recorded on 2026-12-05, with the
Collector-outage scenario explicitly skipped by the operator. Final #207
review and PR CI validation remain pending.

## Scope and runtime preparation

Tested branch: `feat/207-real-time-topology`, commit
`595ec45d61998338e9024b584f60b0502dc4976e` (PR #213 merged into the feature
branch). The working tree matched the CI-tested #212 commit `7c2dd08`.
The local environment was an initialized Ubuntu developer VM, using the
Vault-backed application through `https://localhost:8443`.

The frontend image was rebuilt for #207; #212 rebuilt the Collector and
recreated only Collector, Backend, Frontend and Nginx in reviewed, scoped
maintenance steps. The existing Backend, Frontend and Nginx images were
preserved during the metadata upgrade. Identity, configuration and readiness
checks were retained. No Vault reinitialization, database reprovisioning or
change to guarded startup was required. Frontend source checksums matched the
running container after integration.

See the [realtime protocol](./realtime-topology.md),
[Collector contract](./collector-contract.md#dependency-metadata-contract-212),
[topology mapping](./topology-mapping.md) and [analysis API](./analysis-api.md).
The authenticated frontend reuses the shared realtime connection. Analyses
are HTTP requests against a revision of the canonical graph; stale results
are not presented as current findings.

## Recorded regression results

| Check | Result |
| --- | --- |
| Local `make test` after PR #213 integration | 26/26 suites, 2185/2185 counted tests passed |
| Frontend tests | 99/99 passed |
| Backend unit / E2E | 260/260 / 281/281 passed |
| Collector tests | 79/79 passed |
| Graph Engine tests | 24/24 passed |
| Frontend and Backend lint/build; Collector typecheck/build | Passed |
| Infrastructure health after integration and Demo Lab cleanup | 8/8 stages passed |
| #212 CI ([run 47548451767](https://github.com/tigran-sargsyan-w/ft_transcendence/actions/runs/47548451767)) | Success; workflow dispatch on `7c2dd08` |
| Final #207 PR CI | Pending |

Local report: `.test-results/run-2026-12-05_17-48-24_UTC-all-zpjc7vh0/report.json`.
The Windows/WSL CA-trust test was excluded by the runner; native Linux is
the supported evaluation platform. The source regression is not equivalent
to the separately executed live test profile or manual browser acceptance.

## Live topology and analyses

The initial guarded deployment had empty standard Compose dependency labels
for the four affected core services. #212 added authoritative custom metadata
while retaining standard-label fallback, with configuration consistency and
Collector normalization, snapshot and event tests. After the scoped upgrade,
all six missing core dependency relationships were restored:

- Collector -> Docker Proxy; Backend -> PostgreSQL and Vault Backend Agent.
- Frontend -> Backend; Nginx -> Frontend and Backend.

The two previously visible standard-label fallback edges also remained.
The browser displayed 16 services (12 healthy, 4 down), service details and
actual dependency relationships. The four down entries were stopped optional
UI containers and a completed one-shot service; they did not indicate failure
of the core application. The PostgreSQL Blast Radius returned Backend at
depth 1, Frontend and Nginx at depth 2 (three impacted services excluding
the seed). Nginx Attack Paths returned seven paths on revision 183. Critical
Nodes returned nonzero structural scores for PostgreSQL, Vault Backend Agent
and Backend. Missing event history and logs were not fabricated.

## Demo Lab acceptance

The following scenarios were executed on the isolated `ft-demo-lab` project.
The main application remained available. Counters refer to the full service
projection, not only the Demo Lab.

| Scenario | Recorded result |
| --- | --- |
| Baseline and discovery | 16/12/4 -> 19/15/4 (services/healthy/down); web -> api -> db; DB Blast Radius = 2 |
| API degradation and recovery | API and Web degraded, DB healthy; 19/13/4 -> 19/15/4 |
| Cascading DB failure | All three lab services degraded; 19/12/4, recovery to 19/15/4; Blast Radius 2 with depths 1 and 2; r309 and r312 invalidated; Critical Nodes current at r314 |
| Hard API outage and recovery | API down, Web degraded, DB healthy; 19/13/5 -> 19/15/4; service node and dependencies retained |
| Dynamic discovery | Worker added and removed; 19/15/4 -> 20/16/4 -> 19/15/4; API Blast Radius 1 -> 2 -> 1; API criticality 0.14 -> 0.27 -> 0.14; stale findings hidden at revision changes |
| Container recreation | API physical ID changed; DB and Web IDs preserved; logical API ID and dependencies restored; selection cleared on removal; current Blast Radius 1 at r327 |
| Cleanup | 16/12/4 restored; selected service and seed cleared; old analysis stale; Critical Nodes current at r333 |

All seven main scenarios passed. Fresh API Blast Radius invalidation specifically
at the hard-stop transition was not separately captured; invalidation was
verified in the other scenarios. Worker selection cleanup was not independently
captured at Worker removal; selected-node removal was verified during API
recreation and full lab cleanup. The expanded seed dropdown was not separately
captured after cleanup, but the selected seed was cleared.

The first cleanup verified unchanged IDs for 16 non-lab containers and seven
non-lab networks, and an unchanged inventory of 41 volume names. No lab
containers or networks remained. This is not a byte-level volume-content or
backup/restore verification.

## WebSocket recovery

| Scenario | Recorded result |
| --- | --- |
| Disconnect and reconnect, same revision | PASS; r376 retained, cached graph and counters preserved, analysis controls disabled, old findings stale, new Critical Nodes calculated at r376, manual PostgreSQL Blast Radius restored to 3 |
| Missed topology updates | PASS; 16 services cached during disconnect, 19 after reconnection; r376 -> r381; both lab dependency edges recovered, DB Blast Radius = 2, HTTP 200 |

DevTools Offline alone did not close the existing WebSocket in the observed
browser. The test therefore used Offline plus a forced Engine.IO transport
close on the existing shared Socket.IO instance, without calling the manual
Socket.IO disconnect method or reloading the page. A disconnect and reconnect
were observed in the first scenario; HTTP polling 200 and WebSocket upgrade
101 were observed on recovery. Old results remained invalid even at the same
revision, demonstrating the frontend connection-generation behavior. Natural
heartbeat detection latency was not separately measured. The second scenario's
lab startup was evidenced by the recovered browser graph and successful analysis,
not a separately captured terminal status log.

## Responsive and console acceptance

On 2026-12-05 the operator reported that the complete browser checklist passed
at 1920x1080, 1280x800, 768x1024 and 375x812, including graph interaction,
service selection, analyses and table access. No console errors were reported
under normal operation. This is a tester-reported result, not a separately
archived screenshot for each viewport. Deliberate Offline simulation produced
`ERR_INTERNET_DISCONNECTED` for REST and Socket.IO requests; those failures
are distinct from normal-operation JavaScript errors.

## Repeatable acceptance procedure

Use the reviewed local HTTPS application and a disposable Demo Lab. Do not
reset volumes, reinitialize Vault, or use unrestricted Compose operations to
upgrade the main stack. Record normal health before and after the checks.

```sh
make test
make health
make demo-up
make demo-status
make demo-fail SERVICE=api
# Observe API/Web degradation and analysis invalidation.
make demo-recover SERVICE=api
make demo-fail SERVICE=db
# Observe cascading degradation and recompute Blast Radius.
make demo-recover SERVICE=db
make demo-stop SERVICE=api
# Observe Down versus Degraded without losing declared dependencies.
make demo-start SERVICE=api
make demo-add-worker
# Verify API Blast Radius expands to include Worker.
make demo-remove-worker
make demo-recreate SERVICE=api
make demo-down
make demo-status
make health
```

Allow healthchecks and realtime updates to settle between actions. Verify
results in the browser without manually reloading the page during live tests.
For reconnection, first obtain a current analysis, actually interrupt the
transport, verify the stale UI, and restore connectivity. Repeat with lab
creation while disconnected; confirm a new snapshot and clean up the lab.
For final browser checks, restore normal network conditions and clear prior
intentional network-error logs. Check the four viewport sizes above.

## Known limitations and outstanding work

- Phase 6.7 (live Collector outage and recovery while WebSocket remains
  connected): **SKIPPED — operator decision**. This acceptance does not prove
  the deployed Collector stale-status/recovery path. Automated regression and
  WebSocket outage testing are not substitutes for that distinct live test.
- Dependency metadata describes declared Compose startup relationships, not
  all runtime calls, observed network traffic or exploitable attack paths.
  Graph analyses are bounded by the reported graph. The topology view projects
  service nodes and declared service dependencies; complete traffic discovery
  and event/log history are outside this scope.
- Fresh installation, reboot recovery, full deployed live-suite execution and
  natural session expiry are not claimed by this record.
- Final #207 review, integration against the target branch and PR CI remain
  outstanding. Incident Room, Dashboard and remaining mock-runtime cleanup
  belong to the subsequent roadmap issues.

Do not include credentials, cookies, Vault secrets or private account data in
acceptance evidence.
