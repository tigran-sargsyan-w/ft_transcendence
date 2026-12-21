# Prometheus readiness policy (development)

Issue #192 hardens read-only readiness verification after startup and reboot
recovery. It does not change the monitoring topology, scrape configuration,
security controls, application functionality or lifecycle permissions.

## Policy

- One Prometheus readiness owner: `bootstrap_prometheus.check_ready()`.
  Standalone `--check-prometheus`, initialization, unified health/readiness,
  routine startup/recovery and the Grafana dependency check use this policy.
- A 60-second monotonic deadline covers all complete check attempts, their
  transitive prerequisite and Docker subprocess execution, and polling sleeps.
  Each retry uses the same deadline; polling waits at most three seconds.
  Healthy checks do not sleep. The budget is per readiness invocation, not
  a timeout on the entire multi-stage startup or recovery command.
- The three HTTP requests have independent five-second abort signals,
  including response consumption; redirects are refused. The Docker exec
  client has a separate 20-second upper timeout, further constrained by
  the complete-check worker deadline.
- A local read-only worker process group is terminated and reaped on timeout
  or interruption. No container restart, recreate, reset, configuration
  change or data removal is performed by the readiness policy. A remote
  Docker exec process is not guaranteed to terminate with its local client;
  the Node requests also have their own bounded timeouts.
- Every attempt repeats the original container identity, resource,
  support-service dependency, running-state, scrape-target and metric
  checks. No trust decision is cached across Prometheus retries.
- Unified monitoring checks do not wrap this policy in the generic
  three-attempt retry loop. Grafana retains retries for its own HTTP
  checks, with repeated Grafana identity checks, but its Prometheus
  prerequisite is checked once per Grafana verification.
- A missing or verified stopped container is reported separately so that
  explicitly authorized initialization and existing-container startup
  may follow their original guarded lifecycle paths. A failed check of an
  already-running Prometheus is not a signal to restart or reprovision it.
  Losing the container during a transient retry is a hard failure.

## Diagnostics

The Node probe, Python worker and orchestration layers use fixed reviewed
reason codes. No raw response bodies, Docker inspection output, child
command output, credentials or exceptions are included in readiness
diagnostics. Standalone checks report WAIT lines immediately; routine
unified checks forward only exact allowlisted messages after the child
check returns. Initialization uses its existing safe progress renderer.

| Category | Reason codes | Policy |
|---|---|---|
| Transient HTTP | READY_HTTP_UNAVAILABLE, TARGETS_HTTP_UNAVAILABLE, METRICS_HTTP_UNAVAILABLE | Retry |
| Scrape not yet healthy | COLLECTOR_SCRAPE_PENDING, COLLECTOR_SCRAPE_DOWN | Retry |
| Expected series not collected | METRIC_NOT_AVAILABLE | Retry |
| HTTP protocol/status error | READY_HTTP_INVALID, TARGETS_HTTP_INVALID, METRICS_HTTP_INVALID | Fail |
| Initial collector discovery | COLLECTOR_TARGET_MISSING | Retry only immediately after an authorized Prometheus start; otherwise fail |
| Target response | INVALID_TARGETS_RESPONSE, COLLECTOR_TARGET_DUPLICATED, INVALID_TARGET_HEALTH | Fail |
| Metric response | INVALID_METRICS_RESPONSE, INVALID_METRIC_VALUE | Fail |
| Identity and security | TRUST_IDENTITY_INVALID, TRUST_PRIVILEGES_OR_NETWORK_INVALID, TRUST_MOUNTS_INVALID, TRUST_CREDENTIALS_INVALID | Fail |
| Dependencies | PREREQUISITE_RESOURCES_MISSING, PREREQUISITE_SUPPORT_FAILED, TRUST_OR_DEPENDENCY_FAILED | Fail |
| Execution/protocol | PROBE_EXEC_TIMEOUT, PROBE_EXEC_UNAVAILABLE, PROBE_EXEC_FAILED, PROBE_PROTOCOL_INVALID, PROBE_UNCLASSIFIED, WORKER_EXEC_FAILED, CONTAINER_STATE_INVALID | Fail |
| Deadline | READINESS_DEADLINE_EXCEEDED | Fail |
| Not started | NOT_STARTED | Nonzero read-only result; guarded lifecycle may act where explicitly authorized |

