# Developer commands & onboarding

> **ft_transcendence — team command reference**  
> Run repository commands from the **repository root**, unless noted otherwise. The guarded Vault-backed workflow in Issue #115 targets **Ubuntu 26.04 (amd64)** development hosts.

**First time with the new Vault workflow?** Read the short [team quick start](docs/dev-team-quickstart.md). For the full first-time setup and security contract, see [developer onboarding](docs/dev-getting-started.md).

## Isolated regression and CI

Use `make test-plan` to inspect registered suites, `make test` for the complete
source regression, or a component target such as `make test-infra` or
`make test-e2e` to reproduce a failing CI profile. These commands create
isolated test resources; they do not initialize or deploy the development stack.
`make test-live` separately checks the existing deployed runtime.
See the [Unified Test Runner](docs/development/unified-test-runner.md) and
[CI pipeline](docs/architecture/ci-pipeline.md) for all profiles, reports and
required merge checks.

## Quick command reference

| Command | What it does | Changes the environment? |
| --- | --- | --- |
| `./scripts/install-deps.sh --check` | Verify development prerequisites | No |
| `./scripts/install-deps.sh` | Install prerequisites (interactive) | Yes: host packages/configuration |
| `make initialize` | **First-time only** install prerequisites/images and initialize the complete trusted stack | **Yes**: OS/Docker preparation, host, Vault, database, app and monitoring; OS authentication may be required, no CA confirmation |
| `make up` / `make start` | Start/check **existing** trusted containers | Starts stopped containers only |
| `make recover` | Resume existing sealed Vault using **manual** unseal prompts | Unseals Vault; resumes existing containers |
| `make health` | Read-only health report, with failing dependency | No |
| `make check-all` | Read-only application readiness | No |
| `make plan` | Read-only inventory and pending setup | No |
| `make update-plan` | Read-only development update planning against an explicitly reviewed baseline | No |
| `make check` | Check **host-side** hostname/Nginx TLS/CA only | No |
| `make setup` | Configure host-side hostname/Nginx TLS/CA only | Yes: host; **not** a Vault initializer |
| `make trust-uninstall` | Remove only project-managed application and Vault CA NSS entries on native Ubuntu (explicit confirmations) | Yes: user trust only; preserves CA/key files and system trust |
| `make acceptance` | Three guarded, non-destructive startup/idempotency runs | May start existing stopped containers; use only on an already healthy VM |
| `make prisma-ui-enable` | Enable local Prisma Studio over HTTPS | Creates or starts only the optional UI containers if needed |
| `make prisma-ui-disable` | Disable local Prisma Studio | Stops only the UI containers; retains them |
| `make prisma-ui-status` | Read-only Prisma Studio state and enabled HTTPS check | No |
| `make demo-seed` | Create the synthetic user-interaction dataset once over local HTTPS | Yes: demo accounts, avatars, friendships, messages and private local journal |
| `make demo-seed-status` | Inspect actual demo account data; optionally reveal verified demo credentials in the local terminal | Temporary authenticated sessions only; no dataset changes |
| `./scripts/bootstrap.sh --help` | Show guarded per-stage checks and maintenance | No |

**Important:** Unlike the old documentation, **`make up` is now the recommended daily command**. It does **not** run unrestricted `docker compose up -d --build`. The former `./scripts/dev-start.sh` and raw Compose procedures are not the Issue #115 daily entry point.

## A. Clone / update

```bash
# Fresh checkout (then follow first-time setup below)
git clone https://github.com/tigran-sargsyan-w/ft_transcendence.git
cd ft_transcendence

# Existing checkout: update the intended team branch
git status -sb
git fetch origin
# Integrate/rebase only according to the team's Git workflow.
```

While Issue #115 is under review, its unified bootstrap lives on `feat/vault-unified-startup`; after the PR merges, follow the reviewed `main` branch. A Git update by itself never upgrades running Docker images or applies migrations. **Do not move an initialized project's directory casually:** Docker Compose provenance checks include absolute configuration paths.

## B. First-time setup — NEW Ubuntu VM only

```bash
make initialize                   # Single interactive first-install entry point
make health                       # Verify the initialized stack
make check-all
```

Git and GNU Make must already be available to clone the repository and
invoke this entry point. Missing remaining OS/Docker prerequisites and
required container images are prepared by `make initialize`, with operator
confirmation. If Docker group access requires a new login, sign out and
back in before resuming. Do not use sudo to run Make or bootstrap.

