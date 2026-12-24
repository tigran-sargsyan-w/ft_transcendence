# Infrastructure Intelligence Platform · Documentation

[Project overview](../README.md) · [Architecture diagram](../README.md#architecture) · [Command reference](../COMMANDS.md) · [Team](#team)

| I want to… | Start here |
| --- | --- |
| Understand how the system works | [Trace a database failure](#trace-a-database-failure) from Docker to the Incident Room |
| Run the platform | [Choose the startup procedure](#getting-started) for a new or existing VM |
| Give a live demo | [Run the disposable workload](#evaluation-and-demo) and watch its health change |
| Review the implementation | [API contracts](#application-features-and-api) · [Security](#security-and-infrastructure) · [Tests and CI](#testing-and-ci) |

## Trace a database failure

In the Demo Lab, `web` depends on `api`, which depends on `db`. When the mock database fails its health check, all three services can show up as [degraded](architecture/topology-mapping.md#status-of-a-service) even while their containers keep running.

1. **Observe.** The [Collector](architecture/collector-contract.md) reads Docker events and snapshots. NestJS [maps containers to services](architecture/topology-mapping.md#nodes), so replacing a container can preserve its service identity.
2. **Follow the graph.** The [Socket.IO protocol](architecture/realtime-topology.md) carries snapshots, changes and feed status. A stale feed means the last graph may be out of date.
3. **Check the impact.** Select the lab’s `db` node and request [Blast radius](architecture/analysis-api.md). In the [three-service demo](architecture/topology-acceptance.md), the result reached `api` in one hop and `web` in two. The graph shows which services could be affected. Health checks show which ones actually failed.
4. **Investigate together.** An operator [opens an incident](../README.md#incidents). The [Incident Room](architecture/incident-room-contract.md) keeps notes and status changes in sync. [Alert rules](dev-monitoring.md#alerting) run independently of the incident.

## Getting started

Run commands from the repository root as an ordinary user on the supported Ubuntu 26.04 amd64 VM. `make help` lists the main commands.

| VM state | Next step |
| --- | --- |
| New installation | Read [onboarding](dev-getting-started.md). Configure [optional GitHub sign-in](../README.md#github-oauth-setup) before `make initialize`. |
| Existing installation, Vault unsealed | Use `make up` and `make health`. See the [team quick start](dev-team-quickstart.md). |
| Vault sealed after reboot | Follow [reboot recovery](dev-reboot-recovery.md) with `make recover`. Keep the original installation and recovery material. |
| Updated application code | Review [refresh prerequisites and migration limits](../COMMANDS.md#full-development-refresh) before rebuilding. |
| A check failed | Inspect the [health report](dev-health-report.md) and [resource inventory](../COMMANDS.md#e-inspect-and-troubleshoot-safely) before changing state. |

## Architecture and decisions

[Architecture overview](architecture/README.md) · [Module boundaries](architecture/principles.md) · [Database diagram](../README_Subject.md#database-schema)

The [architecture decision records](adr/README.md) explain the trade-offs behind the [Python Graph Engine](adr/0001-python-graph-engine.md), [server-side sessions](adr/0002-server-side-sessions.md), [Vault secret delivery](adr/0003-vault-secret-delivery.md) and [incident events](adr/0004-incident-events-and-topology-history.md). The incident timeline is persisted. Historical topology replay remains outside v1.

## Application features and API

| Area | Guides and contracts |
| --- | --- |
| Shared conventions | [HTTP responses and errors](architecture/api-conventions.md) · [Socket.IO rooms and events](architecture/realtime-conventions.md) |
| Sign-in | [Authentication](architecture/auth-and-users.md) · [GitHub OAuth](architecture/github-oauth.md) · [Two-factor authentication](architecture/two-factor-authentication.md) |
| People | [Profiles, friends and presence](architecture/user-management-v1.md) · [Advanced search](architecture/advanced-search.md) · [Direct messages](architecture/direct-messaging-v1.md) |
| Graph analysis | [Graph model](architecture/graph-contract.md) · [Choosing an analysis](architecture/graph-engine-analyses.md) · [Standalone engine](../services/graph-engine/README.md) |
| Operations | [Dashboard data](architecture/dashboard-integration.md) · [Incidents API](architecture/incidents-api.md) · [Room reconnection](architecture/incident-room-contract.md#opening-a-room-and-recovering-after-reconnect) |

## Security and infrastructure

- **Browser access** — [Public configuration](development/env-configuration.md), [local HTTPS](development/local-https.md), [Nginx routes](architecture/nginx-routing.md) and [ModSecurity](development/waf-modsecurity.md).
- **Service credentials** — [Security baseline](architecture/security-baseline.md) and [Vault Agents and AppRoles](architecture/vault-secret-delivery.md).
- **Operator access** — [Vault UI](dev-vault-ui-on-demand.md) and [Prisma Studio](dev-prisma-ui-on-demand.md) use separate local gateways. Close them after use.

## Monitoring

Use [Demo Lab service availability](dev-monitoring.md#demo-lab---service-availability) to inspect workload health. If samples are missing, check [monitoring pipeline health](dev-monitoring.md#monitoring-pipeline---operational-health) and [Prometheus readiness](dev-prometheus-readiness.md).

## Testing and CI

Use `make test-plan` to list suites. The [test runner](development/unified-test-runner.md) separates isolated checks from checks against an existing installation. [GitHub Actions](architecture/ci-pipeline.md) runs isolated regression checks without deploying the application.

[Testing strategy](architecture/testing-strategy.md) · [Backend E2E](development/backend-e2e.md) · [User management collection](../tests/postman/README-user-management.md) · [Gateway collection](../tests/postman/README.md)

## Evaluation and demo

On a healthy VM, the [guided demo](../README.md#demo-lab) walks through failure, recovery and cleanup. For this scenario, use `make demo-fail SERVICE=db` in the [Demo Lab](../demo-lab/README.md), then `make demo-recover SERVICE=db` to restore the mock service. Use the [Grafana walkthrough](dev-monitoring.md#evaluation-walkthrough) to observe the alert lifecycle.

For a separate collaboration demo, [seed synthetic accounts](dev-demo-user-seeding.md). They live in the application database and survive lab cleanup.

[Original 42 submission](../README_Subject.md) · [Screenshot checklist](demo/README.md)

## Team

[Team roles](../README.md#team) · [Responsibility matrix](team/responsibility-matrix.md) · [Individual contributions](../README_Subject.md#individual-contributions) · [Decision record template](adr/template.md)

## Historical records

These records describe specific runs, design proposals or earlier deployments. Use [Getting started](#getting-started) for current operating instructions.

- **Acceptance evidence** — [Live topology](architecture/topology-acceptance.md), [Incident Room](architecture/incident-room-acceptance.md), [user management](architecture/user-management-acceptance.md) and [Demo Lab](demo-lab-e2e.md).
- **Infrastructure evidence** — [Startup acceptance](dev-final-acceptance.md), [benchmarks](../tests/benchmarks/baseline.md), [Vault hardening](../infra/vault/HARDENING-EVIDENCE-103.md) and [Vault cutover](../infra/vault/runtime/README.md).
- **Incident Room design** — [Original proposal](architecture/incident-room-original-proposal.md) · [Implemented v1 contract](architecture/incident-room-contract.md) · [Future proposal](architecture/incident-room-future-proposal.md).

<details>
<summary>Specialized operator records and benchmark notes</summary>

- The [Clean-Room harness](../infra/vault/cleanroom/README.md), [failure matrix](../infra/vault/FAILURE-MATRIX-106.md) and [recovery runbook](../infra/vault/RECOVERY-RUNBOOK-106.md) cover isolated test environments. Never run their fault scenarios on the development stack.
- The [WSL2 unseal procedure](../infra/vault/DEV-UNSEAL-107.md) and [AppRole SecretID migration](dev-approle-secretid-limits.md) apply only to the configurations described in those guides. For routine VM recovery, use the [reboot guide](dev-reboot-recovery.md).
- The [startup dependency graph](../tests/benchmarks/dependency-graph.md) explains how the readiness checks were profiled.

</details>
