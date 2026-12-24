# Dashboard — real-data integration (Issue #209)

> Dashboard integration merged into `main` in [PR #223](https://github.com/tigran-sargsyan-w/ft_transcendence/pull/223). The record below preserves the original test scope, results and pre-merge status.

Status: implementation and local automated regression passed; browser acceptance
completed with one scenario explicitly skipped. PR CI, team review and merge
remain pending at the time of this record (2026-12-09, Europe/Paris).

## Scope and evidence

- Issue: [#209 — integrate real dashboard data](https://github.com/tigran-sargsyan-w/ft_transcendence/issues/209).
- Branch: `feat/209-real-dashboard-data-integration`.
- Base: `fe6ac01b3d740ff46b9447600189c71771bbc463` (merge of PR #222).
- Tested implementation: `abebf2f` (five implementation commits).
- Implementation diff: 19 frontend files, 608 insertions, 146 deletions,
  including 32 additional frontend regression tests.
- Runtime: Ubuntu developer VM, existing Vault-backed Docker deployment,
  HTTPS at `https://localhost:8443`, Chrome and Opera browser acceptance.

This record uses the operator's terminal output and confirmed browser
checklists. Browser results are reported manual acceptance, not automated
browser CI or independently archived evidence for each assertion. No final
PR CI result is claimed.

## Data sources and update semantics

`frontend/src/pages/Dashboard.tsx` composes the existing authenticated data
layers. The feature adds derived view state under
`frontend/src/features/dashboard/`, not another data transport.

| Component | Authoritative source | Update mechanism |
| --- | --- | --- |
| Welcome banner | AuthContext | Existing authenticated state |
| Open incidents | Incident REST snapshot | Initial load and Refresh incidents |
| Resolved in last 7 days | Incident REST snapshot | Initial load and Refresh incidents |
| Active incidents | Incident REST snapshot | Initial load and Refresh incidents |
| Critical incident banners | Incident REST snapshot | Initial load and Refresh incidents |
| Services down | TopologyProvider | Existing topology subscription |
| Services health | TopologyProvider | Existing topology subscription |
| Critical Nodes | Analyses API, critical_nodes | Automatic per current revision/generation; manual Refresh |
| Potentially impacted services | Analyses API, blast_radius | Explicit run for selected active incident |
| Friends Online | UserManagementProvider | Existing presence events and friendship refresh |

Dashboard uses one page-local `useIncidentList()` and one
`useTopologyAnalysis()` controller for both analysis cards. It consumes the
existing `useTopology()` and `useUserManagement()` contexts. No additional
socket connection, topology subscription, presence listener or independent
friendship polling is introduced. Analysis results are page-local, not a
persistent cross-page cache. No changes to backend, schema or API contracts
are included.

### Incident consistency (#174)

- Open incidents counts only `open`; the card explicitly says Open status
  only. Active incidents includes `open` and `investigating`.
- Critical banners show active SEV1 incidents. The impact selector uses the
  same active-incident selector as the list and banners.
- Resolved in last 7 days counts currently resolved incidents whose
  `resolvedAt` is within the rolling 168-hour interval ending at the time of
  calculation, inclusive. Reopened incidents, older timestamps and future
  timestamps do not count. This is not a calendar-week metric.
- A successful empty snapshot yields zero. Before any successful read, counters
  are unavailable. A failed refresh retains the last known snapshot with a
  visible warning. There is no global incident event feed in v1; changes from
  other users require the agreed REST refresh or navigation/reload.

See [Incidents API](./incidents-api.md) and the existing
[Incident Room contract](./incident-room-contract.md).

### Services and health filters (#176)

`dashboardServiceView()` uses the same service projection, status counts and
notices as Topology. Only nodes of kind `service` count. Services down counts
only `down`, not degraded, unknown or compromised. Status filters include
All and every supported status, including zero-count statuses. All is the
initial/reset selection; buttons expose their active state via `aria-pressed`.
A selected filter remains visible even when its last matching service recovers.
Filtering never changes the environment-wide counts. No-match, current empty,
waiting and last-known states are distinguished. Stale topology can remain
visible with an explicit last-known notice; missing topology is not zero.

See [Realtime topology protocol](./realtime-topology.md).

### Graph Engine analyses (#149 coordination)

Critical Nodes uses validated `critical_nodes` results from the existing
analysis controller. At most three rows are displayed, ordered by score
(descending, then node ID for ties), with the existing criticality levels and
reason labels. Current results include revision and analysis time; stale,
unverifiable, pending and failed results do not drive current findings.
Automatic critical analysis reuses the controller's settle/debounce,
minimum automatic request interval and rate-limit handling. Manual Refresh
is also available when permitted by the controller.

Potentially impacted services requires selection of an actual active incident
and a manual Run blast radius. Its environment and recorded origin nodes must
match the current topology; removed or invalid origins block requests rather
than substitute other nodes. A matching, current result counts affected
service nodes excluding all origin nodes, not confirmed damage. It reuses
`incidentImpactView()` and its freshness, environment, seed, generation and
revision checks. The card additionally binds the result to the selected
incident and request, so changing selection cannot relabel a previous result
as another incident's even if both use the same origins. A resolved or removed
selection is cleared after an authoritative incident refresh. While an incident
snapshot is refreshing or unavailable, current impact is withheld. No result,
failed analysis, invalid origins, stale result or unavailable topology yields
an em dash; a successful matching zero-impact result yields zero. Both cards
respect the existing controller's rate-limit pause and disposal semantics.

See [Analyses API](./analysis-api.md). This integration does not add a new
analysis algorithm, persistent analysis history or global impact metric.

### Friends Online

The former Team card is labelled Friends Online. The population is the
current user's accepted friends, not an organization or all signed-in users.
`dashboardPresenceView()` derives the online count and displayed users from
`UserManagementProvider` only when presence is synchronized and the friends
snapshot is available. The total is unavailable during initial loading or a
failed friendship read; online count is unavailable while presence is not
ready. The card never interprets disconnection as all friends being offline.
A synchronized empty list produces 0/0. User avatars and profile links reuse
the existing User Management components and routes. Friendship changes use
the provider's existing refresh (including its 10-second visible-page
interval and focus refresh); presence updates use its existing socket events.

See [User Management frontend integration guide](./user-management-frontend-api.md).

## Dashboard KPI presentation

The four summary cards use the compact StatCard layout in a responsive grid
(one column by default, two at the small breakpoint, four at the large
breakpoint). Analyze impact opens a portaled Radix popover containing the
incident selector, recorded origins, run control, detailed analysis status,
revision/time and incident room link. The compact card retains the current
count and a short status/incident description. Closing the popover does not
reset the selected incident, discard the request or start another analysis.
Other StatCard consumers keep the default layout. This presentation refinement
uses the same data and request lifecycle. The full regression below refers
to the tested implementation commit recorded above. After the compact KPI
refinement, frontend lint, all 249 frontend tests and production build
passed again. Development refresh passed all 8 stages (154.3 s).
The operator confirmed all 10 applicable UI refinement checks.

## Automated regression

Each implementation commit passed frontend lint, Node test suite and
production build before commit in the Ubuntu VM.

| Commit | Scope | Frontend tests |
| --- | --- | ---: |
| `b959e92` | Live topology and service health | 224/224 |
| `f18492e` | Real critical node analysis | 229/229 |
| `4c010f0` | Incident-based blast radius | 242/242 |
| `3d8a286` | Friends presence | 248/248 |
| `abebf2f` | Incident status semantics | 249/249 |

Additional targeted tests: services/filter state (7), criticality (5),
incident impact (13), presence (6), and mixed incident status consistency (1).
Frontend baseline: 217 tests; final: 249 (+32).

Final local `make test`: **26/26 suites, 2401/2401 counted tests passed**.
The baseline was 2369 counted tests. The report is local to the operator's
checkout:

`.test-results/run-2026-12-08_23-12-44_UTC-all-14vjwbph/report.json`

`make refresh`: 8/8 stages passed (146.4 s), DEVELOPMENT REFRESHED.
`make health`: 8/8 stages passed (29.7 s), DEVELOPMENT HEALTHY (read-only).
The Windows/WSL CA trust integration test remains excluded by the existing
runner; native Linux is the supported evaluation platform.

## Browser acceptance

| Scenario | Reported checks | Result |
| --- | ---: | --- |
| 1. Dashboard initial load and incident consistency | 15/15 | Passed |
| 2. Live services and health filters | 19/19 | Passed |
| 3. Critical Nodes analysis | 19/19 | Passed |
| 4. Incident-based Blast Radius | 24/24 | Passed |
| 5. Friends Online and presence | 21/21 | Passed |
| 6. Disconnect and reconnect | Not executed (24 planned) | Skipped |
| 7. Infrastructure failure and recovery | 25/25 | Passed |
| 8. Navigation, responsive layout and final audit | 23/23 | Passed; 2 N/A |
| 9. Compact KPI layout refinement | 10/10 | Passed; 1 N/A |

Total: 156/156 applicable checks reported passed; eight scenarios passed,
one skipped. Three theme-related checks are not applicable because
theme switching is not an implemented application feature. Test 6 was explicitly waived by the operator because the existing
shared reconnect mechanisms had been tested in earlier integration work.
The automated suite also covers relevant state handling, but this does not
constitute a separately executed Dashboard offline/reconnect browser test.

The reported scenarios cover data comparison between Dashboard and Topology,
incident filtering and refresh, analysis selection/isolation, friends
presence and relationship changes, Demo Lab service failure and recovery,
responsive navigation, compact KPI presentation and shared socket use. The
Demo Lab scenario includes starting the isolated lab, stopping/restarting API,
observing service/analysis updates, resolving the test incident, removing the
lab and checking health. Specific screenshot archives, network traces and
raw per-assertion logs were not collected for this record.

## Delivery boundary and remaining work

- #174 and #176 behavior is covered by the implementation and local reported
  acceptance. Issue closure remains a repository/PR decision.
- Dashboard has no runtime imports of the former mock topology, criticality,
  blast-radius or team data. Issue #210 removes the remaining obsolete
  frontend fixtures, legacy team components, and unused RiskMap and
  Organization routes. Test fixtures and Demo Lab are retained.
- New analytics infrastructure, topology history, new modules, organization
  membership and unrelated redesign remain out of scope.
- Unified CI for the eventual PR, team review and merge remain pending.
- Dashboard-specific manual reconnect coverage remains unexecuted; do not
  treat the skipped scenario as a browser pass.

## Final frontend cleanup (Issue #210)

Implementation commit: `b6464203eb2c50c5e5ce216570c24bf343994ca7`.

The final cleanup removes obsolete runtime fixtures, unused legacy team
components, and unsupported RiskMap and Organization pages and routes.
Misleading organization labels are replaced with the application name.

The supported application routes, authoritative data integrations,
automated test fixtures, decorative homepage topology and Demo Lab
remain intact.

### Validation evidence

Operator-reported validation performed on 2026-12-10:

| Check | Result |
| --- | --- |
| Local dependency audit | PASS |
| Remaining obsolete runtime references | None detected |
| Frontend lint | PASS |
| Frontend automated tests | 249/249 |
| Frontend production build | PASS |
| Full source regression | 2401/2401 counted tests |
| Full regression suites | 26/26 |
| Development refresh | 8/8 stages |
| Development health | 8/8 stages |
| Manual browser acceptance | 29/29 checks |
| Git diff validation | PASS |

The Windows/WSL CA integration test remains explicitly excluded from the
supported native Linux evaluation environment.

Browser acceptance covered retained routes, removed-route fallback behavior,
navigation, real data integrations, graph analyses, authentication,
responsive layouts and unexpected console/network errors.

No new product features, backend contracts, database schema changes or
infrastructure changes are introduced by this cleanup.

The results above apply to the implementation commit. Final PR CI and
team review remain pending.
