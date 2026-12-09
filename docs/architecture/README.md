# Architecture

This directory holds shared architecture rules, API/realtime conventions, and links to ADRs.

Documents here should stay short and stable. Concrete stack and product decisions are recorded under **Current status** and in ADRs when they become firm.

## Documents

- [Principles and module boundaries](./principles.md)
- [Authentication and users](./auth-and-users.md)
- [GitHub OAuth — authentication and deployment contract](./github-oauth.md)
- [API conventions](./api-conventions.md)
- [User Management API](./user-management-v1.md)
- [User Management frontend integration guide](./user-management-frontend-api.md)
- [Advanced Search — API and evaluation contract](./advanced-search.md)
- [Direct Messaging v1 — API and realtime contract](./direct-messaging-v1.md)
- [Graph contract](./graph-contract.md) (topology snapshot and analyze API v0)
- [Graph Engine analyses cheat-sheet](./graph-engine-analyses.md) (which analysis when; frontend→Nest vs Nest→engine)
- [Collector contract](./collector-contract.md) (Docker collector snapshot and events, draft v0)
- [Topology mapping](./topology-mapping.md) (collector containers to graph nodes and edges)
- [Incident Room frontend integration v1](./incident-room-contract.md) (implemented REST and Socket.IO integration)
- [Incident Room integration acceptance](./incident-room-acceptance.md) (issue #208, local regression and browser evidence)
- [Dashboard real-data integration](./dashboard-integration.md) (issue #209, data semantics and local acceptance)
- [Incident Room future proposal](./incident-room-future-proposal.md) (planned features and v2+ ideas)
- [Original Incident Room proposal](./incident-room-original-proposal.md) (historical frontend draft from PR #121)
- [Security baseline](./security-baseline.md)
- [Vault secret delivery contract v1 — proposed](./vault-secret-delivery.md)
- [Testing strategy](./testing-strategy.md)
- [Unified CI pipeline](./ci-pipeline.md)
- [Unified Test Runner](../development/unified-test-runner.md)
- [Real-time conventions](./realtime-conventions.md)
- [Realtime topology protocol](./realtime-topology.md) (Socket.IO: snapshot, deltas, revisions)
- [Analyses API](./analysis-api.md) (HTTP: blast radius, attack paths, critical nodes on the live topology)
- [Incidents API](./incidents-api.md) (HTTP: incidents, timeline and notes, optimistic locking)
- [Architecture Decision Records](../adr/README.md)

## Current status

**Decided** (see code and/or ADRs):

- final product/domain concept — Infrastructure Intelligence / real-time incident platform
- frontend framework — React + Vite (TypeScript)
- backend framework — NestJS (TypeScript) as the main app API, with a **small set of services** (e.g. Docker collector, Python Graph Engine) rather than one single process for everything
- database/ORM — PostgreSQL + Prisma
- Graph Engine (product-specific) — Python FastAPI + NetworkX, plain HTTP/JSON — [ADR 0001](../adr/0001-python-graph-engine.md), [graph contract](./graph-contract.md)
- authentication — server-side sessions with an opaque cookie — [ADR 0002](../adr/0002-server-side-sessions.md)
- realtime transport — Socket.IO — [realtime topology protocol](./realtime-topology.md)
- incident events (implemented) and topology history (decided, not implemented) — append-only tables, optimistic locking on incidents — [ADR 0004](../adr/0004-incident-events-and-topology-history.md), [incidents API](./incidents-api.md) (issue #119)
- incident frontend integration (implemented, local acceptance complete; PR CI pending) — REST snapshots, realtime incident rooms, live topology and on-demand Blast Radius — [integration contract](./incident-room-contract.md), [acceptance evidence](./incident-room-acceptance.md) (issue #208)
- dashboard real-data integration (implemented, local regression passed; PR CI pending) — shared topology, incident snapshots, on-demand impact, criticality and friends presence — [integration and acceptance](./dashboard-integration.md) (issue #209)

**Proposed / pending team review:**

- Vault secret management — KV v2 + AppRole + Vault Agent file delivery, isolated POC first — [ADR 0003](../adr/0003-vault-secret-delivery.md) and [delivery contract v1](./vault-secret-delivery.md) (issue #92)

**Still open:**

- product-specific modules and events (beyond the graph contract v0)

These documents should evolve through pull requests and ADRs when a decision becomes concrete.
