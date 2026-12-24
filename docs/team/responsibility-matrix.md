# Responsibility Matrix

## Purpose

This document defines the current ownership boundaries for the **Infrastructure Intelligence / Real-Time Incident Platform**.

Ownership identifies who coordinates changes and reviews interfaces. Several
people contributed across those boundaries. See the [individual contributions](../../README_Subject.md#individual-contributions)
for the delivered work and the [CI pipeline](../architecture/ci-pipeline.md)
for automated checks. Deployment remains an operator action.

---

## Product Direction

The project combines four main engineering areas:

- **Cybersecurity / DevOps / Infrastructure**
- **Backend / Real-Time / Distributed Systems**
- **Algorithms / Graph Engine**
- **Frontend application**

The platform discovers Docker services and dependencies, maintains a live topology, streams infrastructure observations, analyzes blast radius, attack paths and critical nodes, and supports real-time collaboration on manually created incidents. Automatic incident creation, incident replay and root-cause correlation are not part of the current implementation.

---

## Team roles and governance

The team follows the role definitions in the 42 subject. Product ownership is shared by all four developers; product vision, priorities, backlog and scope are decided collectively, with each member contributing their domain expertise.

| Member | Assigned roles | Scope |
|---|---|---|
| Tigran (`tsargsya`) | **Technical Lead / Architect**, **Product Owner (shared)**, **Project Manager**, Developer | Coordinates project-wide architecture, stack, engineering standards, critical integration decisions, planning, deadlines and blockers; leads infrastructure, security and DevOps |
| Nathan (`nagaudey`) | **Backend Lead**, **Product Owner (shared)**, Developer | Leads application backend, APIs, persistence and real-time systems |
| Camille (`cafabre`) | **Graph Engine Lead**, **Product Owner (shared)**, Developer | Leads graph-analysis service, algorithms and analysis contracts |
| Pierre-Antoine (`prigaudi`) | **Frontend Lead**, **Product Owner (shared)**, Developer | Leads frontend architecture, UI/UX and application integration |

Tigran coordinates project-wide technical direction and project management with the domain leads. Each domain lead is accountable for the implementation and technical decisions in their area; changes to cross-domain contracts, priorities or ownership are discussed and agreed by the affected members. All developers participate in implementation, testing, documentation and peer reviews.

---

## Ownership Legend

| Status | Meaning |
|---|---|
| **Primary** | Main owner of the subsystem and implementation decisions |
| **Shared** | Responsibility is intentionally split between multiple members |
| **Interface** | Depends on or integrates with another member's subsystem |
| **Unassigned** | Required or planned work without a confirmed owner yet |
| **Future** | Useful feature, but not currently part of the immediate implementation scope |

---

# 1. Tigran — Security, Infrastructure & DevSecOps

## Primary ownership

| Area | Responsibility | Status |
|---|---|---|
| Docker Collector | Read Docker state/events and expose normalized infrastructure events | **Primary** |
| Docker access strategy | Secure access to Docker API/socket | **Primary** |
| Read-only socket proxy | Prefer least-privilege access instead of raw `docker.sock` mounting | **Primary** |
| Collector infrastructure | Containerization, runtime wiring, networking and service isolation | **Primary** |
| Nginx | Reverse proxy and infrastructure-facing HTTP entry point | **Primary** |
| HTTPS / proxy layer | Infrastructure-side HTTPS routing and proxy configuration | **Primary** |
| ModSecurity / WAF | WAF setup, CRS rules, tuning and security hardening | **Primary** |
| WAF + WebSocket compatibility | Nginx/ModSecurity side of WebSocket and Socket.IO long-polling validation | **Primary** |
| Vault / secret delivery | HashiCorp Vault integration and secret delivery strategy | **Primary** |
| Vault Agent | Inject secrets into files/config without coupling the app directly to Vault SDK | **Primary** |
| Container hardening | Least privilege, isolation and infrastructure security controls | **Primary** |
| Network hardening | Service/network boundaries and infrastructure exposure | **Primary** |
| Platform / microservices architecture | Project-wide architecture, stack, service boundaries, integration standards and critical technical reviews, coordinated with domain leads | **Primary (Technical Lead / Architect)** |
| Project management | Planning, task coordination, progress, deadlines, risks and blockers | **Primary (Project Manager)** |
| Guarded runtime and deployment | Host setup, first installation, safe start/recovery, refresh and health tooling | **Primary** |
| Database operational deployment | Vault-backed PostgreSQL provisioning, restricted DB roles and guarded deployment of approved migrations | **Primary / shared migration interface with Nathan** |
| Monitoring and observability | Prometheus metrics, Grafana dashboards, alerting rules and secured access | **Primary** |
| CI and unified test runner | GitHub Actions, common regression orchestration and quality gate; component test ownership remains with domain leads | **Primary / shared quality gate** |
| Demo tooling | Isolated Demo Lab and user-interaction demo seeding for evaluation | **Primary** |

## Shared interfaces

### With Nathan

```text
Docker
  ↓
Tigran: Collector
  ↓
Normalized infrastructure events
  ↓
HTTP / JSON
  ↓
Nathan: NestJS backend
```

```text
Browser
  ↓
HTTPS
  ↓
Tigran: Nginx + ModSecurity
  ↓
Nathan: NestJS + Socket.IO
```

```text
Vault / Vault Agent
  ↓
Tigran: secret delivery path + format
  ↓
Nathan: application reads provided secret
```

### With Camille

```text
Docker infrastructure
  ↓
Collector / backend topology data
  ↓
Camille: graph analysis
```

## Explicitly outside Tigran's primary implementation ownership

Project-wide technical leadership does not replace domain ownership. The following implementations remain owned by their respective domain leads unless explicitly reassigned:

- application-level login/logout/session logic
- application session-token implementation
- current-user endpoint
- NestJS Socket.IO gateway internals
- graph algorithms
- blast-radius implementation
- attack-path graph traversal
- frontend graph rendering (Pierre-Antoine)
- user/profile UI (Pierre-Antoine)

---

# 2. Nathan — Application Backend & Real-Time Systems

## Primary ownership

| Area | Responsibility | Status |
|---|---|---|
| Main NestJS backend | Application backend and orchestration | **Primary** |
| Application authentication | Login/logout/session/current-user flow | **Primary** |
| Credential verification | Password verification and application auth logic | **Primary** |
| Prisma runtime integration | Application-side DB integration | **Primary** |
| Prisma schema and migrations | Application data model and migration design; guarded runtime deployment and database grants coordinated with Tigran | **Primary / shared deployment interface** |
| API response conventions | Global exception filter / interceptor / API format | **Primary** |
| Socket.IO gateway | Backend real-time gateway | **Primary** |
| WebSocket auth handshake | Authentication at Socket.IO/Nest level | **Primary** |
| Real-time event ingestion | Consume infrastructure events and distribute updates | **Primary** |
| State synchronization | Maintain consistent live application state | **Primary** |
| Reconnect / recovery | Restore correct client state after reconnect | **Primary** |
| Event ordering | Prevent stale or out-of-order realtime state | **Primary** |
| Topology construction | Convert normalized infrastructure events into nodes/edges | **Primary** |
| Incident response room | Manual incident creation, state, timeline, notes, versioned updates and real-time coordination | **Primary** |
| OAuth 2.0 and 2FA | Application-side GitHub OAuth and two-factor authentication workflows | **Primary** |
| User management and social APIs | Profiles, avatars, friends, presence, direct messaging and advanced user search | **Primary** |
| Graph analyses gateway | Validate requests, call Graph Engine and deliver results through Nest APIs | **Primary** |

## Shared interfaces

### With Tigran

- consumes normalized collector events
- defines collector event needs together with Tigran
- owns Nest/Socket.IO side of the WAF + WebSocket spike
- consumes secrets delivered by Tigran's Vault infrastructure

### With Camille

```text
Normalized infrastructure state
  ↓
Nathan: topology nodes/edges
  ↓
HTTP / JSON
  ↓
Camille: graph engine
  ↓
analysis results
  ↓
Nathan: backend orchestration / realtime delivery
```

Nathan owns topology construction; Camille's Python service remains analysis-focused.

### With Pierre-Antoine

- agree REST and Socket.IO contracts for application screens, auth, topology, analysis results, user interactions and incidents
- coordinate frontend integration, error handling and multi-client behavior

---

# 3. Camille — Graph Engine & Analyses

## Primary ownership

| Area | Responsibility | Status |
|---|---|---|
| Python graph engine | Separate analysis microservice | **Primary** |
| FastAPI / NetworkX service | Graph-analysis service implementation | **Primary** |
| Blast-radius algorithm | Graph-based incident impact calculation | **Primary** |
| Attack-path analysis | Graph traversal / attack-path calculations | **Primary** |
| Critical-node analysis | Ranking / detection of critical infrastructure nodes | **Primary** |
| Graph-analysis contracts | Analysis input/output structures together with backend | **Shared / Lead focus** |
| Analyses FE wiring | Client/UI hooks that call Nest analyses and show results | **Shared with Pierre-Antoine** |
| Graph Engine quality | Algorithm tests, fixtures and service-level regression checks | **Primary** |

## Shared interfaces

### With Nathan

- Nathan provides topology nodes/edges
- Camille's engine consumes topology snapshots via Nest
- graph engine returns analysis results
- Nathan handles backend orchestration / analyses API and realtime delivery
- reconnect/state recovery remains backend-owned

### With Pierre-Antoine

- Pierre-Antoine owns the React application shell and topology UI
- Camille owns analysis behaviour and helps wire analyses into the UI

### With Tigran

- security/infrastructure facts originate from the infrastructure side
- graph algorithms can use this information for risk/attack-path analysis

---

# 3b. Pierre-Antoine — Frontend application

## Primary ownership

| Area | Responsibility | Status |
|---|---|---|
| React frontend | Main frontend implementation | **Primary** |
| React + TypeScript + Vite | Frontend framework/tooling | **Primary** |
| Tailwind / shadcn UI | Frontend styling/component layer | **Primary** |
| React Flow | Interactive infrastructure topology visualization | **Primary** |
| Graph visualization | Nodes, edges, statuses, overlays | **Primary** |
| Auth / profile / social UI | User-facing screens (auth, profile, friends, messaging, etc.) | **Primary frontend side** |
| Dashboard & incident UI | Application pages consuming Nest APIs | **Primary** |

## Shared interfaces

### With Nathan

- consumes REST + Socket.IO from Nest
- auth session cookie and realtime subscribe flows

### With Camille

- displays analysis results; Camille leads Graph Engine behaviour

---

# 4. Cross-Team Features

Some features intentionally span multiple domains and should not be treated as belonging entirely to one person.

## Topology risk and graph analysis

| Part | Owner |
|---|---|
| Infrastructure/security facts | **Tigran** |
| Topology representation and backend delivery | **Nathan** |
| Attack-path / graph analysis | **Camille** |
| Frontend visualization | **Pierre-Antoine** (analyses wiring **shared with Camille**) |
| Realtime updates | **Nathan** |

Conceptual flow:

```text
Tigran
Infrastructure / security findings
        ↓
Nathan
Topology + backend state
        ↓
Camille
Attack-path / risk analysis
        ↓
Nathan
Realtime result delivery
        ↓
Pierre-Antoine (+ Camille for analyses)
Topology visualization and analysis overlays
```

---

## Live Infrastructure Graph

| Part | Owner |
|---|---|
| Docker discovery | **Tigran** |
| Infrastructure events | **Tigran** |
| Event ingestion | **Nathan** |
| Topology node/edge construction | **Nathan** |
| Realtime synchronization | **Nathan** |
| React Flow visualization | **Pierre-Antoine** |

---

## Incident Summary & Blast Radius

| Part | Owner |
|---|---|
| Infrastructure topology / failure observations | **Tigran (Collector) / Nathan (topology)** |
| Incident state/orchestration | **Nathan** |
| Blast-radius computation | **Camille** |
| Result delivery | **Nathan** |
| Visualization | **Pierre-Antoine** (analyses wiring **shared with Camille**) |

---

## Incident Response Room

| Part | Owner |
|---|---|
| Realtime backend | **Nathan** |
| Timeline/event synchronization | **Nathan** |
| Collaboration state | **Nathan** |
| Frontend UI | **Pierre-Antoine** |
| Infrastructure observations used to assess incident | **Tigran** (Collector) · **Nathan** (topology) |

Incidents are created manually. Infrastructure/topology updates do not automatically create incident timeline entries; timeline events come from supported incident actions and notes.

---

# 5. Future scope and shared responsibilities

Implemented capabilities are assigned in the domain ownership tables above. The items below are either outside the current claimed module scope, future work, or intentionally shared.

| Area | Current status | Notes |
|---|---|---|
| Organization / Workspace system | **Unassigned / Future** | Not part of the current claimed module set |
| RBAC / Advanced Permissions | **Unassigned / Future** | Not claimed as a Major permissions module |
| Incident Replay | **Unassigned / Future** | Nice-to-have beyond current incident room |
| Replay event storage | **Unassigned / Future** | Tied to replay |
| Incident detection engine | **Unassigned / Future** | Manual / demo-driven incidents today |
| Event correlation / root cause | **Unassigned / Future** | Could extend graph/analysis work |
| Shared product ownership | **All four members** | Product vision, backlog, priorities and scope |
| Shared contracts | **Shared** | REST, Socket.IO and graph-analysis contracts owned by the relevant domain leads |
| CI quality gate | **Shared** | Tigran owns pipeline orchestration; each domain lead owns relevant component checks |
| Cross-service integration testing | **Shared** | Collector ↔ Nest, Nest ↔ Graph Engine, WAF ↔ Socket.IO |
| Notifications | **Unassigned / Future** | Possible bonus |

---

# 6. Dependency Map

The main engineering dependency chain currently looks like this:

```text
Tigran
Docker Collector
     ↓
normalized infrastructure events
     ↓
Nathan
NestJS ingestion + topology state
     ↓
     ├──────────────→ Socket.IO → Pierre-Antoine / Frontend
     │
     └──────────────→ Camille Graph Engine
                           ↓
                    analysis results
                           ↓
                        Nathan
                           ↓
                        Pierre-Antoine / Frontend
```

Infrastructure entry path:

```text
Browser
  ↓
HTTPS
  ↓
Tigran
Nginx + ModSecurity
  ↓
Nathan
NestJS / Socket.IO
```

Secret delivery path:

```text
Vault
  ↓
Tigran
Vault Agent / secret delivery
  ↓
Application containers
  ↓
Nathan backend consumes secret
```

---

# 7. Task Planning Rules

To avoid blocking each other, each member should maintain a small task list with:

- task
- owner
- dependency
- expected output / contract
- deadline
- blocking status

Recommended format:

| Task | Owner | Depends on | Deliverable | Deadline | Status |
|---|---|---|---|---|---|
| Example: collector event contract review | Tigran + Nathan | Draft event schema | Agreed JSON contract | TBD | Todo |
| Example: Docker collector POC | Tigran | Event contract | Container lifecycle events sent to Nest | TBD | Todo |
| Example: topology builder POC | Nathan | Collector event format | Nodes/edges snapshot | TBD | Todo |
| Example: graph engine integration | Camille | Topology snapshot contract | Blast-radius result | TBD | Todo |

The important rule is:

> If Task B depends on Task A, the owner of Task A should expose the smallest usable contract/output as early as possible so the owner of Task B can continue without waiting for the entire subsystem to be finished.

---

# 8. Ownership Principles

1. **Primary ownership does not mean working alone.**  
   It means one person is responsible for driving the subsystem and keeping its decisions coherent.

2. **Interfaces are shared decisions.**  
   Contracts between Collector ↔ Nest, Nest ↔ Graph Engine, and Nginx/WAF ↔ Socket.IO must be agreed by both sides.

3. **Avoid duplicated ownership.**  
   For example, application auth belongs to Nathan while infrastructure security belongs to Tigran.

4. **Keep the Python graph engine analysis-only.**  
   Topology state construction remains in the backend; the graph engine consumes topology snapshots and returns analysis.

5. **Protect the agreed project and evaluation scope.**  
   Prioritize complete, verifiable features and claimed modules; agree product scope changes collectively before extending the project.

6. **Unassigned work should stay visibly unassigned until the team agrees.**  
   Do not silently assume ownership based only on technical proximity.

7. **Keep project-wide and domain responsibilities distinct.**  
   The Technical Lead / Architect coordinates project-wide decisions with domain leads; the Project Manager coordinates delivery, and the shared Product Owners decide product priorities together.

8. **Revisit this document when ownership shifts again.**  
   Prefer coherent verticals (infra / backend / graph engine / frontend) over scattering the same surface across everyone.

---

# 9. Current High-Level Team Split

```text
ALL FOUR MEMBERS
Shared Product Ownership / Developers

TIGRAN
Technical Lead / Architect · Project Manager
Security / Infrastructure / DevSecOps
│
├── Docker Collector
├── Docker access security
├── Nginx
├── ModSecurity / WAF
├── WAF + WebSocket infra side
├── Vault / secrets
├── monitoring (Prometheus / Grafana)
├── container/network hardening
├── CI / guarded startup / demo tooling
├── project-wide architecture / technical integration
└── planning / coordination / blockers

NATHAN
Backend Lead · Shared Product Owner
Application Backend / Real-Time Systems
│
├── NestJS backend
├── application auth
├── login / logout / session / current user
├── Prisma application integration
├── API conventions
├── Socket.IO
├── topology construction
├── realtime synchronization
├── reconnect / recovery
├── analyses API gateway
├── user management / friends / messaging APIs
└── incident response backend

CAMILLE
Graph Engine Lead · Shared Product Owner
Graph Engine & Analyses
│
├── Python graph engine
├── blast radius
├── attack paths
├── critical nodes
├── analysis contracts
└── analyses FE wiring (shared with Pierre-Antoine)

PIERRE-ANTOINE
Frontend Lead · Shared Product Owner
Frontend application
│
├── React frontend
├── React Flow / topology UI
├── dashboard / incidents UI
├── auth / profile / social UI
└── design system consistency

FUTURE / OUT OF CURRENT CLAIMED SCOPE
│
├── Organizations / workspaces
├── RBAC (advanced permissions module)
├── incident replay / auto detection
└── notifications
```

---

## Next Review

This matrix should be reviewed again:

- before claiming new modules that need a new owner split;
- before implementing Incident Replay;
- whenever ownership changes significantly.