The complete initial flow creates/validates Vault Raft with Shamir 2-of-3, TLS, AppRoles, PostgreSQL, restricted roles and Prisma migrations, and the application. It stores initial recovery material under `~/.local/state/transcendence/dev/private/` and requires secure **off-VM** custody of the necessary shares. Issue #198 verified this flow on a separate clean Ubuntu 26.04 VM, including 2FA and reboot recovery. The 2FA encryption key is generated automatically; a missing configured GitHub Client Secret is requested via hidden input. See [2FA deployment and acceptance](docs/architecture/two-factor-authentication.md). Stop on unexpected errors and contact the infrastructure owner.

**Existing legacy Docker installation?** Do not run `make initialize` or raw Compose to “migrate” it. Use an operator-reviewed cutover, or a separate clean VM; `git pull` does not change existing Docker identities, volumes or images.

## C. Daily startup and reboot recovery

```bash
make up                  # VM has already been initialized AND Vault is unsealed
make health              # Full read-only health and dependency report
make check-all           # Full read-only readiness
```

If Vault is sealed after a VM reboot:

```bash
make recover             # Interactive: two DIFFERENT shares at hidden Vault prompts
make health
```

**Never** paste keys into shell command arguments, environment variables, tickets or chat; do not attempt `vault operator init` on an initialized volume. Recovery never silently recreates missing Docker resources or runs migrations.

Print the configured application URL and verify the backend with strict TLS:

```bash
APP_ORIGIN=$(python3 -m scripts.dev.configuration origin)
printf '%s\n' "$APP_ORIGIN"
curl -q --cacert "$(mkcert -CAROOT)/rootCA.pem" "$APP_ORIGIN/api/v1/health"
```

The gateway is bound to the VM loopback interface. A successful health probe is not proof that the login/WebSocket flow works.

## D. After pulling changes / migrations

**`make up` intentionally does not:** rebuild existing backend/frontend/Graph Engine images, recreate containers, apply new Prisma migrations or rotate credentials. If the incoming code changes the database schema, coordinate with Backend/DevOps. A green health result can still describe a previously built image.

### Development update planning

`make update-plan` inspects existing application images, source fingerprints,
configuration evidence, resource identities, database migration history and
readiness. It blocks globally when any required evidence is missing or unsafe.
It neither pulls nor builds images, creates containers, migrates the database,
nor automatically records a baseline. `make update` is not available yet.

The planner uses the existing startup lock and migration script inode. Both
must be regular files owned by the current user, with exactly one hardlink.
The startup lock must remain private (normally mode `0600`); the migration
script must not be group- or world-writable (normally `0755`). A checkout
created with umask `002` can have a migration script with mode `0775`.
Inspect the reported lock before correcting permissions. For your own trusted
checkout, with no lifecycle operation running:

```bash
stat -c '%a %U %h %n' infra/vault/scripts/run-migrations.sh
chmod go-w infra/vault/scripts/run-migrations.sh
```

This preserves the executable bit and does not change script contents. No
system-wide umask change is necessary. The planner never changes lock
permissions itself; do not use sudo or replace a lock file to bypass a blocker.

For an already initialized, healthy runtime with no update baseline, the
infrastructure operator can inspect the initial enrollment candidate:

```bash
python3 -B -m scripts.dev.bootstrap_update_plan review-baseline
```

This produces a hypothetical plan and a review digest, not permission to deploy.
Independently review the deployed configuration and Prisma schema, including
protected bind-mounted configuration and the running services. Current files,
a green health check and migration history do not prove which bind contents
were historically loaded or that the schema is compatible. Do not enroll an
unverified runtime. After that independent review, explicitly record the exact
review digest in an interactive terminal:

```bash
python3 -B -m scripts.dev.bootstrap_update_plan record-baseline --expect <review-digest>
```

The command requires the `REVIEWED-UPDATE-BASELINE` confirmation, rechecks all
evidence and writes only the initial private baseline in the existing development
state directory. It does not overwrite an existing baseline. A changed digest,
changed runtime lifecycle or unverified configuration requires manual review;
never delete or edit the baseline merely to bypass a blocker. Re-run
`make update-plan` after enrollment. Baseline renewal and actual deployment
remain separate, not-yet-implemented operations.

A **reviewed, operator-approved** Prisma migration is performed separately, after a verified database backup:

```bash
python3 scripts/dev/bootstrap_migrations.py plan  # Read-only: detect pending migrations
./scripts/bootstrap.sh --prepare-migrations     # Changes DB schema/grants; asks y/N
./scripts/bootstrap.sh --check-migrations        # Read-only verification
```

For the issue #198 upgrade from a pre-2FA deployment, use the reviewed order in the [2FA upgrade procedure](docs/architecture/two-factor-authentication.md#existing-deployment-upgrade); the generic prepare command can reject the legacy Agent until its configuration is updated.

