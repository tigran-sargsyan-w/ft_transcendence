# Nginx routing on the development VM

Open the HTTPS origin printed by `python3 -m scripts.dev.configuration origin`.
With the [default settings](../../config/.env.example), the browser uses
`https://localhost:8443`. Requests to `http://localhost:8080` receive a
`308` redirect to HTTPS with the path and query preserved.

## Routes

The [application stack](../../compose.yml) publishes only the Nginx HTTP
and HTTPS ports on `127.0.0.1`. The [Nginx template](../../infra/nginx/default.conf.template)
uses Docker DNS to reach internal services. ModSecurity runs with the
[OWASP Core Rule Set](../development/waf-modsecurity.md).

| Browser path | Destination | Behavior |
|---|---|---|
| `/` and frontend routes | `frontend:5173` | React application, assets and Vite HMR |
| `/api/` | `backend:3000` | NestJS receives the original path including `/api/v1/` |
| `/api/v1/users/me/avatar` | `backend:3000` | Exact route allows a 2304 KiB multipart body. Nest limits the image to 2 MiB. |
| `/socket.io/` | `backend:3000` | Socket.IO polling and WebSocket upgrade |
| `/grafana` | `/grafana/` | Redirect to the trailing slash with the query preserved |
| `/grafana/` | `grafana:3000` | [Monitoring dashboards](../dev-monitoring.md) |
| `/healthz` | Nginx | Local gateway response only. Use `/api/v1/health` for backend health. |

The browser has no direct route to the Docker proxy, Collector, Graph Engine,
Prometheus or PostgreSQL. [Vault UI](../dev-vault-ui-on-demand.md) and
[Prisma Studio](../dev-prisma-ui-on-demand.md) use separate opt-in gateways.

## Verification

On an [initialized development VM](../dev-getting-started.md), run these
read-only checks from the repository root.

```bash
make health
./scripts/bootstrap.sh --check-nginx
./scripts/bootstrap.sh --check-grafana-https
```

For a browser check, sign in at the printed origin and open `/topology`.
Inspect the Socket.IO connection and confirm that the graph receives a snapshot.
See the [realtime protocol](./realtime-topology.md) for subsequent updates.
