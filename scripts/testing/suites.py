"""Explicit suite inventory. No unrestricted repository-wide discovery."""
from dataclasses import dataclass


@dataclass(frozen=True)
class Suite:
    name: str
    group: str
    description: str
    quick: bool = False
    counted: bool = False


SUITES = (
    Suite("infra-preflight", "infra", "Isolated toolchain and security preflight", True),
    Suite("runner", "infra", "Runner unit and contract tests", True, counted=True),
    Suite("frontend-lint", "frontend", "Frontend lint", True),
    Suite("frontend-tests", "frontend", "Frontend Node tests", True, counted=True),
    Suite("frontend-build", "frontend", "Frontend production build"),
    Suite("backend-lint", "backend", "Backend lint", True),
    Suite("backend-unit", "backend", "Backend Vitest unit tests", True, counted=True),
    Suite("backend-build", "backend", "Backend production build"),
    Suite("backend-e2e", "e2e", "Backend HTTP/Socket.IO with disposable PostgreSQL", counted=True),
    Suite("collector-typecheck", "collector", "Collector TypeScript typecheck", True),
    Suite("collector-tests", "collector", "Collector tests and coverage thresholds", True, counted=True),
    Suite("collector-build", "collector", "Collector build"),
    Suite("graph-engine", "graph-engine", "Graph Engine Docker build and pytest", True, counted=True),
    Suite("public-config", "infra", "Validate actual public config in isolation", True),
    Suite("infra-static", "infra", "Shell/Python syntax, dashboards and Compose", True),
    Suite("dev", "infra", "Development scripts and bootstrap regression", counted=True),
    Suite("legacy", "infra", "Legacy Linux/WSL coordinator unit tests (mocked)", counted=True),
    Suite("benchmarks", "infra", "Offline benchmark contract tests", counted=True),
    Suite("vault", "infra", "Vault offline regression and Compose invariants", counted=True),
    Suite("acl", "acl", "PostgreSQL ACL regression (disposable database)"),
    Suite("postgres-provisioning", "acl", "Fresh PostgreSQL role provisioning"),
    Suite("waf", "monitoring", "Isolated Grafana datasource WAF regression"),
    Suite("prometheus-config", "monitoring", "Prometheus config validation"),
    Suite("prometheus-rules", "monitoring", "Prometheus alerting rule tests"),
    Suite("demo-python", "demo", "Demo Lab offline Python tests", counted=True),
    Suite("demo-node", "demo", "Demo Lab Node tests and script syntax", counted=True),
)
GROUPS = tuple(dict.fromkeys(s.group for s in SUITES))
PROFILES = ("all", "quick", "live", "full", *GROUPS)
PLATFORM_EXCLUSION = "tests/dev/test_windows_ca_trust.py: Windows/WSL integration; native Linux is the supported evaluation platform"


def select(profile):
    if profile not in PROFILES:
        raise ValueError(f"Unknown profile: {profile}")
    if profile == "live":
        return ()
    if profile in ("all", "full"):
        return SUITES
    if profile == "quick":
        return tuple(s for s in SUITES if s.quick)
    return tuple(s for s in SUITES if s.group == profile)