The migration workflow uses the Vault-backed migrator and reconciles restricted database grants. It refuses unexpected checksums/history. **Do not auto-retry a failed migration.** Image upgrades for already running containers also require a separately reviewed maintenance procedure; `--prepare-backend` is not an automatic in-place upgrade mechanism.

## E. Inspect and troubleshoot safely

```bash
make plan
make health
./scripts/bootstrap.sh --check-vault
./scripts/bootstrap.sh --check-migrations
./scripts/bootstrap.sh --check-backend
./scripts/bootstrap.sh --check-nginx

docker ps -a --filter 'label=com.docker.compose.project=transcendence-app-dev'
docker ps -a --filter 'label=com.docker.compose.project=transcendence-vault-dev'
docker inspect --format '{{.State.Health.Status}}' transcendence-app-dev-backend-1
```

If `make health` reports a failing stage, run its corresponding `--check-*` command first. Inspect logs locally and redact sensitive data; never print or share Vault tokens, Shamir shares, AppRole SecretIDs, rendered PostgreSQL DSNs or private key files.

## Monitoring — Issue #142

```bash
make health
./scripts/bootstrap.sh --check-prometheus
./scripts/bootstrap.sh --check-grafana-secrets
./scripts/bootstrap.sh --check-grafana-agent
./scripts/bootstrap.sh --check-grafana
./scripts/bootstrap.sh --check-grafana-https
```

Open Grafana at the configured application origin followed by `/grafana/`
using authorized credentials on the configured trusted host.

For initial provisioning, recovery limitations, dashboards
and controlled failure demonstrations, see the
[monitoring guide](docs/dev-monitoring.md).
See [Prometheus readiness policy](docs/dev-prometheus-readiness.md) for retry limits and safe reason codes.

## F. Development & tests

Commands inside a package use that package's directory:

```bash
# Frontend (React/Vite)
(cd frontend && npm ci && npm run lint && npm run build)

# Backend (NestJS/Prisma)
(cd backend && npm ci && npm run lint && npm run test && npm run build)

# Collector
(cd services/collector && npm ci && npm run typecheck && npm run test:cov && npm run build)

# Graph Engine
(cd services/graph-engine && python3 -m pytest -q)

# Startup offline regressions
python3 -m unittest discover -s scripts/dev -p 'test_*.py' -q
python3 -m unittest discover -s tests/benchmarks -p 'test_*.py' -q

# Additional Vault infrastructure offline regressions
python3 -m unittest discover -s infra/vault/scripts -p 'test_*.py' -q
```

Docker builds have their own dependencies. Local Node/Python tests may require package installation or an isolated Python environment. Backend E2E tests have additional runtime prerequisites; consult their test setup before running them.

## G. Git collaboration

```bash
git status -sb
git fetch origin
git diff --check
git log --oneline -5
```

Work on feature branches and follow the team's PR/review/merge rules. Coordinate schema changes and container maintenance; do not force-push shared branches.

## H. Commands not to use for routine recovery

| Command | Reason |
| --- | --- |
| `make initialize` on an existing instance | First-install only, not reboot recovery |
| `make clean`, `docker compose down` | Can remove trusted containers/networks and break safe resume |
| `docker compose down -v`, `docker volume rm` | May delete persistent Vault/PostgreSQL data |
| Raw `docker compose up` or `--force-recreate` | Bypasses guarded container identity/startup contract |
| `vault operator init` | Only for a genuinely new, empty Raft volume |
| Ad-hoc `prisma migrate resolve` / credential rotation | Security-sensitive repair requiring explicit review |

## I. Detailed operator documentation

- [Team quick start](docs/dev-team-quickstart.md) — short instructions for teammates.
- [Developer onboarding](docs/dev-getting-started.md) — first-time initialization and daily operation.
- [Reboot recovery](docs/dev-reboot-recovery.md) — manual Shamir unseal and safe resume.
- [Health diagnostics](docs/dev-health-report.md) — read-only checks and failure localization.
- [Final acceptance #115](docs/dev-final-acceptance.md) — validation evidence and limitations.
- [Prisma Studio](docs/dev-prisma-ui-on-demand.md) — optional database UI, lifecycle and reviewed container recreation.
- [Vault server runbook](infra/vault/server/vault-server-README.md) — detailed operations, including historical commands; prefer this guide's guarded entry points for Issue #115.
- [AppRole maintenance](infra/vault/scripts/APPROLE-ROTATION.md) — credential lifecycle for operators.

**Rule of thumb:** `make initialize` is for a trusted first install; `make up` is daily startup; `make recover` is for a sealed existing Vault; migrations and image upgrades are separate, approved maintenance tasks.