Only explicitly recognized temporary network/HTTP failures, unhealthy
collector scrapes and empty valid result vectors are retried. Unknown
errors, duplicated collector targets, malformed JSON, invalid
response shapes or non-binary presence values are refused immediately.
A missing collector target is retried within the existing deadline only
when the guarded apply workflow has just started Prometheus.
For an already-running container or a normal read-only check, it remains
an immediate failure.
A valid presence metric must be a single Prometheus vector sample with
a finite numeric timestamp and a string value of "0" or "1"; null,
booleans and empty strings are not accepted as zero.

Example of recovery within the budget:

```text
WAIT: Prometheus readiness: COLLECTOR_SCRAPE_PENDING
WAIT: Prometheus readiness: METRIC_NOT_AVAILABLE
PASS: Prometheus HTTP readiness retry
RESULT: PROMETHEUS READY (read-only)
```

Example of persistent readiness failure:

```text
WAIT: Prometheus readiness: COLLECTOR_SCRAPE_DOWN
ERROR: Prometheus readiness: READINESS_DEADLINE_EXCEEDED
RESULT: PROMETHEUS REFUSED (no resources removed)
```

Run the standalone command to localize an observed failure:

```sh
./scripts/bootstrap.sh --check-prometheus
```

The 15-second scrape interval and 10-second scrape timeout remain unchanged.
These timings motivate the readiness window but do not establish the
historical intermittent failure's root cause. Record the actual reason
code if the symptom recurs; do not diagnose every readiness failure as
scrape lag.

## Automated acceptance

```sh
python3 -m unittest discover -s scripts/dev -p 'test_bootstrap_prometheus*.py' -v
python3 -m unittest discover -s scripts/dev -p 'test_*.py'
python3 -m unittest discover -s tests/dev -p 'test_bootstrap*.py'
```

The new tests exercise the actual JavaScript against synthetic responses
(no network), the fixed worker protocol, a deterministic monotonic clock,
real local child-process cancellation, controlled delayed/persistent worker
outcomes and workflow dispatch. The JavaScript fixture tests require a
modern Node executable on the host and are explicitly skipped when absent;
run them in a Node-enabled test environment rather than count skips as passes.

## Runtime acceptance (record actual results before merge)

1. On the existing VM, verify standalone readiness, `make health`,
   `make check-all`, `make up` and the established startup idempotency
   acceptance. Record any WAIT codes and elapsed times.
2. On a separate clean Ubuntu VM, initialize from the reviewed branch.
   Verify the complete stack with the same health/readiness commands.
3. Reboot the fresh VM and run `make recover` from a real terminal,
   entering the required distinct Vault shares only into hidden CLI
   prompts. Immediately run `make health && make check-all` and the
   standalone Prometheus check. Repeat the reboot/recovery cycle and
   record both outcomes, durations and any reason codes.
4. Verify the existing application and monitoring acceptance checks,
   including Grafana access and real metrics. Do not alter monitoring
   configuration or pause/delete production containers to simulate delays.
   Use the isolated controlled readiness fixture tests for the within/
   beyond-budget scenarios.

## Recorded acceptance — 2026-11-29

Branch: `fix/192-prometheus-readiness`.
Tested commit: `ad83be4`.
Environment: existing development VM and an independent fresh Ubuntu
26.04 amd64 VM with four vCPUs and approximately 3.3 GiB RAM.

### Automated verification

| Verification | Result |
|---|---|
| Focused Prometheus regression | 38/38 passed |
| Full infrastructure regression | 972/972 passed |
| Bootstrap integration regression | 50/50 passed |
| Total automated regression | 1022/1022 passed |
| JavaScript HTTP probe fixtures | Passed, no skips |
| Controlled delayed readiness | Passed within test deadline |
| Controlled persistent failure | Rejected after test deadline |
| Hard failure and safe diagnostics | Passed |

The focused suite is included in the full infrastructure regression.
Controlled deadline scenarios use isolated worker fixtures with reduced
test budgets rather than live monitoring configuration changes.

