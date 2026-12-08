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
| `make refresh` | Apply supported working-tree code and configuration to the initialized stack | Yes: build and recreate runtime; downtime |
| `make health` | Read-only health report, with failing dependency | No |
| `make check-all` | Read-only application readiness | No |
| `make plan` | Read-only inventory and pending setup | No |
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
required container images are prepared by `make initialize`. If Docker group
access requires a new login, sign out and back in before resuming. Do not use
sudo to run Make or bootstrap. On a new installation, the missing local
`config/.env` is created from `config/.env.example`; an existing file is kept.
For configuration and upgrade instructions, see the
[configuration guide](docs/development/env-configuration.md).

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

For the one-time configuration layout upgrade, preserve the old public settings
**before** pulling changes; follow the [migration guide](docs/development/env-configuration.md).
A template update never changes an existing local `.env` automatically.

**`make up` intentionally does not:** rebuild existing backend/frontend/Graph Engine images, recreate containers, apply new Prisma migrations or rotate credentials. If the incoming code changes the database schema, coordinate with Backend/DevOps. A green health result can still describe a previously built image.

### Full development refresh

After pulling changes or editing supported local sources, use:

```sh
make refresh
make health
```

Refresh is explicit maintenance of an already initialized, trusted local Docker
runtime. Stop editing the checkout while it runs, and coordinate with the team
before refreshing a shared VM. It does not execute Git commands. Expect downtime
during sequential container recreation. Keep verified backups of important data.

The workflow uses the existing startup and migration locks, V3 progress, Compose
build cache and service guards. It builds backend, collector, graph engine and
frontend before replacing any runtime container. It checks the current
migration state and runs a restricted read-only Prisma schema comparison using
the new backend image. Prisma diff covers Prisma-supported schema features, not
every database object. Pending migrations or an unsuccessful comparison block
refresh before recreation; use the approved migration workflow below.

Refresh recreates the backend and Grafana Vault Agents, backend, Docker proxy,
collector, graph engine, frontend, Nginx/WAF, Prometheus and Grafana with the
reviewed Compose configuration. Enabled optional UIs are refreshed; disabled
UIs remain disabled. An obsolete stopped Prisma UI pair may be removed by its
verified container IDs, without removing volumes. PostgreSQL and Vault server
are retained without building, restarting or recreating them. PostgreSQL health,
database identity and exact container lifecycle are verified; the current local
PostgreSQL tag or availability of its old image index is not a deployment condition.
Existing persistent volumes and required networks are verified before and after;
there is no volume removal, prune, Vault reinitialization or credential rotation.

**Limits and separate maintenance:**

- Supported application source/Dockerfile changes and the existing mounted
  Nginx/WAF, monitoring and Agent configuration are refreshed. Existing guards
  still apply. Arbitrary topology, privilege, network, mount and service-image
  changes are not an automatic refresh contract.
- The reviewed main and Vault Compose manifests, Vault server configuration and
  PostgreSQL Dockerfile have explicit security/stateful contract checks. Changes
  require review of the affected contract and appropriate maintenance first;
  do not change a digest merely to bypass a rejection.
- Vault policy/configuration changes require the reviewed Vault configuration
  workflow (`./scripts/bootstrap.sh --check-vault-config` and approved
  `--prepare-vault-config`). Vault server changes, PostgreSQL image changes and
  database engine upgrades require separate reviewed maintenance, as do changed
  external service image tags.
- A stopped/sealed Vault requires `make recover`; a stopped PostgreSQL requires
  `make start` or `make recover` first. Missing or foreign containers require
  manual review. There is no automatic initialization or rollback.
- Builds use local Compose tags and cache. Build base resolution and dependency
  downloads may access the network; refresh does not request external runtime
  image upgrades. Keep credentials excluded in each context's `.dockerignore`.
  Refresh checks that these files exist and rejects Dockerfile-specific ignore
  overrides, but does not validate exclusion rules or their order.

A failed build does not replace existing runtime containers, although local
image tags/cache may have changed. A later failure may leave some services
already refreshed. Inspect `make health` and the failing service's existing
`--check-*` command, correct the source or runtime problem, and retry only after
the managed identities are trusted. Never use `make clean`, `make initialize`,
volume removal or a global prune as a refresh recovery shortcut.

For live acceptance, verify new application container/image identities, unchanged
PostgreSQL and Vault server identities, and retained network and volume identities,
then run `make health`. In addition to code changes,
exercise a harmless Nginx/WAF configuration marker and a reversible Prometheus
setting or existing Grafana panel title change; verify the loaded configuration
or visible dashboard, not only a green health report. Restore only your test
edits and refresh again. Test both enabled and disabled optional UI states
on a suitable development VM.


A **reviewed, operator-approved** Prisma migration is performed separately, after a verified database backup:

```bash
python3 scripts/dev/bootstrap_migrations.py plan  # Read-only: detect pending migrations
./scripts/bootstrap.sh --prepare-migrations     # Changes DB schema/grants; asks y/N
./scripts/bootstrap.sh --check-migrations        # Read-only verification
```

For the issue #198 upgrade from a pre-2FA deployment, use the reviewed order in the [2FA upgrade procedure](docs/architecture/two-factor-authentication.md#existing-deployment-upgrade); the generic prepare command can reject the legacy Agent until its configuration is updated.

The migration workflow uses the Vault-backed migrator and reconciles restricted database grants. It refuses unexpected checksums/history. **Do not auto-retry a failed migration.** Use `make refresh` for supported project-built image changes. External runtime image upgrades and stateful engine changes require separately reviewed maintenance; `--prepare-backend` is not an automatic in-place upgrade mechanism.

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

**Rule of thumb:** `make initialize` is for a trusted first install; `make up` is daily startup; `make recover` is for a sealed existing Vault; `make refresh` applies supported working-tree changes; migrations and external/stateful image upgrades are separate, approved maintenance tasks.
