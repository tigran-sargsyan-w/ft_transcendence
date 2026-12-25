# ft_transcendence

![Status: completed](https://img.shields.io/badge/status-completed-238636)
![42 Lyon](https://img.shields.io/badge/42-Lyon-161b22)
![Score: 125/100](https://img.shields.io/badge/score-125%2F100-0969da)
[![Team: 4 developers](https://img.shields.io/badge/team-4%20developers-545d68)](#team)
[![Unified CI on main](https://github.com/tigran-sargsyan-w/ft_transcendence/actions/workflows/unified-ci.yml/badge.svg?branch=main&event=push)](https://github.com/tigran-sargsyan-w/ft_transcendence/actions/workflows/unified-ci.yml)

**Infrastructure Intelligence Platform (IIP)** maps Docker services in real time, shows which ones depend on each other and gives the team a shared room to manage incidents.

> **When a database goes down, which services should you check first?**
>
> In the [Demo Lab](#demo-lab), a database outage can turn all three services red. The graph shows how the failure reaches each one.

<p align="center">
  <a href="docs/demo/01-topology.png"><img src="docs/demo/01-topology.png" alt="The service graph shows health and dependencies across the local Docker environment." width="1000"></a>
  <br><em>The service graph shows health and dependencies across the local Docker environment.</em>
</p>

[Run the demo](#demo-lab) · [Architecture](#architecture) · [Quick start](#instructions) · [Team](#team) · [Documentation](docs/README.md) · [Original 42 submission](README_Subject.md)

<a id="highlights"></a>
## Engineering highlights

| Feature | What you can verify |
| --- | --- |
| [Live discovery](#discovery) | Recreate a container and watch the service keep its identity as Docker assigns a new container ID. |
| [Impact analysis](#analysis) | Select `db` to find `api` one hop away and `web` two hops away. Compare that prediction with live health checks. |
| [Incident response](#incidents) | Assign a commander, record the suspected origin and follow the team's decisions in a shared timeline. |
| [Monitoring](#monitoring) | Compare a Docker health change with the time a Prometheus alert fires and clears in Grafana. |
| [Security](#security) | Follow Docker reads through a restricted proxy and credentials from Vault Agents to the services that need them. |
| [Operations](#operator-tools) | Start and stop local HTTPS access to Vault UI and Prisma Studio independently. |
| [Testing](#testing) | [2,400+ automated tests across 26 suites](https://github.com/tigran-sargsyan-w/ft_transcendence/actions/runs/51688415244) in a single run on `main`. |

<details>
<summary>Contents</summary>

- **Product** · [Overview](#overview) · [Platform tour](#showcase) · [Graph analysis](#analysis) · [Incident Room](#incidents) · [Profiles and messaging](#people)
- **Engineering** · [Architecture](#architecture) · [Stack](#stack) · [Team](#team) · [Discovery](#discovery) · [Security](#security) · [Lessons](#lessons)
- **Run locally** · [Getting started](#instructions) · [GitHub OAuth](#github-oauth-setup) · [Demo Lab](#demo-lab) · [Operator tools](#operator-tools) · [Monitoring](#monitoring)
- **Reference** · [Testing and CI](#testing) · [Repository layout](#layout) · [Documentation](#documentation)

</details>

<a id="overview"></a>
## 📝 Overview

The [Demo Lab](#demo-lab) runs three disposable HTTP services on a separate network. The web service depends on the API, which depends on a mock database. All three share **one Docker Engine** with IIP. You can fail the mock database without touching the application's PostgreSQL instance.

The graph answers two different questions. **What is unhealthy right now?** The Collector reports what Docker has observed. **What could this failure affect?** The Graph Engine follows dependencies, even while downstream checks are still green. An operator decides when to open an incident and when to resolve it.

[Trace a database failure from Docker to the Incident Room](docs/README.md#trace-a-database-failure)

<a id="architecture"></a>
## 🏗️ Architecture

The browser uses one HTTPS origin. Nginx routes application traffic to NestJS and dashboard requests under `/grafana/` to Grafana. NestJS keeps the live graph in memory, sends a snapshot to the stateless Graph Engine for each analysis and stores incident history in PostgreSQL.

```mermaid
flowchart TD
    UI["Browser · React"] <-->|HTTPS and Socket.IO| Edge["Nginx · ModSecurity"]
    Edge <--> API["NestJS API and realtime gateway"]
    Edge --> Grafana["Grafana"]
    Vault["HashiCorp Vault via agents"] -.->|Secrets| API
    Vault -.->|Secrets| Grafana
    API -->|Prisma| DB["PostgreSQL"]
    API -->|Snapshot| Engine["Python Graph Engine"]
    API -->|Snapshots and events| Collector["Docker Collector"]
    Grafana -->|Queries| Prom["Prometheus"]
    Prom -->|Scrapes metrics| Collector
    Collector -->|Restricted reads| Proxy["Docker socket proxy"]
    Proxy --> Host["Local Docker Engine"]
```

The Collector reads Docker through a restricted proxy. Prometheus scrapes the Collector independently of the browser's live connection. [Vault Agents](docs/architecture/vault-secret-delivery.md) deliver credentials to the backend and Grafana.

<a id="stack"></a>
## 🧰 Technology stack

| Layer | Tools | Responsibility |
| --- | --- | --- |
| Browser | React 19, TypeScript, Vite, Tailwind CSS, React Flow | Interactive graph, dashboard, incident rooms and user workflows |
| Application | NestJS, Socket.IO | HTTP API, authenticated connections, event streams and topology state |
| Discovery | TypeScript Collector, Docker Engine API | Normalized container snapshots and lifecycle events |
| Analysis | Python, FastAPI, NetworkX | Dependency traversal, path scoring and criticality ranking |
| Persistence | PostgreSQL, Prisma | Accounts, sessions, friendships, messages, incidents and their timelines |
| Edge and secrets | Nginx, ModSecurity, OWASP CRS, HashiCorp Vault | HTTPS routing, request filtering and scoped secret delivery |
| Monitoring | Prometheus, Grafana | Time series, alert rules and two provisioned dashboards |
| Development | Docker Compose, GNU Make, Python, GitHub Actions | Provisioning, recovery, isolated regression suites and CI |

<a id="team"></a>
## 🤝 Team and contributions

We completed IIP in **December 2026** as our final Common Core project at **42 Lyon**. All four developers shared product ownership, tracked work in GitHub Issues and Projects and reviewed changes through pull requests.

| Developer | Role | Main contributions |
| --- | --- | --- |
| [**Tigran**](https://github.com/tigran-sargsyan-w) · `tsargsya` | Technical Lead, Architect and Project Manager | Cross-team integration, Docker Collector, deployment and recovery, Vault, WAF, monitoring, CI, Demo Lab, GitHub OAuth, 2FA, user features and messaging |
| [**Nathan**](https://github.com/nagaudey) · `nagaudey` | Backend Lead | NestJS architecture, authentication and sessions, live topology, analysis gateway, incident lifecycle and user services |
| [**Camille**](https://github.com/cafabre) · `cafabre` | Graph Engine Lead | Graph model and algorithms, analysis contracts, initial visualization and integration of analysis results |
| [**Pierre-Antoine**](https://github.com/System71) · `prigaudi` | Frontend Lead | React architecture, design system, dashboard, topology, analysis and incident interfaces |

[Responsibility matrix](docs/team/responsibility-matrix.md) · [Detailed contributions](README_Subject.md#individual-contributions)

<a id="showcase"></a>
## 🖥️ Platform tour

### From sign-in to the dashboard

Sign in with a local account or GitHub. The dashboard combines active incidents, service health, critical nodes and online friends. Open Topology to investigate a service, or go straight to an existing incident.

<p align="center">
  <a href="docs/demo/02-dashboard.png"><img src="docs/demo/02-dashboard.png" alt="The dashboard puts active incidents alongside current service health." width="1000"></a>
  <br><em>The dashboard puts active incidents alongside current service health.</em>
</p>

<details>
<summary>Sign-in and account security</summary>

<p align="center">
  <a href="docs/demo/03-login.png"><img src="docs/demo/03-login.png" alt="The home page offers local sign-in and GitHub authentication." width="1000"></a>
  <br><em>The home page offers local sign-in and GitHub authentication.</em>
</p>

<p align="center">
  <a href="docs/demo/04-account.png"><img src="docs/demo/04-account.png" alt="Profile settings let users manage GitHub linking and two-factor authentication." width="1000"></a>
  <br><em>Profile settings let users manage GitHub linking and two-factor authentication.</em>
</p>

</details>

### From a service to its dependencies

Select `api` in the graph. The selected node shows its Compose project, service identity, image and connections. An outgoing dependency points to `db`. An incoming dependency comes from `web`.

<p align="center">
  <a href="docs/demo/05-selected-node.png"><img src="docs/demo/05-selected-node.png" alt="The API sits between its caller and its database." width="1000"></a>
  <br><em>The API sits between its caller and its database.</em>
</p>

<details>
<summary>Full infrastructure view</summary>

<p align="center">
  <a href="docs/demo/06-infrastructure.png"><img src="docs/demo/06-infrastructure.png" alt="The full graph also represents the host, networks, named volumes and external exposure where applicable." width="1000"></a>
  <br><em>The full graph also represents the host, networks, named volumes and external exposure where applicable.</em>
</p>

</details>

<a id="analysis"></a>
## 🧠 Graph analysis

The browser requests an analysis through NestJS. The backend attaches a snapshot of the current topology and sends it to the stateless Python Graph Engine. Each answer carries the revision it describes. If the graph changes while a request is running, the UI hides outdated findings until a fresh result is available.

| Question | Analysis | How it works |
| --- | --- | --- |
| What could fail if this node stops? | **Blast radius** | Walks dependency, mount and host relationships in reverse to find dependents. |
| What can this starting node reach? | **Attack paths** | Follows exposure and dependency edges forward within depth and path limits. |
| Which nodes deserve attention first? | **Critical nodes** | Combines betweenness centrality (60%) with transitive dependents (40%). No starting node is required. |

<p align="center">
  <a href="docs/demo/07-blast-radius.png"><img src="docs/demo/07-blast-radius.png" alt="Starting at the database reveals both direct and indirect dependents." width="1000"></a>
  <br><em>Starting at the database reveals both direct and indirect dependents.</em>
</p>

<details>
<summary>Compare forward paths and criticality rankings</summary>

<p align="center">
  <a href="docs/demo/08-paths.png"><img src="docs/demo/08-paths.png" alt="Forward paths describe possible routes through the model. A path alone does not establish exploitability." width="1000"></a>
  <br><em>Forward paths describe possible routes through the model. A path alone does not establish exploitability.</em>
</p>

<p align="center">
  <a href="docs/demo/09-critical.png"><img src="docs/demo/09-critical.png" alt="The ranking covers the current environment, including services outside the lab." width="1000"></a>
  <br><em>The ranking covers the current environment, including services outside the lab.</em>
</p>

</details>

[Analysis API](docs/architecture/analysis-api.md) · [Graph contract](docs/architecture/graph-contract.md) · [Graph Engine implementation](services/graph-engine/)

<a id="incidents"></a>
## 🚨 Incident Room

An incident starts with a human decision. In **Incidents**, create *Demo Lab database unavailable*, choose a severity and select the lab `db` as the origin. Open the room and run **Blast radius** from the Impact card.

<p align="center">
  <a href="docs/demo/10-impact.png"><img src="docs/demo/10-impact.png" alt="The room keeps the recorded origin separate from services that could be affected now." width="1000"></a>
  <br><em>The room keeps the recorded origin separate from services that could be affected now.</em>
</p>

<details>
<summary>Follow an incident from creation to resolution</summary>

<p align="center">
  <a href="docs/demo/11-create-incident.png"><img src="docs/demo/11-create-incident.png" alt="The operator records a suspected origin when opening the incident." width="1000"></a>
  <br><em>The operator records a suspected origin when opening the incident.</em>
</p>

<p align="center">
  <a href="docs/demo/12-timeline.png"><img src="docs/demo/12-timeline.png" alt="The timeline records who changed the incident and what the team observed." width="1000"></a>
  <br><em>The timeline records who changed the incident and what the team observed.</em>
</p>

<p align="center">
  <a href="docs/demo/13-resolution.png"><img src="docs/demo/13-resolution.png" alt="Restoring a service and closing an incident are separate actions." width="1000"></a>
  <br><em>Restoring a service and closing an incident are separate actions.</em>
</p>

</details>

PostgreSQL stores the origin IDs, opening topology epoch and revision, incident changes and notes. The Impact card recomputes against the **current** graph. The timeline preserves the response history without storing a complete historical graph. [Incident design decision](docs/adr/0004-incident-events-and-topology-history.md)

<a id="people"></a>
## 👥 Profiles and messaging

Operators can edit profiles, upload avatars, search the user directory, manage friend requests and see presence. Accepted friends can exchange private messages. Incident notes stay in the shared room so the next commander can follow the investigation.

<details>
<summary>Populate the local directory and walk through a conversation</summary>

On an initialized, healthy development VM, these commands create synthetic accounts, avatars, relationships and messages, then verify the dataset. This writes to the local application database independently of the infrastructure lab. Decline any offer to print credentials while capturing output.

```bash
make demo-seed
make demo-seed-status
```

<p align="center">
  <a href="docs/demo/14-seed.png"><img src="docs/demo/14-seed.png" alt="The seed tool verifies synthetic users, friendships and messages through the application API." width="1000"></a>
  <br><em>The seed tool verifies synthetic users, friendships and messages through the application API.</em>
</p>

<p align="center">
  <a href="docs/demo/15-friends.png"><img src="docs/demo/15-friends.png" alt="Directory search supports server-side filtering, ordering and pagination." width="1000"></a>
  <br><em>Directory search supports server-side filtering, ordering and pagination.</em>
</p>

<p align="center">
  <a href="docs/demo/16-profile.png"><img src="docs/demo/16-profile.png" alt="A public profile connects the directory to a private conversation." width="1000"></a>
  <br><em>A public profile connects the directory to a private conversation.</em>
</p>

<p align="center">
  <a href="docs/demo/17-messages.png"><img src="docs/demo/17-messages.png" alt="Friends can continue an existing conversation across sessions." width="1000"></a>
  <br><em>Friends can continue an existing conversation across sessions.</em>
</p>

[Demo data guide](docs/dev-demo-user-seeding.md) · [Directory search](docs/architecture/advanced-search.md) · [Messaging](docs/architecture/direct-messaging-v1.md)

</details>

<a id="discovery"></a>
## 📡 Discovery and real-time updates

1. **Observe.** The Collector reads the Docker Engine through a restricted proxy. It exposes a snapshot and a numbered event stream to NestJS.
2. **Model.** Nest groups containers by Compose project and service. Recreating the lab API changes its container ID while keeping the logical node `svc:ft-demo-lab:api`.
3. **Synchronize.** An authenticated client receives a snapshot followed by incremental updates over Socket.IO. Epoch and revision numbers let it detect gaps and resynchronize.
4. **Analyze.** A user requests an analysis over HTTP. The response goes to that user, while other clients keep receiving shared topology changes.

[Collector contract](docs/architecture/collector-contract.md) · [Topology mapping](docs/architecture/topology-mapping.md) · [Real-time protocol](docs/architecture/realtime-topology.md)

<a id="security"></a>
## 🛡️ Security

| Boundary | Implementation |
| --- | --- |
| Browser to edge | Local HTTPS, Nginx and ModSecurity with OWASP Core Rule Set. Socket.IO supports both WebSocket and HTTP long polling. |
| Identity | Server-side sessions, GitHub OAuth account linking and optional TOTP with recovery codes. The database stores session token hashes. |
| Services to secrets | Vault AppRole policies and Vault Agents scope access to credentials. Public endpoint settings live separately in `config/.env`. |
| Collector to host | A restricted socket proxy mediates Docker access. The Collector has no direct Docker socket mount. |
| Administrative access | Separate loopback gateways for Vault UI and Prisma Studio, explicitly enabled by an operator. |

[OAuth setup](docs/architecture/github-oauth.md) · [Two-factor authentication](docs/architecture/two-factor-authentication.md) · [Vault delivery](docs/architecture/vault-secret-delivery.md) · [Nginx routing](docs/architecture/nginx-routing.md)

<a id="instructions"></a>
## 🚀 Getting started

Use a **native Ubuntu 26.04 amd64 VM** with a local Docker Engine. Start with Git, GNU Make, Python 3, internet access and an ordinary user with sudo access. Open Chrome inside the VM. The default endpoints listen on loopback.

### First installation

```bash
git clone https://github.com/tigran-sargsyan-w/ft_transcendence.git
cd ft_transcendence
```

<a id="github-oauth-setup"></a>

**Choose how to sign in before initialization.** Email and password work with the default configuration. For GitHub sign-in, expand the setup guide before running `make initialize`.

<details>
<summary>Configure GitHub OAuth (optional)</summary>

**Local sign-in only.** The [template](config/.env.example) leaves `GITHUB_CLIENT_ID=` empty. On a new VM, initialization creates `config/.env` from the template if needed and skips the GitHub secret prompt.

**Sign in with GitHub on a new VM**

1. Prepare the ignored local configuration from the repository root. This helper preserves an existing valid file.

   ```bash
   python3 -B -c 'from scripts.dev.configuration import prepare_local; prepare_local()'
   python3 -m scripts.dev.configuration origin
   ```

2. Open [GitHub Developer settings → OAuth Apps](https://github.com/settings/developers), choose **New OAuth App** and [register the application](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app). Use the values below for the default VM. If you customize the domain or HTTPS port in `config/.env`, rerun the origin command and use its output in both URLs. Keep the callback path unchanged.

   | GitHub field | Default VM value |
   | --- | --- |
   | Application name | `IIP Local Development` |
   | Homepage URL | `https://localhost:8443` |
   | Authorization callback URL | `https://localhost:8443/api/v1/auth/oauth/github/callback` |

3. Copy the app's **Client ID**. Edit the existing line in `config/.env`, replacing the entire placeholder, including the angle brackets, with that ID. Leave the tracked `config/.env.example` unchanged.

   ```dotenv
   GITHUB_CLIENT_ID=<YOUR_GITHUB_CLIENT_ID>
   ```

4. Run `python3 -m scripts.dev.configuration` to validate the public settings. Generate a **Client Secret** for the same OAuth App and keep it private. During initialization, paste it only at the `GitHub Client Secret (input hidden):` prompt. Vault stores it. Keep it out of both dotenv files, command arguments, screenshots and Git.

> **Already initialized?** Updating the template leaves your local `config/.env` and Vault record intact. Keep the existing ID if sign-in works. Enabling OAuth later, switching apps or rotating a secret requires a [reviewed deployment update](docs/architecture/github-oauth.md#existing-deployment-upgrade). Editing the ID alone can break readiness checks. Do not reset Vault or rerun initialization to switch apps.

</details>

### Initialize the stack

Run this **only on a new VM**. Start from the repository root as the ordinary user, without `sudo make`.

```bash
make initialize
```

The workflow installs missing prerequisites, prepares TLS trust, provisions Vault and PostgreSQL, applies migrations and starts the application and monitoring. If Docker group membership changes, sign out, sign in again and resume initialization. Back up the Vault recovery material securely outside the VM. Recovery requires two distinct shares out of three.

<details>
<summary>First installation and readiness checks</summary>

<p align="center">
  <a href="docs/demo/18-initialize.png"><img src="docs/demo/18-initialize.png" alt="The first run prepares the local environment and starts the application." width="1000"></a>
  <br><em>The first run prepares the local environment and starts the application.</em>
</p>

</details>

### Verify and open the application

```bash
make health
make check-all
python3 -m scripts.dev.configuration origin
```

Open the printed HTTPS origin in Chrome, normally `https://localhost:8443`. Register a test account or sign in. Visit `/topology` to confirm that the browser receives live data.

If you configured GitHub, sign out and test GitHub sign-in from the home page. Complete any two-factor challenge and confirm you reach `/dashboard`. If your GitHub email already belongs to a local account, sign in with your password first and connect GitHub under **Profile → Sign-in methods**.

<details>
<summary>Show the readiness report</summary>

<p align="center">
  <a href="docs/demo/19-health.png"><img src="docs/demo/19-health.png" alt="Readiness checks identify failing dependencies before a browser session starts." width="1000"></a>
  <br><em>Readiness checks identify failing dependencies before a browser session starts.</em>
</p>

</details>

<details>
<summary>Daily startup, reboot recovery and maintenance</summary>

| Situation | Command | What it does |
| --- | --- | --- |
| Existing unsealed installation | `make` or `make up` | Verifies and resumes trusted containers with no rebuild or migration. |
| Sealed Vault after reboot | `make recover` | Requests two shares interactively and resumes the existing stack. |
| Inspect existing resources | `make plan` | Reports current inventory and pending setup without changing state. |
| Check repeated startup | `make acceptance` | Runs three guarded starts on an already healthy installation. |
| Apply supported code changes | `make refresh` | Rebuilds and recreates services with downtime. Review [maintenance instructions](COMMANDS.md) and backups first. |

<p align="center">
  <a href="docs/demo/20-startup.png"><img src="docs/demo/20-startup.png" alt="Daily startup reuses the existing deployment and data." width="1000"></a>
  <br><em>Daily startup reuses the existing deployment and data.</em>
</p>

<p align="center">
  <a href="docs/demo/21-plan.png"><img src="docs/demo/21-plan.png" alt="The plan shows what already exists before the operator changes anything." width="1000"></a>
  <br><em>The plan shows what already exists before the operator changes anything.</em>
</p>

For a failed check, start with [health diagnostics](docs/dev-health-report.md) and [reboot recovery](docs/dev-reboot-recovery.md). Avoid raw Compose lifecycle commands and reinitialization as repair steps.

</details>

<a id="demo-lab"></a>
## 🧪 Demo Lab

The lab runs disposable HTTP services in the `ft-demo-lab` Compose project. The mock `db` service simulates a database dependency. **Only use the lab commands below for failure demonstrations.** Keep the application, PostgreSQL, Vault and the Collector running.

### 1. Establish a healthy baseline

```bash
make demo-up
make demo-status
```

Open `/topology` and locate the three lab services. The graph also includes other workloads on this Docker Engine.

<details>
<summary>Show the healthy lab in the terminal</summary>

<p align="center">
  <a href="docs/demo/22-baseline.png"><img src="docs/demo/22-baseline.png" alt="The lab starts with three healthy services in a separate Compose project." width="1000"></a>
  <br><em>The lab starts with three healthy services in a separate Compose project.</em>
</p>

</details>

### 2. Follow a database failure

```bash
make demo-fail SERVICE=db
make demo-status
```

The mock database now returns HTTP 503 on its health endpoint. The API checks the database, and the web service checks the API. Wait for Docker health checks and the Collector to catch up, then repeat `make demo-status`. Leave the failure active while inspecting the graph, [opening an incident](#incidents) and [watching the alert](#monitoring).

<p align="center">
  <a href="docs/demo/23-failure-cli.png"><img src="docs/demo/23-failure-cli.png" alt="The mock database failure propagates through the lab's own health checks." width="1000"></a>
  <br><em>The mock database failure propagates through the lab's own health checks.</em>
</p>

<p align="center">
  <a href="docs/demo/24-failure-graph.png"><img src="docs/demo/24-failure-graph.png" alt="The browser receives status changes through the live topology stream." width="1000"></a>
  <br><em>The browser receives status changes through the live topology stream.</em>
</p>

### 3. Recover and verify

```bash
make demo-recover SERVICE=db
make demo-status
```

Wait for the services to recover. Verify the dashboard and graph, then record a note and resolve the incident. A service can remain in the blast radius of `db` even when all health checks are green. Its dependency still exists.

<p align="center">
  <a href="docs/demo/25-recovery.png"><img src="docs/demo/25-recovery.png" alt="Recovery clears the simulated fault while preserving the dependency graph." width="1000"></a>
  <br><em>Recovery clears the simulated fault while preserving the dependency graph.</em>
</p>

<details>
<summary>Live terminal observer, dynamic discovery and container replacement</summary>

For the optional terminal observer, install Node.js 22 and the backend dependencies as described in the [lab guide](demo-lab/README.md). Run `make demo-watch` in a second terminal and authenticate with a test account. Use `make demo-watch-plain` for topology events alone.

<p align="center">
  <a href="docs/demo/26-watch.png"><img src="docs/demo/26-watch.png" alt="The authenticated observer follows the same environment as the browser." width="1000"></a>
  <br><em>The authenticated observer follows the same environment as the browser.</em>
</p>

Add the optional worker, inspect its edge to `api`, then remove it.

```bash
make demo-add-worker
make demo-status
```

<p align="center">
  <a href="docs/demo/27-worker.png"><img src="docs/demo/27-worker.png" alt="The Collector discovers the additional worker without restarting IIP." width="1000"></a>
  <br><em>The Collector discovers the additional worker without restarting IIP.</em>
</p>

```bash
make demo-remove-worker
make demo-recreate SERVICE=api
make demo-status
```

<p align="center">
  <a href="docs/demo/28-recreate.png"><img src="docs/demo/28-recreate.png" alt="Container replacement preserves the service identity used by the graph." width="1000"></a>
  <br><em>Container replacement preserves the service identity used by the graph.</em>
</p>

For a hard stop, use `make demo-stop SERVICE=api` followed by `make demo-start SERVICE=api`. Run `make demo-reset` to restore the baseline before repeating a scenario.

</details>

### 4. Remove the disposable workload

```bash
make demo-down
make health
```

This removes the lab containers and network. The application remains available, along with incident records and any synthetic users created separately.

[All lab scenarios and limitations](demo-lab/README.md)

<a id="operator-tools"></a>
## 🔧 Operator tools

These optional interfaces run on the trusted development VM. Use the URL printed by each command, keep the ports local and close the gateways after use with `make vault-ui-disable` or `make prisma-ui-disable`.

### Vault Web UI

```bash
make vault-ui-enable
make vault-ui-status
```

The enable command opens a local HAProxy gateway to the existing Vault server. Open the printed address in a separate operator browser profile. The default is `https://localhost:8200/ui/`.

<p align="center">
  <a href="docs/demo/29-vault-enable.png"><img src="docs/demo/29-vault-enable.png" alt="The operator enables browser access to the existing Vault instance." width="1000"></a>
  <br><em>The operator enables browser access to the existing Vault instance.</em>
</p>

<p align="center">
  <a href="docs/demo/30-vault-browser.png"><img src="docs/demo/30-vault-browser.png" alt="The local HTTPS gateway leads to Vault's own authentication screen." width="1000"></a>
  <br><em>The local HTTPS gateway leads to Vault's own authentication screen.</em>
</p>

<details>
<summary>Close the Vault gateway and verify the core services</summary>

```bash
make vault-ui-disable
make vault-ui-status
make health
```

<p align="center">
  <a href="docs/demo/31-vault-disable.png"><img src="docs/demo/31-vault-disable.png" alt="Closing the gateway leaves Vault and its consumers running." width="1000"></a>
  <br><em>Closing the gateway leaves Vault and its consumers running.</em>
</p>

</details>

[Vault gateway lifecycle](docs/dev-vault-ui-on-demand.md)

### Prisma Studio

The backend and its Vault Agent must be healthy. Prisma Studio **can modify database records** and has no separate application login. Never forward the port. Use synthetic data for demonstrations.

```bash
make prisma-ui-enable
make prisma-ui-status
```

Open the printed URL, normally `https://localhost:5555/`. Studio has its own readiness check and stays outside the normal stack health report.

<p align="center">
  <a href="docs/demo/32-prisma-enable.png"><img src="docs/demo/32-prisma-enable.png" alt="The command starts Prisma Studio and its dedicated HTTPS gateway." width="1000"></a>
  <br><em>The command starts Prisma Studio and its dedicated HTTPS gateway.</em>
</p>

<p align="center">
  <a href="docs/demo/33-prisma-browser.png"><img src="docs/demo/33-prisma-browser.png" alt="Studio exposes the application data model to the local operator." width="1000"></a>
  <br><em>Studio exposes the application data model to the local operator.</em>
</p>

<details>
<summary>Stop Studio and check its final state</summary>

```bash
make prisma-ui-disable
make prisma-ui-status
```

<p align="center">
  <a href="docs/demo/34-prisma-disable.png"><img src="docs/demo/34-prisma-disable.png" alt="The shutdown stops both Studio and its gateway while retaining their containers." width="1000"></a>
  <br><em>The shutdown stops both Studio and its gateway while retaining their containers.</em>
</p>

</details>

[Prisma Studio lifecycle](docs/dev-prisma-ui-on-demand.md) · [Prisma schema](backend/prisma/schema.prisma) · [Entity relationship diagram](README_Subject.md#database-schema)

<a id="monitoring"></a>
## 📊 Monitoring and alerts

Open `/grafana/` on the application origin with an authorized operator account. Prometheus evaluates the rules and Grafana displays the results in two provisioned dashboards.

**Demo Lab - Service Availability** tracks the lab's health history and alert lifecycle. During the database failure, keep the fault active for at least one minute plus scrape and evaluation time. Watch `DemoLabServiceNotHealthy` progress from pending to firing. Recover the lab and keep the same time range visible to see the alert clear.

<p align="center">
  <a href="docs/demo/35-grafana-lab.png"><img src="docs/demo/35-grafana-lab.png" alt="Service health history and alert state show the duration of the failure." width="1000"></a>
  <br><em>Service health history and alert state show the duration of the failure.</em>
</p>

<details>
<summary>Check the monitoring pipeline independently</summary>

```bash
./scripts/bootstrap.sh --check-prometheus
./scripts/bootstrap.sh --check-grafana-https
```

<p align="center">
  <a href="docs/demo/36-monitoring-cli.png"><img src="docs/demo/36-monitoring-cli.png" alt="The checks verify Prometheus and the HTTPS path to Grafana." width="1000"></a>
  <br><em>The checks verify Prometheus and the HTTPS path to Grafana.</em>
</p>

**Monitoring Pipeline - Operational Health** tracks scrape success, duration, sample volume and active time series. If the Collector scrape fails, `CollectorMetricsUnavailable` distinguishes missing telemetry from a lab outage.

<p align="center">
  <a href="docs/demo/37-grafana-pipeline.png"><img src="docs/demo/37-grafana-pipeline.png" alt="A healthy scrape during the incident confirms that monitoring kept receiving data." width="1000"></a>
  <br><em>A healthy scrape during the incident confirms that monitoring kept receiving data.</em>
</p>

</details>

[Monitoring setup, dashboards and rules](docs/dev-monitoring.md)

<a id="testing"></a>
## ✅ Testing and continuous integration

The same runner drives local checks and the [GitHub Actions matrix](https://github.com/tigran-sargsyan-w/ft_transcendence/actions/workflows/unified-ci.yml). In the [verified run on `a478d02`](https://github.com/tigran-sargsyan-w/ft_transcendence/actions/runs/51688415244), **2,457 tests passed across 26 suites**, with no failures or skips. **Unified / quality gate** combines the job reports.

Source tests use isolated resources. CI does not deploy the application. Run `make test-live` separately to check the health and readiness of an existing deployment. It does not compare the running images with the checked-out commit.

<p align="center">
  <a href="docs/demo/40-ci.png"><img src="docs/demo/40-ci.png" alt="The quality gate collects the outcome of the parallel jobs." width="1000"></a>
  <br><em>The quality gate collects the outcome of the parallel jobs.</em>
</p>

| Command | Scope |
| --- | --- |
| `make test-plan` | List suites and exclusions without executing them. |
| `make test-quick` | Run a shorter selection of source checks. |
| `make test` | Run the full source and integration suite, including isolated dependencies. |
| `make test-live` | Verify an existing local runtime. |
| `make test-full` | Run live checks after the full source suite succeeds. |

<details>
<summary>Component checks, local reports and GitHub Actions</summary>

| Area | Targets |
| --- | --- |
| Application | `make test-frontend` · `make test-backend` · `make test-e2e` |
| Discovery and analysis | `make test-collector` · `make test-graph-engine` |
| Infrastructure | `make test-infra` · `make test-acl` · `make test-monitoring` |
| Demo Lab | `make test-demo` |

<p align="center">
  <a href="docs/demo/38-test-plan.png"><img src="docs/demo/38-test-plan.png" alt="The plan explains what will run before the first suite starts." width="1000"></a>
  <br><em>The plan explains what will run before the first suite starts.</em>
</p>

<p align="center">
  <a href="docs/demo/39-test-report.png"><img src="docs/demo/39-test-report.png" alt="The local report groups results by component." width="1000"></a>
  <br><em>The local report groups results by component.</em>
</p>

</details>

[Test prerequisites and reports](docs/development/unified-test-runner.md) · [CI design](docs/architecture/ci-pipeline.md) · [Workflow](.github/workflows/unified-ci.yml)

<a id="layout"></a>
## 📂 Repository layout

| Path | Contents |
| --- | --- |
| [`frontend/`](frontend/) | React pages, graph rendering and real-time client state |
| [`backend/`](backend/) | NestJS modules, Socket.IO gateways, Prisma schema and migrations |
| [`services/collector/`](services/collector/) | Docker discovery and event normalization |
| [`services/graph-engine/`](services/graph-engine/) | Python analyses, fixtures and tests |
| [`infra/`](infra/) · [`compose.yml`](compose.yml) | Local infrastructure, edge services and monitoring |
| [`config/`](config/) · [`scripts/`](scripts/) · [`Makefile`](Makefile) | Public defaults, lifecycle commands and test orchestration |
| [`demo-lab/`](demo-lab/) · [`tests/`](tests/) | Disposable workloads and validation tools |
| [`docs/`](docs/) | Architecture, decisions, operations and team documentation |

<a id="lessons"></a>
## 🧠 Engineering lessons

- **Choose an identity that survives replacement.** A container ID changes on recreation. Using the Compose project and service lets an incident keep pointing at the logical service.
- **Attach a revision to analysis results.** A graph can change while an HTTP request is in flight. Comparing revisions prevents an old answer from being drawn on a new graph.
- **Keep three timelines distinct.** Docker reports service health, Prometheus evaluates an alert over a time window, and a person resolves an incident. Those transitions rarely happen at the same instant.
- **Separate startup from recovery.** Resuming trusted resources, unsealing Vault and provisioning a new VM require different actions. The operator chooses the command that matches the state of the VM.

<a id="documentation"></a>
## 📖 Documentation

[**Browse the documentation**](docs/README.md) or [trace a database failure](docs/README.md#trace-a-database-failure) from a Docker event to a shared incident.

- [Command reference](COMMANDS.md) and [developer onboarding](docs/dev-getting-started.md)
- [Architecture documents](docs/architecture/) and [decision records](docs/adr/)
- [Demo Lab scenarios](demo-lab/README.md) and [synthetic user data](docs/dev-demo-user-seeding.md)
- [Original 42 submission README](README_Subject.md) with the evaluation modules, database diagram and team breakdown
- [Screenshot checklist](docs/demo/README.md) with filenames and capture instructions