### Existing development VM

| Verification | Result | Duration |
|---|---|---:|
| Standalone Prometheus | PASS | 8.270s |
| Health report | 8/8 PASS | 31.0s |
| Unified readiness | 8/8 PASS | 30.9s |
| Routine startup | 8/8 PASS | 40.034s |
| Startup idempotency | 3/3 PASS | 224.6s |

Routine startup encountered `COLLECTOR_SCRAPE_DOWN` and recovered
through the bounded readiness policy. The startup fast path completed
without resuming existing services.

Startup idempotency verified no container recreation, restart or
migration-history drift across three guarded startup attempts.

### Independent clean-VM acceptance

Initial dependency installation correctly paused for Docker group
membership activation. After reboot, initialization completed 21/21
stages in 699.2s. Health and unified readiness both passed 8/8
in 31.7s and 30.2s respectively.

### Extended reboot reliability acceptance

| Trial | Recovery | Health | Check-all |
|---|---:|---:|---:|
| 1 — standard | 240.3s PASS | 30.3s PASS | 28.8s PASS |
| 2 — standard | 223.0s PASS | 31.5s PASS | 29.5s PASS |
| 3 — Vault UI enabled | 161.7s PASS | 24.7s PASS* | 24.4s PASS* |
| 4 — standard | 173.0s PASS | 25.6s PASS | 25.2s PASS |
| 5 — standard | 158.4s PASS | 25.2s PASS | 24.7s PASS |
| 6 — controlled CPU load | 222.3s PASS | 29.2s PASS | 30.0s PASS |

All six core recovery invocations completed 13/13 stages.
Durations include the operator-entered Shamir unseal stage.

*Trial 3 initially failed the health report at the optional Vault UI
lifecycle check after 12.6s; check-all was not executed at that point.
The explicitly enabled administrative gateway remained stopped after
reboot, as required by its existing restart policy. Standalone
Prometheus passed in 6.106s before manual gateway activation.
Explicit `make vault-ui-enable` completed 6/6 stages in 1.2s,
after which both complete-stack checks passed. The gateway was
explicitly disabled before the subsequent reboot trials.

Trial 2 encountered two `COLLECTOR_SCRAPE_DOWN` WAIT messages
followed by `PASS: Prometheus HTTP readiness retry`.
Recovery and the immediate full health/readiness checks succeeded.

The existing backend-agent recovery wait also activated successfully
during trials 1, 4 and 6.

### Controlled resource pressure

Trial 6 used two bounded CPU workers on the four-vCPU guest.
The 28-second interval sample recorded 78–90% CPU non-idle time,
active swap traffic and up to 6% I/O wait. Recovery and both
subsequent full-stack checks passed.

This is a single controlled-load trial, not continuous monitoring
of resource pressure throughout recovery or an exhaustion test.
The initial Python load-generator attempt failed because of the
Python 3.14 forkserver/stdin interaction; the successful trial
used bounded shell workers instead.

### Browser and monitoring verification

- Application HTTPS and Grafana access: PASS.
- Both provisioned dashboards present: PASS.
- Monitoring Pipeline dashboard: 6/6 panels verified.
- Collector and Prometheus scrape status: UP.
- Real and historical monitoring metrics visible: PASS.
- Demo Lab dashboard rendering and incident replay: NOT TESTED
  again for this change.

### Conclusions and limitations

Two naturally observed transient collector scrape failures were
handled successfully: one during routine startup and one during
reboot recovery. No unresolved core recovery failure was observed.
The precise cause of the historical pre-fix failure remains unknown.

An additional static reliability review identified attempt-based
timeouts, inconsistent retry classification and potential delayed
readiness in other services. No additional implementation change
was justified by the observed runtime results.

Extreme memory exhaustion, disk exhaustion, Docker daemon failure
and production disaster recovery were not tested. All six reboot
trials used the same fresh VM. These results establish acceptance
in the tested scenarios, not a guarantee against every future failure.

Local automated and runtime acceptance: PASS, with the documented
Vault UI lifecycle exception and untested scenarios above.
Pull request CI acceptance: PENDING.
