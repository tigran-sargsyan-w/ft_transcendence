# Testing Strategy

The testing approach prioritizes testable module boundaries and independent verification. The implemented tooling below supports these principles without requiring the deployed application for source regression.

## Test levels

### Unit tests

Use for isolated business rules, algorithms, validation logic, state transitions, and other deterministic behavior.

Business-critical logic should be testable without starting the full application or external infrastructure whenever practical.

### Module/integration tests

Verify that the public behavior of a module works with its important collaborators, including persistence adapters where appropriate.

Prefer testing a module through its public boundary instead of depending on private implementation details.

### API integration tests

Verify HTTP contracts such as authentication, validation, status codes, authorization, and response/error formats.

### End-to-end tests

Cover a small number of critical user journeys through the deployed/runnable application. Do not attempt to replace all lower-level tests with E2E tests.

## Priorities

Prioritize tests for:

- authentication and authorization
- concurrency-sensitive behavior
- real-time state transitions
- algorithms/scoring/matchmaking when introduced
- security-sensitive validation
- data consistency and invariants

## Testability rule

If important logic can only be tested through a browser or by running the complete infrastructure, consider whether the design is too tightly coupled.

## Tooling

The [Unified Test Runner](../development/unified-test-runner.md) runs frontend
Node tests, backend and Collector Vitest suites, Graph Engine pytest, Python
unittest suites and isolated infrastructure checks. Backend E2E uses a fresh
PostgreSQL database and verifies HTTP and Socket.IO integration. Collector
coverage thresholds are enforced; comprehensive coverage targets for other
components are not implied by the regression test count.

Run `make test` for all source suites or `make test-plan` for the inventory.
The [Unified CI pipeline](./ci-pipeline.md) executes those same component profiles
in parallel and requires their aggregate quality gate before merge. Deployed
runtime checks (`make test-live`) and browser/user-journey acceptance remain
separate.
