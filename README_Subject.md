*This project has been created as part of the 42 curriculum by tsargsya, nagaudey, prigaudi, cafabre.*

# IIP

### Infrastructure intelligence / real-time incident platform

## Description

IIP watches a Docker-based infrastructure, maintains a live service topology, streams updates in real time, supports incident response, and runs graph analyses (blast radius, attack paths, critical nodes).

**Key features:** live topology · real-time updates · incident room · graph analyses · authenticated multi-user access · hardened HTTPS edge (WAF) · Vault-backed secrets · monitoring (Prometheus / Grafana).

Deep specs live under [`docs/`](docs/). This README is the entry point for evaluation and day-to-day setup.

## Instructions

Run commands from the repository root on a **native Ubuntu 26.04 (amd64) VM** with a local Docker Engine. The supported workflow uses guarded `make` entry points; do not use raw Docker Compose commands to bypass the startup and recovery checks.

### Prerequisites

| Need | Notes |
|------|--------|
| Ubuntu 26.04 (amd64) | Native Linux VM; Windows/WSL and remote Docker daemons are not part of this verified setup |
| Git + GNU Make + Python 3 | Clone the repository and invoke the host orchestration |
| Normal user with sudo access | Use an interactive terminal; do not run `make initialize` as root |
| Internet access | Required to install missing host dependencies and download/build container images |
| Docker Engine + Compose | Missing prerequisites are installed/configured by `make initialize` |
| Google Chrome | Latest stable version, required by the subject; use the browser on the configured VM |
| Public configuration | Tracked [`config/.env.example`](config/.env.example) → ignored `config/.env`. No root `.env`. |
| GitHub OAuth credentials | For the OAuth module, the configured public Client ID must have a matching Client Secret available privately to the authorized operator |

### First install (new VM only)

1. Clone the repository with an account that has access:

   ```sh
   git clone https://github.com/tigran-sargsyan-w/ft_transcendence.git
   cd ft_transcendence
   ```

