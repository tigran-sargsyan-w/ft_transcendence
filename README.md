*This project has been created as part of the 42 curriculum by tsargsya, nagaudey, prigaudi, cafabre.*

# IIP

### Infrastructure intelligence / real-time incident platform

## Description

IIP watches a Docker-based infrastructure, maintains a live service topology, streams updates in real time, supports incident response, and runs graph analyses (blast radius, attack paths, critical nodes).

**Key features:** live topology · real-time updates · incident room · graph analyses · authenticated multi-user access · hardened HTTPS edge (WAF) · Vault-backed secrets · monitoring (Prometheus / Grafana).

Deep specs live under [`docs/`](docs/). This README is the entry point for evaluation and day-to-day setup.

## Team Information

All four members are **Developers**. On a 4-person team, PO / PM / Tech Lead are shared rather than full-time titles: we use them to cover product decisions, coordination, and technical direction, while day-to-day work follows technical ownership (see [`docs/team/responsibility-matrix.md`](docs/team/responsibility-matrix.md)).

| Login | Name | Role(s) | Responsibilities |
|-------|------|---------|------------------|
| `tsargsya` | Tigran | **PO**, **PM**, Developer | Product vision and priorities; facilitates planning and unblocks the team; security / infra / DevOps (Collector, Nginx + WAF, Vault, monitoring, guarded startup) |
| `nagaudey` | Nathan | **PO**, Developer | Shares product calls with Tigran; NestJS backend, auth/sessions, realtime topology, analyses gateway, incidents |
| `cafabre` | Camille | **PM**, Developer | Helps track progress and sync; Graph Engine (blast radius, attack paths, critical nodes), analysis contracts, FE wiring for analyses |
| `prigaudi` | Pierre-Antoine | **Tech Lead**, Developer | Frontend architecture and review bar; React UI (dashboard, topology, user flows), design system consistency |

## Project Management

- **Task tracking:** GitHub Issues and the GitHub Project board (one issue ≈ one vertical; branches named from the issue).
- **Code review:** pull requests with at least one teammate review on important changes.
- **Communication:** Discord for day-to-day sync; occasional in-person sessions at school (especially at kickoff, when Pierre-Antoine joined, and near the end / integration).
- **Cadence:** no fixed weekly meeting slot — short Discord check-ins most of the time, roughly every 3–4 days, plus ad-hoc pings when blocked.

Work is split by ownership in the responsibility matrix: infra (Tigran), Nest/realtime (Nathan), Graph Engine (Camille), frontend app (Pierre-Antoine), with explicit hand-offs at the Nest ↔ engine and Nest ↔ UI boundaries.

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

## Modules

Subject v21.2: **Major = 2 pts**, **Minor = 1 pt**. Minimum to pass modules: **14**. Extra modules beyond 14 count as bonus (cap **+5** → **19** max counted).

### Claimed for evaluation (18 pts)

| Module (subject) | Type | Pts | Lead(s) | How it shows up in IIP |
|------------------|------|-----|---------|-------------------------|
| Framework frontend + backend | Major | 2 | `prigaudi`, `nagaudey`, `cafabre` | React + NestJS; early FE shell / React Flow topology foundation (`cafabre`), app UI scale-up (`prigaudi`), Nest API (`nagaudey`) |
| Real-time features | Major | 2 | `nagaudey` (+ `tsargsya` edge) | Socket.IO topology / live updates through Nginx |
| User interaction | Major | 2 | `nagaudey`, `prigaudi` | Friends, profiles, direct messaging |
| Standard user management | Major | 2 | `nagaudey`, `prigaudi` | Profile, avatar, friends, online status |
| WAF/ModSecurity + HashiCorp Vault | Major | 2 | `tsargsya` | Hardened Nginx CRS + Vault Agent secrets |
| Monitoring (Prometheus + Grafana) | Major | 2 | `tsargsya` | Metrics + custom Grafana dashboards |
| Backend as microservices | Major | 2 | `tsargsya`, `nagaudey`, `cafabre` | Isolated services: Collector/proxy (`tsargsya`), Nest (`nagaudey`), Graph Engine (`cafabre`) |
| ORM | Minor | 1 | `nagaudey` | Prisma + PostgreSQL |
| Advanced search | Minor | 1 | `nagaudey`, `prigaudi` | User search: filters, sort, pagination |
| OAuth 2.0 | Minor | 1 | `nagaudey` | Remote auth (e.g. GitHub) on top of email/password |
| Two-Factor Authentication | Minor | 1 | `nagaudey` | Complete 2FA for users |

**Subtotal: 7×Major + 4×Minor = 18** (14 mandatory module pts covered + 4 bonus headroom).

### Modules of choice (extra headroom)

