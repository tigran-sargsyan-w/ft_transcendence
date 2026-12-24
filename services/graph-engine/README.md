# Graph Engine

Stateless Python service for infrastructure graph analysis (blast radius, attack paths, critical nodes).

See `docs/architecture/graph-contract.md`, the Nest/frontend [analyses cheat-sheet](../../docs/architecture/graph-engine-analyses.md), and `docs/adr/0001-python-graph-engine.md`.

## Docker Compose

In the [development stack](../../compose.yml), NestJS calls
`http://graph-engine:8000` over the internal network. The VM does not
publish that port. Use the [application API](../../docs/architecture/analysis-api.md)
for authenticated analysis requests.

From the repository root, use `make health` to check the running stack and
`make test-graph-engine` for isolated tests. Follow the
[maintenance procedure](../../COMMANDS.md#full-development-refresh) for
supported code updates. The stack uses the guarded application lifecycle.

## Local setup (venv)

For standalone fixture work, use Python 3.12 to match the
[service image](Dockerfile). Start a loopback-only process in a separate terminal.

```bash
cd services/graph-engine
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

## Health check

The local URLs in this guide apply only to that standalone process.

```bash
curl http://127.0.0.1:8000/api/v1/health
```

Expected shape:

```json
{
  "data": {
    "status": "ok"
  }
}
```

## Analyze

`POST /api/v1/analyze` validates the graph-contract request.

- `blast_radius` — implemented (reversed walk on `depends_on` + `mounts` + `runs_on`)
- `attack_paths` — implemented (forward walk on `depends_on` + `exposes`)
- `critical_nodes` — implemented (v1 risk-map score: `0.6` betweenness on linked `depends_on` + `0.4` transitive dependents; reasons may include `exposed_to_internet`; no seeds required — see `docs/architecture/graph-contract.md`)

## Fixtures (Nest integration)

Topology snapshots live under `fixtures/`. Golden `/analyze` envelopes (stable examples for Nest) live under `fixtures/golden/`.

| File | Purpose |
|------|---------|
| `fixtures/sample_topology.json` | Small `depends_on`-only demo (README / golden happy paths) |
| `fixtures/mixed_kind_topology.json` | Nest-style ids + all edge kinds (`depends_on`, `connects_to`, `mounts`, `runs_on`, `exposes`) |
| `fixtures/cycle_topology.json` | `depends_on` cycle (a → b → c → a) |
| `fixtures/multi_seed_topology.json` | Two independent chains (useful multi-seed blast/attack) |
| `fixtures/golden/sample_blast_radius.json` | Expected blast response for `sample_topology` + seed `svc_db` |
| `fixtures/golden/sample_attack_paths.json` | Expected attack response for `sample_topology` + seed `svc_api` |
| `fixtures/golden/sample_critical_nodes.json` | Expected critical-nodes response for `sample_topology` |

`analyzedAt` in goldens is fixed (`2026-09-14T10:00:01Z`). Live responses use the current UTC time; compare `results` (and ignore or normalize `analyzedAt`).

Edge directions in `mixed_kind_topology.json` follow `docs/architecture/topology-mapping.md`.  
Useful seeds on that fixture: blast `host:env_local_compose` or `vol:demo_db_data`; attack `ext:internet`.

### Curl against a fixture

From `services/graph-engine` (engine already running on port 8000). Requires `jq`.

Blast radius (`sample_topology`, seed `svc_db`):

```bash
jq -n --slurpfile t fixtures/sample_topology.json \
  '{topology: $t[0], analyses: ["blast_radius"], options: {seedNodeIds: ["svc_db"]}}' \
  | curl -s http://127.0.0.1:8000/api/v1/analyze \
    -H 'Content-Type: application/json' \
    -d @-
```

Attack paths (same topology, seed `svc_api`):

```bash
jq -n --slurpfile t fixtures/sample_topology.json \
  '{topology: $t[0], analyses: ["attack_paths"], options: {seedNodeIds: ["svc_api"]}}' \
  | curl -s http://127.0.0.1:8000/api/v1/analyze \
    -H 'Content-Type: application/json' \
    -d @-
```

Critical nodes (no seeds):

```bash
jq -n --slurpfile t fixtures/sample_topology.json \
  '{topology: $t[0], analyses: ["critical_nodes"]}' \
  | curl -s http://127.0.0.1:8000/api/v1/analyze \
    -H 'Content-Type: application/json' \
    -d @-
```

Mixed-kind / multi-seed examples (same pattern, change fixture and seeds):

```bash
# multi-seed blast: db + redis
jq -n --slurpfile t fixtures/multi_seed_topology.json \
  '{topology: $t[0], analyses: ["blast_radius"], options: {seedNodeIds: ["svc:demo:db", "svc:demo:redis"]}}' \
  | curl -s http://127.0.0.1:8000/api/v1/analyze \
    -H 'Content-Type: application/json' \
    -d @-
```

### Pytest

From `services/graph-engine`:

```bash
python3.12 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
PYTHONPATH=. python -m pytest -q
```

`tests/test_golden.py` locks the three sample goldens. The Graph Engine profile in Unified CI runs the same suite.