2. Public defaults are prepared automatically from `config/.env.example` if `config/.env` is absent on a genuinely new installation. Existing valid local settings are retained. To customize the public endpoints or GitHub Client ID before installation, follow the [configuration guide](docs/development/env-configuration.md#new-installation).

   The template includes a public GitHub Client ID. For an independent OAuth App, use its own Client ID and register the matching callback URL as described in the [GitHub OAuth setup guide](docs/architecture/github-oauth.md#provider-registration-and-public-configuration). Keep its Client Secret available privately; never add credentials to either dotenv file.

3. Start the guarded first-time provisioning in an interactive terminal:

   ```sh
   make initialize
   ```

   This installs missing host/Docker prerequisites, prepares local TLS trust, Vault, PostgreSQL, database roles and migrations, application services, and monitoring. Normal sudo authentication may be needed. **Do not use `sudo make initialize`.** If Docker group membership changes, log out and back in, then rerun the same command.

   During first-time Vault provisioning, if the configured GitHub OAuth credential is missing, enter the matching Client Secret only at the hidden terminal prompt. The secret is stored in Vault; it must never be passed through Git, environment variables, command arguments, screenshots, logs or chat. See [OAuth secret provisioning](docs/architecture/github-oauth.md#initial-secret-provisioning).

4. Securely back up the generated Vault recovery material outside the VM. Vault uses **Shamir 2-of-3**; retain two distinct shares in approved secure storage for recovery. Never print or share the root token, shares or protected `vault-init.json`.

5. Verify the runtime and obtain the application origin:

   ```sh
   make health
   make check-all
   python3 -m scripts.dev.configuration origin
   ```

   Open the printed HTTPS origin in Chrome on the VM. By default, the application is at **https://localhost:8443**; `http://localhost:8080` redirects to HTTPS. Both listeners are bound to VM loopback. Confirm login and real-time UI behavior separately from the infrastructure health report.

### Daily start and reboot recovery

For an already initialized, unsealed VM:

```sh
make up
make health
```

`make up` (equivalent to `./scripts/bootstrap.sh --start`) checks and resumes only existing trusted containers. It does not rebuild images, apply migrations, recreate volumes, rotate credentials or reinitialize Vault.

If Vault is sealed after a reboot, run `make recover` from a real interactive terminal and enter two distinct Shamir shares at the hidden prompts, then run `make health`. This is operator-assisted recovery, **not unattended Auto Unseal**; see the [reboot recovery runbook](docs/dev-reboot-recovery.md).

| Command | Purpose |
|---------|---------|
| `make health` | Read-only full-stack diagnostics |
| `make check-all` | Read-only readiness verification |
| `make plan` | Read-only resource inventory |
| `make acceptance` | Three guarded startup/idempotency checks on an already healthy VM |

**Safety boundary:** do not use `make initialize`, raw `docker compose up`, `make down`, `make clean`, `docker compose down -v`, or `vault operator init` as troubleshooting/recovery shortcuts for an existing deployment. Stop and diagnose the failing stage instead.

### Updating an existing installation

`make up` does not deploy changes from `git pull`. For supported changes on an already initialized, healthy runtime, coordinate with the team and use the explicit maintenance workflow:

```sh
make refresh
make health
```

Refresh rebuilds/recreates supported runtime services and may cause downtime; it preserves the trusted Vault/PostgreSQL containers and persistent data. New migrations, stateful/external image upgrades and unsupported configuration changes require separately reviewed maintenance. Before updating a legacy configuration layout, follow the [configuration migration guide](docs/development/env-configuration.md). See [`COMMANDS.md`](COMMANDS.md) for the full refresh and migration boundaries.

### Tests & CI

| Command | Purpose |
|---------|---------|
| `make test` | Isolated automated regression |
| `make test-plan` | Suite inventory |
| `make test-live` | Checks an **already deployed** runtime (does not deploy this checkout) |

GitHub Actions runs the same component suites in parallel; the required **`Unified / quality gate`** validates the complete regression before merging. See [Unified Test Runner](docs/development/unified-test-runner.md) and [CI pipeline](docs/architecture/ci-pipeline.md).

### Demonstration and optional operator interfaces

Use the existing synthetic demo account dataset and the isolated Demo Lab only after the guarded stack is healthy:

| Command | Purpose |
|---------|---------|
| `make demo-seed` / `make demo-seed-status` | Create or inspect explicit user-interaction demo data |
| `make demo-up` / `make demo-status` | Start and inspect the disposable Docker workload for topology, graph analysis, incident response and monitoring demonstrations |
| `make demo-down` | Stop/remove only the disposable Demo Lab resources |

See [demo user data seeding](docs/dev-demo-user-seeding.md) and [Demo Lab usage and scenarios](demo-lab/README.md). Never inject faults into the actual application, Vault, PostgreSQL, Nginx, Collector or Docker proxy.

Prometheus and Grafana are included in the guarded stack. Open Grafana at the configured application origin followed by `/grafana/` and use the authorized operator credentials. See [monitoring operations and evaluation](docs/dev-monitoring.md) and [Prometheus readiness](docs/dev-prometheus-readiness.md).

Optional local administrative UIs: [Vault Web UI](docs/dev-vault-ui-on-demand.md) (`make vault-ui-enable`, `make vault-ui-disable`, `make vault-ui-status`) and [Prisma Studio](docs/dev-prisma-ui-on-demand.md) (`make prisma-ui-enable`, `make prisma-ui-disable`, `make prisma-ui-status`). Enable them only when needed.

### More operator docs

| Doc | Link |
|-----|------|
| Team quick start | [`docs/dev-team-quickstart.md`](docs/dev-team-quickstart.md) |
| Command reference | [`COMMANDS.md`](COMMANDS.md) |
| Full onboarding | [`docs/dev-getting-started.md`](docs/dev-getting-started.md) |
| Reboot / health / acceptance | [Recovery](docs/dev-reboot-recovery.md) · [Health report](docs/dev-health-report.md) · [Startup idempotency](docs/dev-startup-idempotency.md) · [Final acceptance](docs/dev-final-acceptance.md) |
| Config migration | [`docs/development/env-configuration.md`](docs/development/env-configuration.md) |

## Resources

### Project docs (start here)

| Topic | Link |
|-------|------|
| Architecture index | [`docs/architecture/`](docs/architecture/) |
| ADRs | [`docs/adr/`](docs/adr/) |
| Team ownership | [`docs/team/responsibility-matrix.md`](docs/team/responsibility-matrix.md) |
| Dev commands | [`COMMANDS.md`](COMMANDS.md) |
| Graph contract / analyses | [`docs/architecture/graph-contract.md`](docs/architecture/graph-contract.md), [`graph-engine-analyses.md`](docs/architecture/graph-engine-analyses.md) |
| CI / tests | [`docs/architecture/ci-pipeline.md`](docs/architecture/ci-pipeline.md), [`docs/development/unified-test-runner.md`](docs/development/unified-test-runner.md) |

### External references

| Topic | Link |
|-------|------|
| React | https://react.dev/ |
| NestJS | https://docs.nestjs.com/ |
| Prisma | https://www.prisma.io/docs |
| Socket.IO | https://socket.io/docs/v4/ |
| NetworkX | https://networkx.org/documentation/stable/ |
| FastAPI | https://fastapi.tiangolo.com/ |
| HashiCorp Vault | https://developer.hashicorp.com/vault/docs |
| OWASP CRS / ModSecurity | https://coreruleset.org/ · https://github.com/owasp-modsecurity/ModSecurity |

### AI usage

AI assistants were used to speed up understanding new concepts, languages and teammates’ code, as well as drafting (docs, boilerplate, refactors) and exploring APIs/errors.  
All generated output was **reviewed, tested, and adapted** by the team member who owned that area.

## Team Information

All four members are **Developers** and share the **Product Owner** role: the team collectively defines the product vision, feature priorities, and scope. Tigran coordinates project-wide architecture, technical standards and cross-team integration as **Technical Lead / Architect**, and planning, progress and blockers as **Project Manager**. Each domain lead owns decisions and delivery within their assigned engineering area, with cross-team interfaces agreed together (see [`docs/team/responsibility-matrix.md`](docs/team/responsibility-matrix.md)).

| Login | Name | Role(s) | Responsibilities |
|-------|------|---------|------------------|
| `tsargsya` | Tigran | **Technical Lead / Architect**, **Product Owner (shared)**, **Project Manager**, Developer | Project-wide technical architecture, stack and engineering standards; planning, coordination, risks and blockers; security / infra / DevOps (Collector, Nginx + WAF, Vault, monitoring, CI/CD and guarded startup) |
| `nagaudey` | Nathan | **Backend Lead**, **Product Owner (shared)**, Developer | Leads NestJS backend architecture and implementation; auth/sessions, realtime topology, analyses gateway, incidents, user and messaging services |
| `cafabre` | Camille | **Graph Engine Lead**, **Product Owner (shared)**, Developer | Leads Graph Engine architecture and implementation (blast radius, attack paths, critical nodes), analysis contracts and integration of analysis results with the frontend |
| `prigaudi` | Pierre-Antoine | **Frontend Lead**, **Product Owner (shared)**, Developer | Leads frontend architecture and quality; React UI (dashboard, topology, incidents, user flows), design system and backend integration |

## Project Management

| Practice | How we work |
|----------|-------------|
| Task tracking | GitHub Issues + Project board (one issue ≈ one vertical; branches named from the issue) |
| Code review | Pull requests with at least one teammate review on important changes |
| Communication | Discord day-to-day; occasional in-person sessions at school (kickoff, when Pierre-Antoine joined, end / integration) |
| Cadence | No fixed weekly slot — short Discord check-ins roughly every 3–4 days, plus ad-hoc pings when blocked |

Product decisions are shared by all four members. Tigran coordinates project-wide planning and technical integration; day-to-day engineering work is split by ownership in the responsibility matrix: infra (Tigran), Nest/realtime (Nathan), Graph Engine (Camille), frontend app (Pierre-Antoine), with explicit hand-offs at the Collector ↔ Nest, Nest ↔ engine and Nest ↔ UI boundaries.

## Technical Stack

| Layer | Choice | Why (short) |
|-------|--------|-------------|
| Frontend | React 19, Vite, TypeScript, Tailwind, React Flow, Socket.IO client | Component UI + typed SPA; React Flow for the live topology graph |
| Backend | NestJS (TypeScript), Socket.IO | Modular API + realtime gateway in one app framework |
| Database | PostgreSQL + Prisma | Relational model (users, sessions, incidents, …) with an ORM and migrations |
| Graph Engine | Python, FastAPI, NetworkX | Dedicated service for graph algorithms (ADR 0001) |
| Infra edge | Nginx, HTTPS, ModSecurity / OWASP CRS | Single browser entry, TLS, WAF |
| Secrets | HashiCorp Vault + Vault Agent | Encrypted, isolated secret delivery (not plain compose secrets only) |
| Observability | Prometheus, Grafana | Metrics and dashboards for the running stack |
| Runtime | Docker Compose, guarded `make` / bootstrap | One-command trusted startup on the school Linux VM |

Major decisions are recorded under [`docs/adr/`](docs/adr/) and [`docs/architecture/`](docs/architecture/).

## Database Schema

IIP uses PostgreSQL via Prisma. The source of truth is [`backend/prisma/schema.prisma`](backend/prisma/schema.prisma), with the corresponding SQL constraints in [`backend/prisma/migrations/`](backend/prisma/migrations/). The ER diagram uses Prisma model and field names, PostgreSQL column types, and the actual PK, FK and single-column unique (UK) constraints.

Live Docker topology is **not** persisted here: Nest maintains it in memory from the Collector and sends snapshots to the Graph Engine over HTTP. Incidents persist their selected origin nodes and opening topology epoch/revision, not the full topology.

```mermaid
erDiagram
  direction LR

  User ||..o{ Session : has
  User ||..o{ OAuthIdentity : links
  User ||..o| TwoFactorCredential : enables
  TwoFactorCredential ||..o{ TwoFactorRecoveryCode : has
  User ||--o| UserAvatar : has
  User ||..o{ Friendship : low_member
  User ||..o{ Friendship : high_member
  User ||..o{ Friendship : requests
  User ||..o{ DirectMessage : sends
  User ||..o{ DirectMessage : receives
  User ||..o{ Incident : creates
  User ||..o{ Incident : commands
  Incident ||..o{ IncidentEvent : timeline
  User ||..o{ IncidentEvent : acts

  User {
    uuid id PK
    text email UK
    text passwordHash "nullable"
    text displayName
    text avatarUrl "nullable"
    timestamp createdAt
    timestamp updatedAt
  }
  Session {
    uuid id PK
    uuid userId FK
    text tokenHash UK
    timestamp createdAt
    timestamp expiresAt
  }
  OAuthIdentity {
    uuid id PK
    uuid userId FK
    text provider
    text providerUserId
    timestamp createdAt
  }
  TwoFactorCredential {
    uuid id PK
    uuid userId FK, UK
    text encryptedSecret
    integer lastUsedStep
    timestamp enabledAt
  }
  TwoFactorRecoveryCode {
    text selector PK
    uuid credentialId FK
    text codeHash
  }
  UserAvatar {
    uuid userId PK, FK
    bytea data
    varchar mimeType "max 32 characters"
    timestamp updatedAt
  }
  Friendship {
    uuid id PK
    uuid userLowId FK
    uuid userHighId FK
    uuid requestedById FK
    text status
    timestamp createdAt
    timestamp acceptedAt "nullable"
  }
  DirectMessage {
    uuid id PK
    uuid senderId FK
    uuid recipientId FK
    uuid clientMessageId
    varchar content "max 2000 characters"
    timestamp createdAt
  }
  Incident {
    uuid id PK
    text environmentId
    text title
    text severity
    text status
    text[] seedNodeIds
    uuid createdById FK
    uuid commanderId FK
    text openedAtEpoch
    integer openedAtRevision
    integer version
    timestamp createdAt
    timestamp updatedAt
  }
  IncidentEvent {
    uuid id PK
    integer seq "autoincrement"
    uuid incidentId FK
    integer version
    text type
    uuid actorId FK
    jsonb data
    timestamp createdAt
  }
```

| Area | PostgreSQL tables | Purpose and key constraints |
|------|-------------------|-----------------------------|
| Identity and sessions | `users`, `sessions`, `oauth_identities` | Unique email and session token hash; external identities are unique by `(provider, providerUserId)` and `(userId, provider)`; the raw session token is not stored. |
| Two-factor authentication | `two_factor_credentials`, `two_factor_recovery_codes` | At most one enrolled credential per user; multiple recovery codes per credential; encrypted TOTP secret and hashed recovery-code verifier. |
| Social | `friendships`, `direct_messages`, `user_avatars` | Canonical friendship pair `(userLowId, userHighId)` is unique; the requester is one member of the pair. Direct messages use unique `(senderId, clientMessageId)` for idempotency. Avatar bytes are stored separately from the user row. |
| Incidents | `incidents`, `incident_events` | Separate creator and commander relations; optimistic locking via `version`; append-only incident timeline ordered by `seq`, with recorded actor and JSON event data. |

Timestamp columns use PostgreSQL `TIMESTAMP(3)`. Composite unique constraints are listed in the table rather than marking their individual columns as independently unique. Additional indexes, referential actions and CHECK constraints are defined in the Prisma schema and SQL migrations.

## Features List

### Application features

| Feature | Contributors and responsibilities | Description |
|---|---|---|
| Authentication | `nagaudey` — backend authentication; `cafabre` — initial auth UI; `prigaudi` — frontend redesign; `tsargsya` — security and validation improvements | Secure registration, login, logout and session management. |
| GitHub OAuth 2.0 | `tsargsya` | GitHub authentication, account linking and Vault-backed secret provisioning. |
| Two-Factor Authentication | `tsargsya` | TOTP enrollment, verification, recovery codes and integration with authentication flows. |
| User management | `nagaudey` — initial user profile backend; `tsargsya` — backend extension, UI implementation and integration | Editable profiles, avatars, public profiles, friendships and online presence. |
| Direct messaging | `tsargsya` | Persistent private messaging, real-time delivery, conversation history and access control. |
| Advanced user search | `tsargsya` | Server-side filtering, sorting and pagination integrated into the frontend. |
| Live infrastructure discovery | `tsargsya` — Collector and Docker access; `nagaudey` — backend topology construction | Automatic Docker service and dependency discovery with continuous infrastructure updates. |
| Real-time topology | `nagaudey` — Socket.IO and topology state; `cafabre` — initial visualization; `prigaudi` — topology UI; `tsargsya` — real-data integration | Interactive infrastructure graph, live service health, dependency visualization and reconnection handling. |
| Graph analyses | `cafabre` — Graph Engine and algorithms; `nagaudey` — backend analysis API; `prigaudi` — analysis UI; `tsargsya` — real-data integration | Blast radius, attack paths and critical-node analysis. |
| Dashboard | `prigaudi` — UI implementation; `nagaudey` and `cafabre` — underlying data services; `tsargsya` — real-data integration | Live infrastructure health, incident statistics, critical services and online users. |
| Incident Room | `nagaudey` — backend and lifecycle; `prigaudi` — UI implementation; `tsargsya` — integration and regression validation | Manual incident creation, severity and status management, commander assignment, timeline, notes and live collaboration. |
| UI and navigation | `prigaudi` — application layout and design system; `cafabre` — initial frontend foundation; `tsargsya` — integration and structural refactoring | Reusable interface components, responsive navigation and authenticated application routes. |
| Privacy Policy & Terms of Service | `nagaudey` — initial implementation; `tsargsya` — content updates and navigation improvements | Accessible legal pages reflecting the implemented application functionality. |

### Security and infrastructure

| Feature | Contributors | Description |
|---|---|---|
| HTTPS and reverse proxy | `tsargsya` | Nginx, TLS configuration, certificate trust and secure routing. |
| WAF / ModSecurity | `tsargsya` | OWASP CRS integration, request filtering, security hardening and WebSocket compatibility. |
| Vault secret management | `tsargsya` | Isolated secret storage, AppRole policies and Vault Agent delivery. |
| Infrastructure isolation | `tsargsya` | Restricted Docker access, network segmentation and container hardening. |
| Monitoring and alerting | `tsargsya` | Prometheus metrics, custom Grafana dashboards, alerting rules and secured access. |

### Development and evaluation tooling

| Feature | Contributors | Description |
|---|---|---|
| Guarded deployment | `tsargsya` | Automated initialization, daily startup, reboot recovery and controlled runtime refresh. |
| Health diagnostics | `tsargsya` | Readiness verification, resource inspection and startup idempotency checks. |
| Isolated Demo Lab | `tsargsya` | Reproducible infrastructure failure, discovery and recovery scenarios using disposable Docker workloads. |
| Demo User Data Seeding | `tsargsya` | Reproducible synthetic accounts, avatars, friendships and messaging history for evaluation. |
| Unified Test Runner | `tsargsya` — orchestration; all developers — component-level tests | Isolated automated regression testing through a single command. |
| CI/CD | `tsargsya` — pipeline and quality gate; all developers — component validation | Parallel GitHub Actions checks, automated regression reports and merge quality gate. |
| Optional administrative interfaces | `tsargsya` | On-demand, secured Vault Web UI and Prisma Studio access. |

## Modules

Subject v21.2: **Major = 2 pts**, **Minor = 1 pt**. The mandatory minimum is **14 points**, with up to **5 additional bonus points** (19 credited points maximum). The primary selection follows the team's internal module validation of 10 December 2026. Internal validation is not an official evaluation result: every claimed module must be demonstrated and accepted by the evaluators.

### Primary modules (19 pts)

| Subject section | Module | Type | Pts | Contributors and responsibilities | Implementation and evidence |
|---|---|---|---:|---|---|
| IV.1 — Web | Framework for frontend and backend | Major | 2 | `cafabre` — initial React and React Flow foundation; `prigaudi` — application UI; `nagaudey` — NestJS backend; `tsargsya` — architecture and integration | React frontend and NestJS API, with [documented service boundaries](docs/architecture/principles.md). |
| IV.1 — Web | Real-time features | Major | 2 | `nagaudey` — Socket.IO and topology state; `cafabre` — initial graph visualization; `prigaudi` — topology UI; `tsargsya` — secure routing and real-data integration | Live topology and application updates across connected clients, with broadcasting, reconnection and state resynchronization. See [real-time topology](docs/architecture/realtime-topology.md). |
| IV.1 — Web | User interaction | Major | 2 | `nagaudey` — initial user profile backend; `tsargsya` — user management extension, friendships, UI and direct messaging | Users can exchange persistent private messages, upload avatars (with a default avatar), add friends, see online status and view profiles. See [user management](docs/architecture/user-management-v1.md) and [direct messaging](docs/architecture/direct-messaging-v1.md). |
| IV.1 — Web | ORM | Minor | 1 | `nagaudey` — initial Prisma schema and persistence; `tsargsya` — schema extensions and migrations | Prisma ORM with PostgreSQL for application data, relations and versioned migrations. |
| IV.1 — Web | Real-time collaborative features | Minor | 1 | `nagaudey` — incident backend and lifecycle; `prigaudi` — Incident Room UI; `tsargsya` — integration and regression validation | Shared Incident Room with live incident updates, timeline and notes, versioned edits, conflict handling and reconnection. See [Incident Room acceptance](docs/architecture/incident-room-acceptance.md). |
| IV.1 — Web | Advanced search | Minor | 1 | `tsargsya` | Server-side user search with relationship filters, sorting and pagination, integrated into the frontend. See [advanced search](docs/architecture/advanced-search.md). |
| IV.3 — User Management | Standard user management and authentication | Major | 2 | `nagaudey` — initial authentication and profile backend; `cafabre` — initial auth UI; `prigaudi` — auth UI redesign; `tsargsya` — security, user management extension, UI and integration | Secure registration, sessions, editable profiles, avatars, friends and online presence. See [authentication](docs/architecture/auth-and-users.md) and [user management acceptance](docs/architecture/user-management-acceptance.md). |
| IV.3 — User Management | OAuth 2.0 | Minor | 1 | `tsargsya` | GitHub Authorization Code Flow with PKCE, account linking and Vault-backed provider secrets. See [GitHub OAuth](docs/architecture/github-oauth.md). |
| IV.3 — User Management | Two-Factor Authentication | Minor | 1 | `tsargsya` | TOTP enrollment and verification, single-use recovery codes and second-factor enforcement for password and GitHub logins. See [2FA](docs/architecture/two-factor-authentication.md). |
| IV.5 — Cybersecurity | Hardened WAF/ModSecurity + HashiCorp Vault | Major | 2 | `tsargsya` | Strict WAF configuration with OWASP CRS, isolated encrypted secret storage, scoped AppRole policies and Vault Agent delivery. See [WAF](docs/development/waf-modsecurity.md) and [secret delivery](docs/architecture/vault-secret-delivery.md). |
| IV.7 — DevOps | Monitoring with Prometheus and Grafana | Major | 2 | `tsargsya` | Custom Collector exporter for real Demo Lab service health, Prometheus scraping and alerting rules, custom Grafana dashboards and secured access. See [monitoring](docs/dev-monitoring.md). |
| IV.7 — DevOps | Backend as microservices | Major | 2 | `tsargsya` — service architecture, Collector and infrastructure; `nagaudey` — Nest API; `cafabre` — Graph Engine | Independently scoped Collector, NestJS backend and Python/FastAPI Graph Engine, communicating through defined internal HTTP/JSON interfaces. See [Collector contract](docs/architecture/collector-contract.md) and [Graph Engine contract](docs/architecture/graph-contract.md). |

**Primary total: 7 Major + 5 Minor = 19 points** (14 mandatory + up to 5 bonus, subject to evaluation).

### Reserve modules (6 potential pts)

These modules are additional candidates, not part of the 19-point primary total. Their eligibility remains conditional on complete demonstrations and, for custom modules, acceptance of the justification below.

| Subject section | Module | Type | Pts | Contributors and responsibilities | Validation status |
|---|---|---|---|---|---|
| IV.1 — Web | Custom-made design system | Minor | 1 | `prigaudi` — application design system and reusable UI; `cafabre` — initial frontend foundation | Implemented — the [UI component directory](frontend/src/components/ui) contains 15 component files, with project-specific [color and typography tokens](frontend/src/index.css) and Lucide icons on a Tailwind/shadcn foundation. |
| IV.2 — Accessibility and Internationalization | Additional browser support | Minor | 1 | Team | Implemented — cross-browser support with Chrome and Opera feature checks documented in the [Incident Room record](docs/architecture/incident-room-acceptance.md), and Chrome, Edge and Opera [local HTTPS checks](docs/development/local-https.md). |
| IV.10 — Modules of choice | Infrastructure Intelligence & Graph Analysis Engine | Major | 2 | `tsargsya` — Collector, secure Docker access, Demo Lab and real-data integration; `nagaudey` — topology construction and analysis API; `cafabre` — Graph Engine and algorithms; `prigaudi` — analysis UI | Custom module justification provided below; final demonstration and evaluator acceptance pending. |
| IV.10 — Modules of choice | Infrastructure Automation & Quality Assurance Platform | Major | 2 | `tsargsya` — infrastructure automation, test orchestration, CI and quality gate; all developers — component-level validation | Custom module justification provided below; final demonstration and evaluator acceptance pending. |

### Custom module justification (IV.10)

#### Infrastructure Intelligence & Graph Analysis Engine — Major (2 pts)

- **Why we chose it:** IIP needs to turn real infrastructure dependencies into actionable information for incident analysis, rather than display a static or manually maintained network diagram.
- **Technical challenges:** Discovering Docker/Compose resources through restricted read-only access, normalizing lifecycle events, building a consistent dependency topology with stable node identities, synchronizing snapshots and events, and implementing directional graph traversal and criticality scoring. The Graph Engine uses Python, FastAPI and NetworkX to calculate blast radius, attack paths and critical nodes.
- **Project value:** Users can inspect a live infrastructure topology, evaluate the consequences of a service failure or compromise, and identify critical dependencies before prioritizing incident response. The isolated Demo Lab provides reproducible discovery, failure and recovery scenarios.
- **Why Major:** The combination of discovery, event reconciliation, topology construction and graph algorithms is a substantive product-specific capability with independently testable logic. The claim covers discovery and analysis, not the WebSocket transport or service decomposition already counted under the real-time and microservices modules. Demo Lab is supporting demonstration evidence, not a separate module.

Evidence: [Collector contract](docs/architecture/collector-contract.md), [topology mapping](docs/architecture/topology-mapping.md), [Graph Engine](services/graph-engine/README.md), [analysis API](docs/architecture/analysis-api.md), and [Demo Lab](demo-lab/README.md).

#### Infrastructure Automation & Quality Assurance Platform — Major (2 pts)

- **Why we chose it:** IIP's interconnected services, secrets, certificates and database state make repeatable startup, safe lifecycle operations and reliable regression validation essential.
- **Technical challenges:** Implementing guarded initialization and startup, state-aware readiness checks, controlled recovery after reboot, idempotency verification and benchmarking; designing a custom suite registry and test runner with isolated regression environments; generating a CI component matrix from the same registry; validating structured reports and enforcing an aggregate quality gate.
- **Project value:** Developers and evaluators can use consistent commands to prepare and inspect the runtime, run reproducible component and integration tests, diagnose failures and detect regressions before merging changes.
- **Why Major:** The claim covers the original orchestration, state-aware safeguards, validation, report integrity and regression enforcement logic as a unified engineering platform. It goes beyond basic Docker Compose deployment, ordinary CI configuration, security, monitoring and microservice decomposition. The GitHub Actions workflow performs continuous integration, not automated deployment. No additional credit is claimed for functionality already counted in the standard modules.

Evidence: [initialization reliability](docs/dev-initialize-reliability.md), [reboot recovery](docs/dev-reboot-recovery.md), [startup idempotency](docs/dev-startup-idempotency.md), [benchmarks](tests/benchmarks/README.md), [Unified Test Runner](docs/development/unified-test-runner.md), and [CI pipeline](docs/architecture/ci-pipeline.md).

### Points summary

| Category | Primary pts | Reserve pts | Potential pts |
|---|---:|---:|---:|
| IV.1 — Web | 9 | 1 | 10 |
| IV.2 — Accessibility and Internationalization | 0 | 1 | 1 |
| IV.3 — User Management | 4 | 0 | 4 |
| IV.5 — Cybersecurity | 2 | 0 | 2 |
| IV.7 — DevOps | 4 | 0 | 4 |
| IV.10 — Modules of choice | 0 | 4 | 4 |
| **Total** | **19** | **6** | **25** |

The 25 points represent the potential module inventory, not a grading claim. The maximum credited total remains **19 points**. Reserve modules may be presented for evaluation if their requirements are fully met; custom module credit is conditional on evaluator acceptance without double-counting, and bonus credit requires validation of the mandatory part.

## Individual Contributions

### Tigran — `tsargsya`

**Roles:** Technical Lead / Architect, Product Owner (shared), Project Manager, Developer.

**Technical Contributions:**

- Project-wide architecture, technical decisions, engineering standards, team coordination and cross-component integration.
- Docker infrastructure, Collector, restricted Docker Socket Proxy, live infrastructure discovery and the isolated Demo Lab.
- Nginx, HTTPS, ModSecurity/WAF, HashiCorp Vault and infrastructure security hardening.
- Prometheus monitoring, custom Grafana dashboards and alerting rules.
- Automated infrastructure initialization, lifecycle management, readiness checks, recovery, idempotency verification and benchmarking.
- Standard User Management backend and frontend, direct messaging, advanced search, GitHub OAuth 2.0 and Two-Factor Authentication.
- Live-data integration for the topology, graph analyses, dashboard and Incident Room.
- Unified Test Runner, isolated regression environments, dynamic CI matrix, automated quality gate, demo user data seeding and evaluation tooling.

**Challenges and Solutions:**

- Secured communication between services through restricted network access, TLS and isolated Vault secret delivery.
- Made infrastructure operations and regression validation reproducible through guarded startup, state-aware checks, automated idempotency verification and structured test reports.
- Integrated live backend data into the application interfaces, including synchronization, reconnection, stale-result handling and concurrent updates.

### Nathan — `nagaudey`

**Roles:** Backend Lead, Product Owner (shared), Developer.

**Technical Contributions:**

- NestJS backend architecture, API conventions and error handling.
- Initial authentication, session management and user profile implementation.
- PostgreSQL persistence and initial Prisma database schema.
- Collector integration, dynamic topology construction and infrastructure state management.
- Authenticated Socket.IO gateway and real-time topology broadcasting.
- Graph Engine integration through the backend analyses API.
- Incident lifecycle management, incident APIs, timeline, notes and real-time incident collaboration.
- Backend unit and integration testing, API contracts and technical documentation.

**Challenges and Solutions:**

- Maintained consistent infrastructure state through snapshot and event synchronization, authenticated real-time communication and state resynchronization.
- Prevented conflicting incident updates through optimistic locking and version-controlled requests.
- Ensured reliable graph analysis responses through revision validation and analysis freshness indicators.

### Camille — `cafabre`

**Roles:** Graph Engine Lead, Product Owner (shared), Developer.

**Technical Contributions:**

- Architecture and implementation of the Python/FastAPI Graph Engine.
- Blast Radius, Attack Paths and Critical Nodes algorithms using NetworkX.
- Graph traversal policies, dependency analysis and criticality scoring.
- Graph Engine API contracts, reusable topology fixtures and reference analysis results.
- Containerization, automated testing and initial Graph Engine CI integration.
- Initial React authentication interface and React Flow topology visualization.
- Graph analysis integration guidelines and technical documentation.

**Challenges and Solutions:**

- Handled infrastructure graphs containing different dependency types through analysis-specific edge selection and traversal directions.
- Improved critical-node ranking through weighted betweenness centrality and transitive dependency analysis.
- Validated algorithm behavior using mixed-topology, cyclic and multi-seed test fixtures.

### Pierre-Antoine — `prigaudi`

**Roles:** Frontend Lead, Product Owner (shared), Developer.

**Technical Contributions:**

- React frontend architecture, application layout and navigation.
- Homepage and authentication interface redesign.
- Custom design system, reusable UI components, typography and visual styling.
- Dashboard interface, infrastructure statistics and health visualization.
- Interactive topology visualization, service details and dependency representation.
- Incident list and Incident Room interfaces, including timeline, severity indicators and impact visualization.
- Frontend API client foundations and responsive interface design.

**Challenges and Solutions:**

- Improved interface consistency through reusable components and shared design conventions.
- Simplified complex infrastructure visualization through automatic graph layout, synchronized graph and service-list selection, and touch-friendly interactions.
- Designed integration-ready frontend components with data-driven interfaces and clear separation between presentation and data.
