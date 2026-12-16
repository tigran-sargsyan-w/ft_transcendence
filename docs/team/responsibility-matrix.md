# Responsibility Matrix

## Purpose

This document defines the current ownership boundaries for the **Infrastructure Intelligence / Real-Time Incident Platform**.

The goal is to make responsibilities explicit, reduce duplicated work, clarify cross-team dependencies, and make it easier to plan tasks with deadlines so that one person's work does not block another person's progress.


---

## Product Direction

The project combines four main engineering areas:

- **Cybersecurity / DevOps / Infrastructure**
- **Backend / Real-Time / Distributed Systems**
- **Algorithms / Graph Engine**
- **Frontend application**

The platform should connect to an infrastructure such as Docker, discover services and dependencies, maintain a live topology, stream infrastructure events, detect incidents and security risks, analyze blast radius and attack paths, and support real-time incident response workflows.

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
| Platform / microservices architecture | Infrastructure/service boundary design | **Shared / Lead focus** |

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

## Explicitly outside Tigran's primary ownership

The following are not Tigran's main responsibility unless explicitly reassigned later:

- application-level login/logout/session logic
- JWT/session implementation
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
| Prisma migration deploy | Ensure migrations are applied when required | **Primary** |
| API response conventions | Global exception filter / interceptor / API format | **Primary** |
| Socket.IO gateway | Backend real-time gateway | **Primary** |
| WebSocket auth handshake | Authentication at Socket.IO/Nest level | **Primary** |
| Real-time event ingestion | Consume infrastructure events and distribute updates | **Primary** |
| State synchronization | Maintain consistent live application state | **Primary** |
| Reconnect / recovery | Restore correct client state after reconnect | **Primary** |
| Event ordering | Prevent stale or out-of-order realtime state | **Primary** |
| Topology construction | Convert normalized infrastructure events into nodes/edges | **Primary** |
| Incident response room | Realtime coordination, timeline, runbooks and collaboration backend | **Primary** |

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

Nathan owns topology construction; Camille's Python service should remain analysis-focused.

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

## Security Risk Map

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
Risk-map / topology visualization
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
| Infrastructure incident event | **Tigran / Nathan interface** |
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
| Infrastructure events feeding timeline | **Tigran** |

---

# 5. Still open / lightly owned

Most product surfaces now have a primary owner. What remains is either out of scope for the claimed modules, future work, or intentionally shared.

| Area | Current status | Notes |
|---|---|---|
| Organization / Workspace system | **Unassigned / Future** | Not part of the current claimed module set |
| RBAC / Advanced Permissions | **Unassigned / Future** | Not claimed as a Major permissions module |
| User profile backend | **Nathan** (API) · **Pierre-Antoine** (UI) | Delivered in user-management track |
| Chat / Friends / User Interactions | **Nathan** (API/realtime) · **Pierre-Antoine** (UI) | Delivered |
| Incident Replay | **Unassigned / Future** | Nice-to-have beyond current incident room |
| Replay event storage | **Unassigned / Future** | Tied to replay |
| Incident detection engine | **Unassigned / Future** | Manual / demo-driven incidents today |
| Event correlation / root cause | **Unassigned / Future** | Could extend graph/analysis work |
| Metrics / monitoring | **Tigran** | Prometheus + Grafana delivered |
| Shared contracts | **Shared** | Docs + TypeScript types owned per surface (Nest / FE) |
| CI/CD | **Tigran** (pipeline) · **Shared** quality gate | GitHub Actions / unified tests |
| Cross-service integration testing | **Shared** | Collector ↔ Nest, Nest ↔ Graph Engine, WAF ↔ Socket.IO |
| Notifications | **Unassigned / Future** | Possible bonus |
| Domain DB models | **Nathan** (Prisma domains in use) | Incidents, users, sessions, etc. |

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
     ├──────────────→ Socket.IO → Frontend
     │
     └──────────────→ Camille Graph Engine
                           ↓
                    analysis results
                           ↓
                        Nathan
                           ↓
                        Frontend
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

5. **Do not over-expand the POC.**  
   The current goal is to prove the core end-to-end flow first, then harden and extend it.

6. **Unassigned work should stay visibly unassigned until the team agrees.**  
   Do not silently assume ownership based only on technical proximity.

7. **Revisit this document when ownership shifts again.**  
   Prefer coherent verticals (infra / backend / graph engine / frontend) over scattering the same surface across everyone.

---

# 9. Current High-Level Team Split

```text
TIGRAN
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
├── CI / guarded startup
└── platform architecture

NATHAN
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
Graph Engine & Analyses
│
├── Python graph engine
├── blast radius
├── attack paths
├── critical nodes
├── analysis contracts
└── analyses FE wiring (shared with Pierre-Antoine)

PIERRE-ANTOINE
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