| Module | Type | Pts | Lead(s) | Justification |
|--------|------|-----|---------|---------------|
| Custom **Graph Analysis Engine** | Major | 2 | `cafabre` (+ `nagaudey` Nest gateway, `prigaudi` UI) | Dedicated Python/FastAPI/NetworkX service: blast radius, attack paths, critical nodes; contract, fixtures, CI; Nest analyses API + topology UI wiring. Central to IIP, not a listed subject module. |
| Custom **Live Infrastructure Discovery** | Major | 2 | `tsargsya` | Docker Socket Proxy + Collector, normalized events, live topology feed into Nest. Independent infra vertical beyond “just Docker Compose”. |

### Further modules (implemented; not in the primary tally above)

| Module | Type | Pts | Lead(s) | Notes |
|--------|------|-----|---------|--------|
| Custom design system | Minor | 1 | `prigaudi` | Reusable Tailwind / shadcn components, palette and typography |
| Real-time collaborative features | Minor | 1 | `nagaudey`, `prigaudi` | Incident room: shared state, live timeline and notes |
| Additional browser support | Minor | 1 | Team | Chrome is required; Firefox / Safari / Edge validation documented for evaluation |

Primary claim for grading: **18 pts** (+ custom majors above as modules of choice). Extra rows are complete enough to present if the evaluation goes beyond that set.

## Features List

| Feature | Who | What it does |
|---------|-----|----------------|
| Auth (register / login / logout / session) | `nagaudey`, `prigaudi` (+ early UI `cafabre`) | Email/password sessions; Privacy & Terms pages |
| OAuth & 2FA | `nagaudey` | Remote login and two-factor protection |
| User profiles, avatars, friends, presence | `nagaudey`, `prigaudi` | Standard user management + online status |
| Direct messaging | `nagaudey`, `prigaudi` | Private chat between users |
| Advanced user search | `nagaudey`, `prigaudi` | Filters, sorting, pagination |
| Live infrastructure topology | `tsargsya`, `nagaudey`, `prigaudi`, `cafabre` | Collector → Nest graph → React Flow UI |
| Graph analyses | `cafabre`, `nagaudey`, `prigaudi` | Blast radius, attack paths, critical nodes via Nest |
| Dashboard | `prigaudi`, `nagaudey` | KPIs / incidents overview on real data |
| Incident room | `nagaudey`, `prigaudi` | Incidents, timeline, notes, live updates |
| Hardened HTTPS edge + secrets | `tsargsya` | Nginx, WAF/CRS, Vault Agent delivery |
| Monitoring | `tsargsya` | Prometheus metrics + Grafana dashboards |
| Guarded one-command runtime | `tsargsya` | `make initialize` / `make up` on Ubuntu VM |

## Individual Contributions

- **`tsargsya` (Tigran)** — Infra and security vertical: Collector, Docker proxy, Nginx/HTTPS/WAF, Vault, monitoring, guarded startup/`make` tooling; shared PO/PM coordination.
- **`nagaudey` (Nathan)** — NestJS backend: auth/sessions, OAuth/2FA, topology construction, Socket.IO, analyses gateway, incidents APIs, user/friends/messaging backends; shared PO.
- **`cafabre` (Camille)** — Graph Engine (FastAPI/NetworkX): blast radius, attack paths, critical nodes, contracts/fixtures/CI; early FE auth/React Flow bootstrap and analyses wiring; shared PM.
- **`prigaudi` (Pierre-Antoine)** — Frontend Tech Lead: React app (dashboard, topology, incidents, social UI), design-system consistency, integration of Nest realtime and analysis results.

## Database Schema

PostgreSQL via Prisma. Source of truth: [`backend/prisma/schema.prisma`](backend/prisma/schema.prisma).  
Live Docker topology is **not** persisted here — Nest keeps it in memory from the Collector and feeds the Graph Engine over HTTP.

```mermaid
erDiagram
  direction LR

  User {
    string id PK
    string email
    string displayName
  }

  User ||--o{ Session : has
  User ||--o{ OAuthIdentity : links
  User ||--o| TwoFactorCredential : enables
  User ||--o| UserAvatar : has
  User ||--o{ Friendship : pairs
  User ||--o{ DirectMessage : sends
  User ||--o{ Incident : creates
  User ||--o{ IncidentEvent : acts

  TwoFactorCredential ||--o{ TwoFactorRecoveryCode : has
  Incident ||--o{ IncidentEvent : timeline
  User ||--o{ Incident : commands

  Session {
    string id PK
    string userId FK
  }
  OAuthIdentity {
    string id PK
    string userId FK
  }
  TwoFactorCredential {
    string id PK
    string userId FK
  }
  TwoFactorRecoveryCode {
    string selector PK
    string credentialId FK
  }
  UserAvatar {
    string userId PK
  }
  Friendship {
    string id PK
    string status
  }
  DirectMessage {
    string id PK
    string senderId FK
  }
  Incident {
    string id PK
    string status
    int version
  }
  IncidentEvent {
    string id PK
    string incidentId FK
    string type
  }
```

