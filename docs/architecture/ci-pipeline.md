# GitHub Actions CI Pipeline

## Overview

Issue #204 / PR #205 integrates the [Unified Test Runner](../development/unified-test-runner.md)
(issue #202 / PR #203) into GitHub Actions. The regression workflow is
[`.github/workflows/unified-ci.yml`](../../.github/workflows/unified-ci.yml).
It replaces the duplicated legacy `ci.yml` workflow. The separate Project Board
workflow is unaffected.

The regression workflow runs on pull requests targeting `main`, pushes to
`main`, and manual dispatch. Superseded in-progress PR runs are cancelled.
It neither deploys the application nor starts the existing Vault-backed stack.

## Execution architecture

```text
PR / push to main / manual dispatch
                 |
          Unified / plan
                 |
       dynamic component matrix
                 |
  +--------------+---------------+
  | 9 independent profile jobs   |
  | each: runner -> JSON report   |
  +--------------+---------------+
                 |
       Unified / quality gate
                 |
       combined report + summary
                 |
         required merge check
```

The planning job runs `python3 -m scripts.testing.ci_plan`. Its matrix comes
from `scripts/testing/suites.py`, not a second list maintained in YAML.
Every source suite must belong to exactly one component profile. The plan
rejects duplicate or unsafe names, missing suites and selection drift.
Each matrix job executes `python3 -m scripts.testing.runner "$PROFILE"`, the
same entry point as the corresponding local Make target. With `fail-fast: false`,
independent profiles continue after a regression failure. Actual
parallelism depends on available hosted runners.

| Profile | Suites | Local command |
| --- | ---: | --- |
| infra | 8 | `make test-infra` |
| frontend | 3 | `make test-frontend` |
| backend | 3 | `make test-backend` |
| e2e | 1 | `make test-e2e` |
| collector | 3 | `make test-collector` |
| graph-engine | 1 | `make test-graph-engine` |
| acl | 2 | `make test-acl` |
| monitoring | 3 | `make test-monitoring` |
| demo | 2 | `make test-demo` |
| **Total at migration** | **26** | `make test` |

There are currently 11 regression workflow jobs: one planner, nine profile
jobs and one quality gate. `make test` runs the same source suite inventory
sequentially. `quick`, `all`, `full` and `live` are not matrix jobs; CI does
not execute the live checks. See the runner guide for suite scope and the
explicit Windows/WSL-only test exclusion.

Jobs use `ubuntu-latest` and Python 3.12. Timeouts are 5 minutes for planning,
30 per profile and 10 for aggregation. Each job checks out `GITHUB_SHA` (the
PR test merge revision when applicable), not a mutable branch tip. Each
profile verifies a fresh report directory, a non-root identity and no running
Docker containers before running the isolated tests.

## Reports and quality gate

Local raw reports and suite logs stay in the private `.test-results` directory.
In CI, `scripts/testing/ci_report.py collect` validates exactly one local
run report and emits a normalized JSON artifact `ci-report-<profile>` containing
`report.json`. The allowlist includes the profile, run ID, source HEAD and
snapshot SHA-256, UTC timestamps, status, platform exclusions, suite results,
counts, durations and sanitized cleanup status. Raw logs, raw error messages,
file inventory and local diagnostic paths are not copied into these artifacts.
Collection can succeed for a failed regression; it does not override the
failed test step.

The gate downloads all profile artifacts, then runs
`python3 -m scripts.testing.ci_report aggregate`.
The gate publishes a GitHub Job Summary and, if aggregation produces a report,
`ci-combined-report` containing `combined.json`. The combined report includes
expected/received profile and suite counts, passed suites, aggregate test counts,
source hash, matrix status, validated profile reports and validation errors.
Artifacts have seven-day retention; historic run links may outlive artifacts.

The gate succeeds only when planning, matrix execution and artifact download
succeed and all expected reports are valid, complete, consistent and passed.
Missing, unexpected, duplicate or malformed artifacts, source/HEAD disagreement,
invalid counts, incomplete suite results, interrupted/failed runs, unexpected
skips and cleanup errors prevent success. Non-counted checks have suite status
without fabricated individual test counts. A red gate must be investigated.
The job is scheduled with `always()` even after a failed dependency, subject
to GitHub workflow cancellation and infrastructure availability.

## Running and troubleshooting checks

From the root of a trusted native Linux checkout:

```sh
make test-plan
python3 -m scripts.testing.ci_plan | python3 -m json.tool
make test
# Reproduce one failing CI profile, for example:
FT_TEST_PROGRESS=plain make test-infra
```

1. Open the PR Checks tab or the Unified CI run in GitHub Actions. Read the
   plan, failed profile's step output and Quality Gate summary.
2. Inspect the normalized profile report and combined report if available.
   A missing report is itself a gate failure, not a passed test.
3. Reproduce the failing profile at the corresponding source revision on a
   trusted Linux machine. Local runs test the current working tree, including
   eligible untracked changes; use a clean checkout when comparing CI inputs.
4. Read the relevant `.test-results/run-*/<suite>.log` locally. Never publish
   unreviewed raw logs or secrets. Correct the failure, rerun and submit the fix.

For an unambiguous hosted rerun, use **Re-run all jobs**. Artifact names are
stable within a workflow run and uploads use `overwrite: true`; partial job
reruns can retain reports from previously successful jobs. The gate validates
source provenance and report completeness, not a common run-attempt number.
Do not treat a partial rerun as proof that all profiles ran in that attempt.

## Adding or changing checks

Use existing discovery conventions first (see `scripts/testing/snapshot.py`
and the runner guide). For a new suite, update `scripts/testing/suites.py`,
its dispatch adapter in `scripts/testing/runner.py`, inventory rules if needed,
and runner/CI contract tests. Set `counted=True` only for suites that provide
validated framework counts. A new component group enters the matrix through
the registry; no hardcoded CI job list needs editing. Add the corresponding
local Make target and documentation if exposing a new component command.
Check the plan and run the affected profile and full regression. Keep the
quality gate name stable unless branch protection is deliberately migrated.

## Security and repository governance

- Uses `contents: read`, `persist-credentials: false`, and `pull_request`, not
  `pull_request_target`. No application secrets or Project Board token required.
- Disposable test containers and synthetic credentials replace live services.
  E2E uses a private internal PostgreSQL network without published ports.
- The offline test image has no Docker socket or network; the trusted host
  runner uses the local Docker daemon for isolated builds/integration adapters.
  This is not a security sandbox for hostile repository code.
- Legacy coverage is retained: frontend lint/tests/build; backend Prisma,
  lint/unit/build and HTTP/Socket.IO E2E; Collector typecheck/coverage/build;
  Graph Engine production image/pytest; Compose default/all-profile validation
  and service presence; Vault shell/Python compilation, offline suites and ACL;
  NSS prerequisites, bootstrap/benchmark tests, Grafana JSON, WAF and promtool.
  Additional runner, public configuration, provisioning and demo checks run too.
- `Protect main` requires `Unified / quality gate` from GitHub Actions. The
  five former legacy contexts were replaced only after green dual-workflow
  acceptance. PR requirement, deletion protection and force-push protection
  remain enabled. The strict up-to-date rule is not enabled; update/retest
  against current `main` as appropriate before merge. No bypass actors are set.
- The rule was migrated during PR #205 before its merge; other open branches
  may need to incorporate the new workflow from `main` after merge to satisfy it.
  If rolling back, restore the legacy workflow and successful required contexts
  in a coordinated migration; never simply disable protection to force a merge.

## Verified migration acceptance (2026-12-03)

| Scenario | Revision | Hosted evidence | Result |
| --- | --- | --- | --- |
| Positive, both workflows | `c78752c` | [Unified](https://github.com/tigran-sargsyan-w/ft_transcendence/actions/runs/47157068246), [legacy](https://github.com/tigran-sargsyan-w/ft_transcendence/actions/runs/47157068132) | 19/19 jobs; 26/26 suites; 2103/2103 tests |
| Intentional failure | `58471ed` | [Unified](https://github.com/tigran-sargsyan-w/ft_transcendence/actions/runs/47160404682), [legacy](https://github.com/tigran-sargsyan-w/ft_transcendence/actions/runs/47160404796) | infra and gate failed; 25/26 suites; 2103/2104 tests; other eight profiles passed |
| Recovery | `36d49d1` | [Unified](https://github.com/tigran-sargsyan-w/ft_transcendence/actions/runs/47161486612) | 2103/2103 tests; same Git tree as positive revision |
| Legacy parity reinforcement | `cf09043` | [Unified](https://github.com/tigran-sargsyan-w/ft_transcendence/actions/runs/47165279224), [legacy](https://github.com/tigran-sargsyan-w/ft_transcendence/actions/runs/47165279151) | 19/19 jobs; 2107/2107 tests |
| Standalone Unified CI | `cd37331` | [Unified](https://github.com/tigran-sargsyan-w/ft_transcendence/actions/runs/47167439831) | 11/11 jobs; 9/9 profiles; 26/26 suites; 2107/2107 tests |

The negative run produced nine valid profile reports and a combined report,
with one failed test, no skips and gate exit code 1. The old CI remained green.
The temporary failing test was removed in the recovery commit. The final
standalone run produced all ten expected artifacts and zero failures/skips.
Artifact existence and aggregate contents were confirmed through GitHub job
results and logs; the downloaded ZIP contents were not independently inspected.

Local matrix acceptance before parity additions passed 2103/2103 counted tests
with identical source hashes in 310.5 seconds of sequential profile execution.
The first hosted Unified workflow took 190 seconds end to end; the concurrent
legacy workflow took 137 seconds. The negative hosted run took 181 seconds
and the final standalone run took 207 seconds. These are observed elapsed
workflow durations (run start to final update), not billed runner minutes.
Different environments and check sets prevent a controlled speed benchmark. Retirement removes eight redundant
jobs from the temporary 19-job dual configuration; billed Actions minutes
and long-term costs have not been independently measured.

## Boundaries

A green gate is evidence for the registered automated regression, not full
product coverage, absence of vulnerabilities or deployed-image equivalence.
Browser/user-journey acceptance, guarded live runtime verification, broader
coverage targets and dedicated security scanning remain separate. Only the
Collector's existing coverage thresholds are enforced by this workflow.
Compose validation does not start the stack. Graph Engine tests exercise the
built image's application code, not the live service's HTTP health endpoint.
