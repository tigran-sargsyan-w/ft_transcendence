# Developer commands & onboarding

> **ft_transcendence — command reference for development and evaluation**  
> Run commands from the **repository root** as an ordinary user unless noted otherwise. The supported guarded Vault-backed workflow targets **Ubuntu 26.04 (amd64)** VMs with local Docker access. Do not use `sudo make` or raw Compose to bypass the guards.

See the [README](README.md#instructions), [team quick start](docs/dev-team-quickstart.md) and [developer onboarding](docs/dev-getting-started.md) for prerequisites and full operating instructions.

## Quick command reference

| Command | Purpose |
|---|---|
| `make help` | List common commands before installing dependencies |
| `make initialize` | First-time provisioning on a genuinely new VM |
| `make` / `make up` / `make start` | Guarded startup of an existing installation; starts existing stopped containers, no rebuild/migration |
| `make recover` | Interactive Vault unseal and guarded resume after reboot |
| `make refresh` | Apply supported checked-out code/configuration; rebuilds/recreates services with downtime |
| `make health` | Full read-only health report and failing dependency |
| `make check-all` | Full read-only readiness check |
| `make plan` | Read-only inventory and pending setup |
| `make acceptance` | Three guarded startup/idempotency checks on a healthy VM |
| `make test` | Full isolated source regression; no deployment |
| `make test-live` | Read-only health/readiness checks of existing runtime |

## A. Clone / update

```bash
git clone https://github.com/tigran-sargsyan-w/ft_transcendence.git
cd ft_transcendence
```

For an existing checkout, use `git status -sb` and `git fetch origin`; update the intended branch according to the team's PR workflow. The reviewed guarded startup is on `main`. Git updates alone do not upgrade running services. Do not move an initialized project's directory casually: resource provenance checks include absolute paths.

## B. First-time setup — NEW Ubuntu VM only

| Command | Purpose |
|---|---|
| `./scripts/install-deps.sh --check` | Verify host prerequisites without installing |
| `./scripts/install-deps.sh` | Install missing host prerequisites interactively |
| `make initialize` | Provision host prerequisites, TLS, Vault, PostgreSQL, roles, migrations, application and monitoring |

```bash
make initialize
make health
make check-all
python3 -m scripts.dev.configuration origin
```

Git, GNU Make and Python 3 are needed to invoke the workflow. Initialization prepares missing OS/Docker dependencies and images; log out and back in if Docker group membership changes. A missing `config/.env` is created from `config/.env.example`; existing settings are retained. Enter the matching GitHub Client Secret only at the hidden prompt if requested; Vault generates the 2FA encryption key automatically.

Keep the generated Shamir 2-of-3 recovery shares securely off-VM. Never print or share recovery material, root tokens or protected local state. Do not initialize an existing deployment to repair or migrate it. See [configuration](docs/development/env-configuration.md), [GitHub OAuth](docs/architecture/github-oauth.md) and [2FA deployment](docs/architecture/two-factor-authentication.md).

## C. Daily startup and reboot recovery

```bash
make up
make health
make check-all
```

If Vault is sealed after reboot:

```bash
make recover  # Enter two distinct Shamir shares at the hidden prompts.
make health
```

Recovery is operator-assisted, not unattended auto-unseal; it never silently recreates missing containers or runs migrations. See [reboot recovery](docs/dev-reboot-recovery.md).

Print the configured application origin and probe backend health with strict TLS:

```bash
APP_ORIGIN=$(python3 -m scripts.dev.configuration origin)
printf '%s\n' "$APP_ORIGIN"
curl -q --cacert "$(mkcert -CAROOT)/rootCA.pem" "$APP_ORIGIN/api/v1/health"
```

Open the printed HTTPS origin in Chrome on the VM (default `https://localhost:8443`). Listeners are loopback-only. A healthy probe is not proof of login or WebSocket functionality.

## D. After pulling changes / migrations

### Full development refresh

```bash
make refresh
make health
```

Use only on an initialized, healthy runtime. Coordinate with teammates, keep verified backups and stop editing during refresh. It builds application images before recreation, checks migration state, resource identities and supported configuration, and retains Vault/PostgreSQL server containers and persistent data. It does not apply migrations, rotate secrets, upgrade external images or roll back automatically. Pending migrations, schema mismatches, unsupported configuration changes or unsafe identities block refresh. A later failure may leave some services refreshed; diagnose the failing stage instead of cleaning or initializing.

For configuration layout upgrades, preserve the original public settings before pulling; see the [migration guide](docs/development/env-configuration.md). See [developer onboarding](docs/dev-getting-started.md) and [final acceptance](docs/dev-final-acceptance.md) for full operating limits.

**Database migrations — separately reviewed maintenance only**, after a verified backup and operator approval:

```bash
python3 scripts/dev/bootstrap_migrations.py plan
./scripts/bootstrap.sh --prepare-migrations
./scripts/bootstrap.sh --check-migrations
```

Plan/check are read-only; prepare changes the schema/grants and asks for confirmation. Never auto-retry a failed migration. For pre-2FA upgrades, follow the [reviewed upgrade order](docs/architecture/two-factor-authentication.md#existing-deployment-upgrade).

Vault policy changes require the reviewed `./scripts/bootstrap.sh --check-vault-config` and approved `./scripts/bootstrap.sh --prepare-vault-config` workflow. Vault server/PostgreSQL engine and external image upgrades are separate maintenance operations; `--prepare-backend` is not an automatic upgrade procedure.

## E. Inspect and troubleshoot safely

| Command | Purpose |
|---|---|
| `make health` / `make check-all` | Runtime diagnosis and readiness |
| `make plan` | Trusted resource inventory |
| `make acceptance` | Three guarded idempotency checks on an already healthy VM |
| `make check` | Host-only hostname/Nginx TLS/CA checks, not full runtime health |
| `./scripts/bootstrap.sh --help` | Guarded stage checks and maintenance commands |

Target a failing dependency using its read-only stage check:

```bash
./scripts/bootstrap.sh --check-vault
./scripts/bootstrap.sh --check-migrations
./scripts/bootstrap.sh --check-backend
./scripts/bootstrap.sh --check-nginx
docker ps -a --filter 'label=com.docker.compose.project=transcendence-app-dev'
docker ps -a --filter 'label=com.docker.compose.project=transcendence-vault-dev'
docker inspect --format '{{.State.Health.Status}}' transcendence-app-dev-backend-1
```

Inspect logs locally; redact credentials, rendered DSNs, recovery shares, AppRole SecretIDs and private keys. See [health diagnostics](docs/dev-health-report.md) and [startup idempotency](docs/dev-startup-idempotency.md).

## Monitoring — Issue #142

```bash
make health
./scripts/bootstrap.sh --check-prometheus
./scripts/bootstrap.sh --check-grafana-secrets
./scripts/bootstrap.sh --check-grafana-agent
./scripts/bootstrap.sh --check-grafana
./scripts/bootstrap.sh --check-grafana-https
```

Open the application origin followed by `/grafana/` using authorized operator credentials. See [monitoring](docs/dev-monitoring.md) and [Prometheus readiness](docs/dev-prometheus-readiness.md).

## Optional administration interfaces

Enable only when needed on a trusted local development VM. These are operator tools, not application features or required startup services.

### Vault Web UI

| Command | Purpose |
|---|---|
| `make vault-ui-enable` | Enable the local HTTPS gateway to existing Vault |
| `make vault-ui-status` | Read-only gateway state and enabled intent |
| `make vault-ui-disable` | Stop only the UI gateway; Vault stays running |

Open the printed URL (default `https://localhost:8200/ui/`). After reboot, resolve a stopped gateway with enabled intent explicitly with enable or disable. Routine startup never enables the UI automatically. See [Vault Web UI](docs/dev-vault-ui-on-demand.md).

### Prisma Studio

| Command | Purpose |
|---|---|
| `make prisma-ui-enable` | Enable the optional local Prisma Studio and HTTPS gateway |
| `make prisma-ui-status` | Read-only UI state and HTTPS readiness |
| `make prisma-ui-disable` | Stop Studio and its gateway, retaining their containers |

Open the printed URL (default `https://localhost:5555/`). Requires a healthy backend and Vault Agent. Prisma Studio is **not read-only** and has no separate application login: never expose or forward its port. Use the status command to check Studio; normal stack health does not cover it. See [Prisma Studio](docs/dev-prisma-ui-on-demand.md).

## Demo user data seeding

Separate from the infrastructure Demo Lab; run against a healthy, initialized local application to demonstrate user management and interaction.

| Command | Purpose |
|---|---|
| `make demo-seed` | Create and verify synthetic users, avatars, friendships, requests and direct messages |
| `make demo-seed-status` | Inspect current demo accounts and dataset without repairing or overwriting data |

Both commands may offer to display verified demo-only credentials in the local terminal after explicit confirmation; never redirect or publish them. Status creates temporary authenticated sessions. See [demo user data seeding](docs/dev-demo-user-seeding.md).

## Infrastructure Demo Lab

Use a healthy stack. The lab is a disposable Docker workload for demonstrating discovery, real-time topology, graph analysis, incident response and monitoring. Fault injection is **lab-only**; never target core infrastructure.

| Command | Purpose |
|---|---|
| `make demo-help` | Show lab commands |
| `make demo-up` | Start baseline db, api and web services |
| `make demo-status` | Inspect lab services and health |
| `make demo-fail SERVICE=api` | Inject a reversible health failure |
| `make demo-recover SERVICE=api` | Clear the injected failure |
| `make demo-stop SERVICE=api` | Stop a lab container, demonstrating a hard outage |
| `make demo-start SERVICE=api` | Start an existing stopped lab container |
| `make demo-recreate SERVICE=api` | Replace a disposable container to demonstrate stable logical identity |
| `make demo-add-worker` | Add optional worker and dependency |
| `make demo-remove-worker` | Remove optional worker and dependency |
| `make demo-reset` | Restore baseline services, clear failures and remove worker |
| `make demo-logs` | Follow lab container logs |
| `make demo-watch` | Observe authenticated live topology and Graph Engine analysis |
| `make demo-watch-plain` | Observe live topology without automatic analyses |
| `make demo-test` | Offline lab and watcher checks; no Docker workload startup |
| `make demo-down` | Remove only disposable lab containers and network |

`SERVICE` defaults to `api`; allowed names: `db`, `api`, `web`, `worker`. The watcher requires Node.js and backend dependencies; it prompts interactively for a demo account password. Optional `EMAIL` skips only the email prompt. Healthcheck/event propagation is asynchronous: wait for the observed transition.

Quick evaluation sequence:

```bash
make demo-up
make demo-status
# In another terminal: make demo-watch
make demo-fail SERVICE=db
# Wait for degradation and observe the blast radius.
make demo-recover SERVICE=db
# Wait for recovery.
make demo-add-worker
make demo-remove-worker
make demo-reset
make demo-down
make health
```

For all five scenarios, acceptance evidence and limitations, see the [Demo Lab guide](demo-lab/README.md).

## F. Development & tests

### Isolated regression and CI

Use the shared regression runner from the repository root. Profiles may create isolated test resources; they do not initialize, update or start the development stack.

| Command | Scope |
|---|---|
| `make test` / `make test-all` | All supported source and integration suites |
| `make test-quick` | Fast source checks; excludes E2E, ACL and WAF/Prometheus runtime tests |
| `make test-frontend` | Frontend lint, Node tests and build |
| `make test-backend` | Backend lint, unit tests and build |
| `make test-e2e` | Backend E2E and migrations with disposable PostgreSQL |
| `make test-collector` | Collector typecheck, coverage and build |
| `make test-graph-engine` | Graph Engine image build and pytest |
| `make test-infra` | Infrastructure, bootstrap, static checks, benchmarks and Vault offline tests |
| `make test-acl` | PostgreSQL roles and permission checks |
| `make test-monitoring` | Isolated WAF and Prometheus checks |
| `make test-demo` | Offline Demo Lab and watcher suite via the shared runner |
| `make test-plan` | Print suite inventory and exclusions; no execution |
| `make test-help` | Show the runner help |
| `make test-live` | Guarded health and readiness of existing deployment |
| `make test-full` | All source tests, then live runtime checks if source tests pass |

The same profiles feed the dynamic GitHub Actions matrix and mandatory `Unified / quality gate`; CI does not deploy. See the [Unified Test Runner](docs/development/unified-test-runner.md) and [CI pipeline](docs/architecture/ci-pipeline.md) for prerequisites, reports and diagnostics.

Inspect a profile or the CI matrix without executing tests:

```bash
python3 -m scripts.testing.runner frontend --plan
python3 -m scripts.testing.ci_plan
```

Prefer Make targets for consistent local/CI regression. For individual package development only, run package-native commands with the required local dependencies:

```bash
(cd frontend && npm ci && npm run lint && npm run build)
(cd backend && npm ci && npm run lint && npm run test && npm run build)
(cd services/collector && npm ci && npm run typecheck && npm run test:cov && npm run build)
(cd services/graph-engine && python3 -m pytest -q)
```

See [backend E2E](docs/development/backend-e2e.md) for additional prerequisites.

## G. Git collaboration

```bash
git status -sb
git fetch origin
git diff --check
git log --oneline -5
```

Work on feature branches and follow the team's PR/review/merge rules. Coordinate schema changes and container maintenance. Do not force-push shared branches.

## H. Commands not to use for routine recovery

Legacy or potentially destructive maintenance is **not** normal startup, update or recovery:

| Command | Effect / reason for caution |
|---|---|
| `make setup` | Host-only hostname/TLS/CA configuration; does not initialize Vault or app |
| `make down` | Stops application Compose services, not the lab |
| `make clean` | Removes application containers/networks; can break trusted resume |
| `make domain-cleanup` | Removes managed hostname entries |
| `make cert-cleanup` | Removes project TLS certificate/private key |
| `make trust-uninstall` | Removes only project-managed application/Vault user NSS trust entries with explicit confirmations; preserves CA files and system trust |

Never use `make initialize` on an existing installation, raw `docker compose up` or `--force-recreate`, `docker compose down -v`, global prune, `docker volume rm`, or `vault operator init` as troubleshooting shortcuts. Ad-hoc Prisma migration repair, credential rotation and stateful upgrades require separate operator review. See [local HTTPS](docs/development/local-https.md) and the [Vault runbook](infra/vault/server/vault-server-README.md).

## I. Detailed operator documentation

- [Team quick start](docs/dev-team-quickstart.md) — prerequisites and daily workflow.
- [Developer onboarding](docs/dev-getting-started.md) — initialization and operating limits.
- [Reboot recovery](docs/dev-reboot-recovery.md) — manual Shamir unseal and safe resume.
- [Health diagnostics](docs/dev-health-report.md) and [startup idempotency](docs/dev-startup-idempotency.md).
- [Final acceptance #115](docs/dev-final-acceptance.md) — validation evidence and limitations.
- [AppRole maintenance](infra/vault/scripts/APPROLE-ROTATION.md) — reviewed credential lifecycle.

**Rule of thumb:** initialize only a new VM; use `make up` for daily startup, `make recover` for sealed Vault, `make refresh` for supported updates, `make test` for isolated regression, and the prefixed demo commands only for documented demonstration workflows.