| Area | Tables | Notes |
|------|--------|--------|
| Auth | `users`, `sessions`, `oauth_identities`, `two_factor_*` | Opaque session cookie; OAuth + 2FA optional |
| Social | `friendships`, `direct_messages`, `user_avatars` | Pair-ordered friendships; DM history |
| Incidents | `incidents`, `incident_events` | Optimistic locking (`version`); append-only timeline |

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

AI assistants were used to speed up the comprehension of new concepts, languages and other team member's code as well as drafting (docs, boilerplate, refactors) and to explore APIs/errors.  
All generated output was **reviewed, tested, and adapted** by the team member who owned that area.

## Automated regression testing

Run `make test` for the supported isolated automated regression, or
`make test-plan` to inspect the suite inventory. `make test-live` checks the
existing deployed runtime; it does not deploy the current checkout.
See [Unified Test Runner](docs/development/unified-test-runner.md) for scope,
prerequisites, report locations and safety boundaries.

GitHub Actions runs the same source suites in parallel component profiles.
The required `Unified / quality gate` validates the complete regression before
merging. See [CI pipeline](docs/architecture/ci-pipeline.md) for the workflow,
report artifacts and troubleshooting.

## Operational monitoring

Prometheus collects real Collector and monitoring pipeline metrics.
Grafana provides two provisioned custom dashboards, historical
metrics and visibility into alert states.

- Grafana: the configured application origin followed by `/grafana/`.
- [Monitoring architecture, operations and evaluation](docs/dev-monitoring.md)

Monitoring is included in the guarded startup and recovery workflow.
See the [Prometheus readiness policy](docs/dev-prometheus-readiness.md) for bounded checks and failure diagnostics.

## Development startup (Ubuntu VM)

On an **already initialized, unsealed** development VM, run **one command** from the repository root:

```sh
make up
# Equivalent: ./scripts/bootstrap.sh --start
```

The guarded entry point verifies the existing Vault-backed stack and starts only known, trusted stopped containers. It does not initialize Vault, create database credentials, run Prisma migrations or recreate persistent volumes. Open the URL printed by `python3 -m scripts.dev.configuration origin` in the browser configured for that VM.

Public defaults are tracked in [`config/.env.example`](config/.env.example); the active public configuration is the Git-ignored `config/.env`. No root `.env` is required. Runtime secrets remain in Vault and protected bootstrap state. On a new installation, `make initialize` creates the missing local file from the validated template. Existing settings are never overwritten automatically. **Upgrading from the old configuration layout?** Follow the [configuration migration guide](docs/development/env-configuration.md) before updating the checkout. Configuration changes require a reviewed runtime cutover; `make up` does not recreate existing containers.

For a new Ubuntu development VM, clone the repository, ensure Git and
GNU Make are available, then run **one guarded first-install command**:

```sh
make initialize
```

It prepares missing system/Docker prerequisites and required images, then
runs the guarded host, Vault, database, application and monitoring stages.
No bootstrap approval prompts are required on supported native Ubuntu Linux;
normal sudo authentication may still be necessary. Docker group membership
may be configured automatically; log out and back in if instructed. Interactive
terminals show live stage progress; CI and redirected logs are plain text.

Do not use `sudo make initialize`. Existing installations and upgrades
require separate review; see [localhost cutover](docs/development/localhost-cutover.md) for the original hostname; initial setup is not a replacement for recovery.

After reboot, single-node Vault using Shamir 2-of-3 normally needs **manual unseal**; run `make recover` from a real terminal, and enter two distinct shares into the hidden Vault CLI prompts. Never provide shares in command arguments, Git, chat, screenshots or logs. This is development-only operator-assisted recovery, **not unattended Auto Unseal**.

Vault Web UI is [optional and on-demand](docs/dev-vault-ui-on-demand.md): `make vault-ui-enable`, `make vault-ui-disable`, `make vault-ui-status`.

Prisma Studio is an [optional, on-demand development database UI](docs/dev-prisma-ui-on-demand.md): `make prisma-ui-enable`, `make prisma-ui-disable`, `make prisma-ui-status`. It uses local HTTPS (default `https://localhost:5555/`).

Useful commands: `make health` (read-only health/diagnostics), `make check-all` (read-only readiness), `make plan` (resource inventory), `make acceptance` (three non-destructive repeated-start checks on an already healthy VM). Do not use raw `docker compose up`, `make down` or `make clean` to troubleshoot the trusted runtime.

**New to the project?** [Team quick start — Vault](docs/dev-team-quickstart.md) (short version) · [Developer commands](COMMANDS.md) (command reference).

**Operator documentation:** [Development onboarding and operational commands](docs/dev-getting-started.md). For details see [reboot recovery](docs/dev-reboot-recovery.md), [health report](docs/dev-health-report.md), [idempotency acceptance](docs/dev-startup-idempotency.md), and [final acceptance checklist](docs/dev-final-acceptance.md).

For user-interaction demonstrations, use [demo user data seeding](docs/dev-demo-user-seeding.md): `make demo-seed` and `make demo-seed-status`. The dataset is created explicitly over the local HTTPS application API, independently of Demo Lab.
