# Unified Test Runner (issue #202)

Native Linux is the supported development/evaluation platform. The runner is a
shared local and CI regression entry point, not a deployment mechanism.
GitHub Actions uses the same component profiles through Unified CI (issue #204).
See [CI pipeline](../architecture/ci-pipeline.md) for the matrix, normalized
reports, mandatory quality gate and hosted acceptance results.

## Commands

Run from the root of the checkout as an ordinary user:

| Command | Scope |
| --- | --- |
| `make test`, `make test-all` | All supported source/integration suites (default regression) |
| `make test-quick` | Unit suites, lint/typecheck, Graph Engine, runner tests, public config and static/Compose checks; no E2E, ACL, WAF or Prometheus runtime tests |
| `make test-frontend` | Frontend lint, Node tests, production build |
| `make test-backend` | Backend lint, unit tests (empty discovery fails), production build |
| `make test-e2e` | Prisma migrations and backend E2E against disposable PostgreSQL |
| `make test-collector` | Typecheck, Vitest coverage thresholds, build |
| `make test-graph-engine` | Production image build and pytest |
| `make test-infra` | Toolchain preflight, runner, public config, shell/Compose/static checks, bootstrap, legacy, benchmarks and Vault offline tests |
| `make test-acl` | PostgreSQL permissions and fresh role provisioning integration |
| `make test-monitoring` | Isolated WAF, Prometheus configuration and rules |
| `make test-demo` | Offline Demo Lab and watcher tests |
| `make test-plan` | Print all source suites and explicit exclusions, no execution |
| `make test-help` | CLI help |
| `make test-live` | Existing guarded `--health-report` and `--check-all` on the deployed runtime |
| `make test-full` | All source tests, then live checks if source tests pass |

`python3 -m scripts.testing.runner frontend --plan` lists a component plan.
`make test` does not mean `make up`. `make` with no arguments still starts the
existing guarded application workflow. `make demo-test` retains its existing
meaning; `make test-demo` is the isolated runner equivalent.

## Local and CI relationship

`make test` executes all source suites sequentially. Unified CI derives a
component matrix from `scripts/testing/suites.py` using `scripts.testing.ci_plan`
and executes each profile on its own hosted runner. Inspect the CI plan without
starting Docker:

```sh
python3 -m scripts.testing.ci_plan | python3 -m json.tool
```

The ordinary CI workflow excludes live runtime profiles. Its successful aggregate
quality gate requires all registered source suites and consistent reports for the
same checkout. Local dirty-tree testing and hosted PR merge-revision testing
are intentionally distinct. See the CI pipeline guide for report diagnostics and
how to extend the registry.

## Prerequisites and first run

- Native Linux (Ubuntu VM supported), non-root operator; Python 3.11+, Git, Make.
- Local Docker daemon at `/var/run/docker.sock`, system-visible Docker Compose
  and Buildx plugins; permission to use Docker. Remote contexts and WSL are not
  supported by this runner. The daemon must not be shared with untrusted users.
- Space for temporary source, build cache and Docker images. Network access to
  public base-image/package registries for missing images/dependencies. No host
  Node, OpenSSL, certutil, npm or Python virtualenv is required for offline tests.

The first run can build toolchain and component images. Later runs reuse Docker
build cache (including unchanged npm lockfile layers). Tags are run-specific;
public base images and ordinary Docker build cache remain available. No system
package installation, application image retagging or Docker pruning is performed.
Base images use version-family tags as in the repository; this is not a fully
hermetic/digest-pinned supply chain. Registry or build failures are reported.

## What is tested

The runner snapshots current working-tree regular files listed by Git (tracked
and non-ignored untracked), including modified/staged/new code and working-tree
deletions. It does not check out HEAD or pull from GitHub. Do not edit the tree
concurrently with snapshot creation. The report records HEAD and a content hash
of the copied inputs; neither implies deployment provenance. Generated artifacts,
ignored local state, and TLS directories are not copied. Suspicious credential
filenames and symlinks are refused rather than followed. The checkout must be
trusted; arbitrary secret contents in otherwise ordinary source filenames cannot
be detected. Do not place credentials in the source tree. The tracked public
`config/.env.example` is validated and copied separately for offline schema
validation; the execution snapshot receives synthetic `config/.env.example`
and `config/.env`. The developer's local `config/.env` is not read or copied.
An accidentally tracked private dotenv is rejected. Offline regression therefore
requires no local configuration and does not validate the live operator's file;
use `python3 -m scripts.dev.configuration` and the live checks for that purpose.

Offline infrastructure tests use a tools-only Python 3.12/Node 22 image with
NSS, OpenSSL, Make, Bash, Git and Docker CLI/Compose. It has a non-root identity,
read-only source/root filesystem, temporary HOME and `/tmp`, no Docker socket
and no network. The container-private `/tmp` explicitly permits execution
for disposable mock tools (`exec,nosuid,nodev`); preflight runs a temporary
script to verify this. Compose config uses the CLI without daemon access. Test discovery
is scoped to registered directories; unknown test-like files in the inventory
fail preflight instead of being silently omitted. Windows/WSL-specific integration
file `tests/dev/test_windows_ca_trust.py` is explicitly excluded; mocked legacy
coordinator tests still run. Other unsupported skips, cancellations and empty
framework summaries cause failure. New test conventions require updating the
registry/inventory. A quick profile intentionally selects only a subset.

Node component images install exact lockfile dependencies and copy the current
component snapshot. Unit/lint/build commands run in disposable containers without
network; no real environment or database URL is inherited. Frontend lint passes
explicit ignore patterns for dependencies and generated output (node_modules,
dist, build, coverage), matching the root Git ignore rules absent from the
component image. The existing Oxlint rules and first-party scan remain enabled.
Graph Engine builds
its own Dockerfile and runs its tests/fixtures against the built application
with a read-only mount. No persistent app containers are used. Build-time package
fetches are allowed, but do not mount host credential stores or Docker socket.

Backend E2E starts a fresh PostgreSQL 18 on a per-run internal Docker network,
without published ports; applies current Prisma migrations and runs Vitest
serially using test-only credentials. ACL and role-provisioning scripts start
separate networkless test PostgreSQL containers. Fresh provisioning builds a
separate test tag, never `transcendence-postgres:latest`. WAF uses the existing
isolated synthetic datasource regression. Prometheus runs `promtool` with
read-only configuration and no network. The three legacy Docker integration
adapters share the runner's ownership label. Host-launched integration scripts
run from the synthetic snapshot with an allowlisted environment. Docker is a
privileged local capability; the runner assumes a trusted repository, not a
sandbox against malicious source code or a hostile Docker daemon.

`make test-live` intentionally uses the existing real operator environment and
read-only guarded runtime checks, which may inspect real credential readiness.
This is the explicit exception to source-test isolation; no test data is seeded.
It neither deploys changes nor proves the running image matches the current
source. `make test-full` reports source and live results separately. Update the
runtime deliberately and check image provenance before claiming new code has
passed live acceptance. Browser workflows and unautomated user journeys still
require manual or future automated acceptance.

## Reports and failures

Interactive terminals use the shared bootstrap BuildKit-style renderer: one
persistent result row per completed suite, an updating active timer, a bounded
pending preview and a progress bar with passed/failed suite counts. Independent
suites continue after failure. Non-TTY, CI, `NO_COLOR`, and dumb terminals use
append-only output without ANSI cursor controls. Set `FT_TEST_PROGRESS=plain`
to explicitly disable the live view (for example `FT_TEST_PROGRESS=plain make test`).
The renderer reads only structured suite names/results, not raw child logs.
Each run writes a private `.test-results/run-YYYY-MM-DD_HH-MM-SS_UTC-<profile>-<unique>/report.json`
plus one log per started suite and prints the final suite/count summary.
The UTC timestamp records the beginning of the run and sorts chronologically
by directory name across time zones and daylight-saving transitions. Runs
started within the same second have distinct random suffixes (their exact
order is recorded by `started_at` in the report). `started_at` and `finished_at`
are ISO 8601 UTC timestamps; `finished_at` remains null while running or if the
process is terminated before it can finalize. Existing reports retain their
original paths; no automatic migration or deletion is performed.
Test counts are parsed from the frameworks' summaries. The unittest adapter
uses a structured result per started test method: multiple failing subtests count
as one failed method, and a failure dominates a skipped subtest. Expected failures
and unexpected successes remain failures under the strict runner policy. Native
unittest output retains every failure and traceback. Fixture errors or skips
outside a started method make numeric counts unavailable and fail the suite.
Non-counted checks (builds, syntax, Compose, ACL, WAF, promtool) have suite
results, not invented assertion counts. The report retains `counted_tests` and
adds `suites_with_counts`; when no counts are available the terminal omits 0/0.
Any failed command, missing summary, unexpected skip or cleanup
failure is nonzero. A failed preflight/interruption marks remaining suites
`NOT RUN`. A failed dependency image preparation is not reported as a passed
suite. Subsequent independent suites still run when possible. Inspect suite logs
locally (particularly live logs) before sharing them; the runner does not print
raw Docker output or guarantee redaction of arbitrary program output. The report
contains no inherited environment dump.

Temporary files and test containers/networks/tags are removed on normal exit,
handled failures, Ctrl+C and SIGTERM. Cleanup selects exact `ft.testing.run`
labels and verifies ownership; it never prunes, stops the application, deletes
project volumes, or changes Vault/host trust. A forced SIGKILL, daemon outage,
container race or host crash can prevent cleanup; errors are reported when the
runner can observe them. Inspect remaining resources with the run ID from the
report before any manual removal:

```sh
docker ps -a --filter "label=ft.testing.run=<run-id>"
docker network ls --filter "label=ft.testing.run=<run-id>"
docker image ls --filter "label=ft.testing.run=<run-id>"
```

Never delete an unverified resource. Anonymous test storage belongs to its
identified disposable container. Named application volumes are never passed to
these tests. Reports are kept locally (gitignored); remove old reports manually
when no longer needed.

## Acceptance before merge

1. Run the runner's own unit tests and Makefile dry-run checks.
2. Build the tool image and verify non-root/no socket/temporary HOME operation.
3. Run each component adapter, then `make test` in a trusted Linux VM.
4. Check report counts, expected platform exclusion, and unchanged application
   container identities/volumes before and after the full run.
5. Deliberately fail a synthetic test and interrupt a disposable integration run;
   verify nonzero exit, truthful reporting, and exact-resource cleanup.
6. Run with a dirty source change and a new untracked test to demonstrate that
   current code, not HEAD, is tested. Verify no real secrets or generated local
   state enter the snapshot. Test a stopped/sealed runtime separately.
7. Verify `make test-live` on an intentionally deployed revision and perform
   required browser functional acceptance. CI, review and merge remain separate.

## Verified acceptance results

Local acceptance performed on the native Linux Ubuntu VM on 2026-12-03.
The validated implementation revision was `f047a1f`.

| Validation | Result |
| --- | --- |
| Runner regression | 43/43 tests passed |
| Infrastructure regression | 8/8 suites, 1384/1384 tests |
| Frontend regression | 3/3 suites, 37/37 tests |
| Backend regression | 3/3 suites, 260/260 tests |
| Backend E2E | 281/281 tests |
| Collector | 64/64 tests, typecheck, coverage and build passed |
| Graph Engine | 24/24 tests |
| PostgreSQL ACL and provisioning | 2/2 suites passed |
| Monitoring and WAF | 3/3 suites passed |
| Demo Lab | 22/22 tests |
| Quick profile | 11/11 suites, 428/428 tests |
| Full source regression | 26/26 suites, 2072/2072 tests |
| Live runtime | 2/2 suites passed |
| Combined regression | 28/28 suites, 2072/2072 tests |
| Combined execution duration | 5 minutes 44.6 seconds |
| Cleanup after success | No remaining run-labelled resources |
| Deliberate test failure | Nonzero exit, accurate counts, continued execution |
| Untracked test discovery | Verified in an actual Docker regression |
| Multiple failing subtests | Counted as one failed test method |
| Cleanup after failure | No remaining run-labelled resources |
| E2E interruption | SIGINT, exit code 130, interrupted report |
| Cleanup after interruption | No remaining run-labelled resources |
| Application container preservation | Lifecycle state unchanged during audited runs |

The combined regression reported zero failed and zero skipped counted tests.
The Windows/WSL-only integration test remains explicitly excluded from the
native Linux profile.

The negative acceptance run deliberately introduced two failing subtests in
one untracked test method. The runner correctly reported 1384 passed and one
failed test out of 1385, retained both failure diagnostics, continued the
independent suites and cleaned up its resources. The temporary test was removed.

The interruption acceptance run sent SIGINT while disposable PostgreSQL and
backend integration containers were running. The runner finalized an interrupted
report, returned exit code 130 and removed its run-labelled containers, networks,
volumes and images. Existing application container identities, start timestamps,
restart counters and states remained unchanged.

### Remaining verification boundaries

- The local results above predate issue #204. Subsequent hosted clean-environment
  acceptance verified the source regression without running application or Vault
  containers; see [CI acceptance evidence](../architecture/ci-pipeline.md#verified-migration-acceptance-2026-12-03).
  This does not certify local stopped/sealed runtime recovery.
- GitHub Actions CI and peer review remain merge requirements.
- Live checks validate the deployed runtime, not source/image revision
  equivalence.
- Container lifecycle preservation does not prove that every internal service
  state or persistent data value remained unchanged.
- Forced termination, daemon failure and host crashes are outside the verified
  graceful interruption scenario.
- Browser-based functional acceptance remains separate.
