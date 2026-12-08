# Backend End-to-End Testing

Backend E2E tests cover authentication, sessions, user profiles, incidents,
analyses, rate limiting, and authenticated Socket.IO flows.

## GitHub Actions

The `Unified / e2e` job in [Unified CI](../architecture/ci-pipeline.md) runs
the registered `backend-e2e` suite. It uses the same adapter as the local
`make test-e2e` command in the [Unified Test Runner](unified-test-runner.md).

The adapter:

1. Builds the disposable backend image with Node.js 22, `npm ci` and Prisma
   Client generation.
2. Starts a fresh PostgreSQL 18 container using temporary storage and test-only
   credentials on a run-specific internal Docker network.
3. Waits for PostgreSQL readiness and applies all Prisma migrations.
4. Executes `npm run test:e2e -- --no-file-parallelism` in the backend test
   container on that network.
5. Cleans up run-owned containers, network and temporary resources and writes
   its regression report.

No database port is published. The suite does not require Vault, the development
PostgreSQL instance or production secrets. A failing suite fails the profile
and the aggregate `Unified / quality gate`; independent profiles can finish.

## Local execution

From the repository root on a supported native Linux host, with the runner's
prerequisites installed and Docker access as an ordinary user:

```sh
python3 -m scripts.testing.runner e2e --plan
make test-e2e
```

Use `make test` for the complete source regression. The E2E adapter creates
its own isolated database and cleans up resources on normal and handled failure
paths; there is no need to run manual PostgreSQL startup, install host Node.js,
start the existing application or unseal Vault. Every invocation uses a fresh
database. See the runner guide for isolation and cleanup limits.

## Troubleshooting

- **Docker unavailable:** check the local daemon and current user's access.
- **PostgreSQL readiness or migration failure:** inspect the private
  `backend-e2e.log` in the run directory printed by the runner.
- **E2E test failure:** inspect the Vitest output in that same suite log.
- **CI-only failure:** inspect the failing job, normalized `ci-report-e2e`
  artifact and combined report; reproduce the same revision locally using
  `FT_TEST_PROGRESS=plain make test-e2e`.

Raw logs are not automatically published as CI artifacts. Review any logs
before sharing them. Do not substitute development or production database
credentials for the isolated test credentials.

## Scope and limitations

This suite tests backend HTTP/Socket.IO integration against an isolated database.
It is **not** a substitute for tests of the complete Vault-backed startup,
Nginx/ModSecurity, or the full deployed application. The E2E test database uses
a test PostgreSQL user with permissions sufficient for the existing suites;
the restricted `transcendence_app` ACL regression runs separately in the `acl`
profile (`make test-acl`). Browser journeys and deployed runtime acceptance
remain separate.
