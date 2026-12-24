# Architecture

The React client reaches NestJS through the [HTTPS gateway](nginx-routing.md).
NestJS consumes Docker observations, maintains the live topology and sends
analysis requests to the internal Graph Engine. For installation and recovery,
start with [VM onboarding](../dev-getting-started.md).

## Documents

- [Principles and module boundaries](./principles.md)
- [Authentication and users](./auth-and-users.md)
- [GitHub OAuth — authentication and deployment contract](./github-oauth.md)
- [Two-factor authentication](two-factor-authentication.md)
- [API conventions](./api-conventions.md)
- [User Management API](./user-management-v1.md)
- [User Management frontend integration guide](./user-management-frontend-api.md)
- [User Management acceptance](user-management-acceptance.md)
- [Advanced Search — API and evaluation contract](./advanced-search.md)
- [Direct Messaging v1 — API and realtime contract](./direct-messaging-v1.md)
- [Graph contract](./graph-contract.md) (topology snapshot and analyze API v0)
- [Graph Engine analyses cheat-sheet](./graph-engine-analyses.md) (which analysis when; frontend→Nest vs Nest→engine)
- [Collector contract](./collector-contract.md) (Docker snapshot and event stream, v0)
- [Topology mapping](./topology-mapping.md) (collector containers to graph nodes and edges)
- [Live topology acceptance](topology-acceptance.md)
- [Incident Room frontend integration v1](./incident-room-contract.md) (implemented REST and Socket.IO integration)
- [Incident Room integration acceptance](./incident-room-acceptance.md) (issue #208, local regression and browser evidence)
- [Dashboard real-data integration](./dashboard-integration.md) (issue #209, data semantics and local acceptance)
- [Incident Room future proposal](./incident-room-future-proposal.md) (planned features and v2+ ideas)
- [Original Incident Room proposal](./incident-room-original-proposal.md) (historical frontend draft from PR #121)
- [Security baseline](./security-baseline.md)
- [Vault secret delivery](./vault-secret-delivery.md)
- [Testing strategy](./testing-strategy.md)
- [Unified CI pipeline](./ci-pipeline.md)
- [Unified Test Runner](../development/unified-test-runner.md)
- [Real-time conventions](./realtime-conventions.md)
- [Realtime topology protocol](./realtime-topology.md) (Socket.IO: snapshot, deltas, revisions)
- [Analyses API](./analysis-api.md) (HTTP: blast radius, attack paths, critical nodes on the live topology)
- [Incidents API](./incidents-api.md) (HTTP: incidents, timeline and notes, optimistic locking)
- [Architecture Decision Records](../adr/README.md)

## Current status

| Area | Implemented behavior |
|---|---|
| Identity | Server-side sessions with an opaque cookie, GitHub OAuth and optional TOTP with recovery codes |
| Users | Profiles, avatars, friendships, presence, advanced directory search and direct messages |
| Topology | NestJS builds the graph from snapshots and events. Socket.IO carries revisions and feed status. |
| Analysis | The Python service uses FastAPI and NetworkX for blast radius, attack paths and critical nodes. |
| Incidents | Manual creation, optimistic updates, live rooms, timeline entries and notes |
| Dashboard | Live topology, incident snapshots, on-demand impact, criticality and friend presence |
| Storage and secrets | PostgreSQL with Prisma, Vault KV v2, AppRoles and Vault Agents |
| Observability | [Prometheus rules and Grafana dashboards](../dev-monitoring.md) for the monitoring pipeline and Demo Lab |

The incident timeline is persisted. Historical topology replay and automatic
incident creation remain outside v1. See [ADR 0004](../adr/0004-incident-events-and-topology-history.md)
and the [future proposal](incident-room-future-proposal.md).
