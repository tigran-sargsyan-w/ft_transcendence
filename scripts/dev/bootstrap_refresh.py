"""Explicit full refresh of the initialized development runtime.

Reuse the trusted bootstrap checks and Compose cache. Never initialize Vault,
apply migrations, pull external service images or remove persistent resources.
The checkout is trusted operator code; stop editing it during refresh.
"""
from contextlib import ExitStack, contextmanager, redirect_stdout, redirect_stderr
import fcntl
import hashlib
import io
import os
import re
import stat
import sys


# Like the existing Prisma UI guard, these are reviewed security contracts,
# not fingerprints of the application or a persistent runtime baseline.
REVIEWED = {
    "compose.yml": "0e2d2ec5990af0008a27fbe7ea47f3a22f20d732b04984607ae809faac914356",
    "infra/vault/server/compose.yml": "70c520e439e4a624f35f4da1bf63a2c0463574d1ec8b766695a363700dd15a44",
    "infra/vault/server/vault.hcl": "a3ad21db71b6eed69375ecfa5f0c35cfa1d6e500b754f66d1517c9f379068252",
    "infra/docker/postgres/Dockerfile": "d50ab677d1746adf3e9949b438ac48cfa1135fdf9a5e628230f98f1e12981bc5",
}
BUILD = ("postgres", "backend", "collector", "graph-engine", "frontend")
ORDER = ("vault-backend-agent", "backend", "docker-proxy", "collector", "graph-engine",
         "frontend", "nginx", "prometheus", "vault-grafana-agent", "grafana")
CONTEXTS = ("backend", "frontend", "services/collector", "services/graph-engine", "infra/docker/postgres")
PRIVATE_EXCLUDES = ("**/.env", "**/.env.*", "**/.git", "**/.ssh", "**/.npmrc", "**/.netrc",
                    "**/.docker", "**/.aws", "**/.gnupg", "**/id_rsa", "**/id_ed25519",
                    "**/*.key", "**/*.pem", "**/*.p12", "**/*.pfx", "**/vault-init.json")


class RefreshError(Exception):
    """Only fixed, reviewed diagnostics cross the subprocess output boundary."""


def reviewed_sources(root):
    for relative, expected in REVIEWED.items():
        path = root / relative
        if path.is_symlink() or not path.is_file() or hashlib.sha256(path.read_bytes()).hexdigest() != expected:
            raise RefreshError(f"Unreviewed security or stateful configuration: {relative}; reviewed maintenance required")
    for relative in CONTEXTS:
        context = root / relative
        ignore = context / ".dockerignore"
        override = context / "Dockerfile.dockerignore"
        if (context.is_symlink() or ignore.is_symlink() or not ignore.is_file()
                or override.exists() or override.is_symlink()):
            raise RefreshError(f"Unsafe or unreviewed Docker build exclusions: {relative}")
        # Require the final exclusion block, so a later negation cannot undo it.
        lines = [line.strip() for line in ignore.read_text().splitlines()
                 if line.strip() and not line.lstrip().startswith("#")]
        if tuple(lines[-len(PRIVATE_EXCLUDES):]) != PRIVATE_EXCLUDES:
            raise RefreshError(f"Required private build exclusions missing: {relative}")


@contextmanager
def migration_lock(path):
    # Same inode and acquisition order as the existing bootstrap/migration flow.
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    try:
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() or info.st_nlink != 1:
            raise RefreshError("Unsafe existing migration lock")
        try:
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise RefreshError("Another provisioning or migration workflow is running") from None

        def verify():
            if not os.path.samestat(os.fstat(fd), os.stat(path, follow_symlinks=False)):
                raise RefreshError("Migration lock identity changed; stop for review")

        verify()
        yield verify
        verify()
    finally:
        os.close(fd)


def image_id(value):
    if not isinstance(value, str) or not re.fullmatch(r"sha256:[0-9a-f]{64}", value):
        raise RefreshError("Invalid Docker image identity")
    return value


def container_state(item):
    return (item["Id"], image_id(item["Image"]), item.get("RestartCount"),
            item["State"].get("StartedAt"), item["State"].get("Status"))


def check_postgres_image(before, after):
    # The reviewed Dockerfile only defines a healthcheck. No engine/package
    # upgrade is permitted through an incidental change of a local base tag.
    for key in ("Os", "Architecture", "RootFS"):
        if not before.get(key) or before[key] != after.get(key):
            raise RefreshError("PostgreSQL image contents changed; separate reviewed database maintenance required")
    a, b = before.get("Config"), after.get("Config")
    if (not isinstance(a, dict) or not isinstance(b, dict)
            or "PG_MAJOR=18" not in (a.get("Env") or [])
            or {k: v for k, v in a.items() if k != "Labels"} != {k: v for k, v in b.items() if k != "Labels"}):
        raise RefreshError("PostgreSQL image configuration changed; separate reviewed database maintenance required")


def quiet(callback, message):
    try:
        with redirect_stdout(io.StringIO()), redirect_stderr(io.StringIO()):
            return callback()
    except RefreshError:
        raise
    except Exception:
        raise RefreshError(message) from None


class Refresh:
    def __init__(self):
        # Match the existing script-style bootstrap imports, without importing
        # runtime configuration when the pure contract tests import this file.
        import bootstrap_unified as unified
        import bootstrap_postgres as pg
        import bootstrap_resources as resources
        import bootstrap_vault as vault
        import bootstrap_backend_agent as agent
        import bootstrap_backend as backend
        import bootstrap_support_services as support
        import bootstrap_frontend as frontend
        import bootstrap_nginx as nginx
        import bootstrap_prometheus as prometheus
        import bootstrap_grafana_agent as grafana_agent
        import bootstrap_grafana as grafana
        import bootstrap_prisma_ui as prisma
        import bootstrap_vault_ui as vault_ui
        import bootstrap_images as images
        self.unified, self.pg, self.resources = unified, pg, resources
        self.vault, self.prisma, self.vault_ui = vault, prisma, vault_ui
        self.agent, self.grafana_agent = agent, grafana_agent
        self.nginx = nginx
        self.images = images
        self.env = pg.compose_env()
        self.port = pg.configuration.load().prisma_ui_port
        self.guards = {
            "postgres": pg.verify_identity, "vault-backend-agent": agent.verify_identity,
            "backend": backend.verify_identity, "frontend": frontend.verify_identity,
            "nginx": nginx.verify_identity, "prometheus": prometheus.verify_identity,
            "vault-grafana-agent": grafana_agent.verify_identity, "grafana": grafana.verify_identity,
            **{name: lambda item, name=name: support.verify_identity(name, item) for name in support.SERVICES},
        }
        self.waits = {
            "postgres": pg.wait_for_runtime, "vault-backend-agent": agent.wait_agent,
            "backend": backend.wait_backend, "frontend": frontend.wait_frontend,
            "nginx": nginx.wait_nginx, "prometheus": prometheus.wait_ready,
            "vault-grafana-agent": grafana_agent.wait_agent, "grafana": grafana.wait_ready,
            **{name: lambda name=name: support.wait_running(name) for name in support.SERVICES},
        }

    def compose(self, *args, timeout=180):
        self.pg.call(self.pg.compose_args(*args), env=self.env, timeout=timeout)

    def inspect_image(self, reference):
        items = self.pg.docker_json("image", "inspect", reference)
        if not isinstance(items, list) or len(items) != 1 or not isinstance(items[0], dict):
            raise RefreshError("Ambiguous local Docker image")
        image_id(items[0].get("Id"))
        return items[0]

    def image_for(self, service):
        return image_id(self.inspect_image(f"{self.pg.PROJECT}-{service}:latest")["Id"])

    def check_external_image(self, item):
        if self.inspect_image(item["Config"]["Image"])["Id"] != item["Image"]:
            raise RefreshError("External service image tag changed; use reviewed image maintenance")

    def item(self, service):
        name = f"{self.pg.PROJECT}-{service}-1"
        item = self.pg.exact_container(name)
        self.unified.verify_stopped_container(item, self.guards[service], name)
        if not re.fullmatch(r"[0-9a-f]{64}", item.get("Id", "")):
            raise RefreshError(f"Missing trusted container identity: {service}")
        self.verify_replica(self.pg.PROJECT, service, item)
        return item

    def verify_replica(self, project, service, item):
        found = self.pg.call(["docker", "container", "ls", "--all", "--no-trunc", "--filter",
                              f"label=com.docker.compose.project={project}", "--filter",
                              f"label=com.docker.compose.service={service}", "--format", "{{.ID}}"], timeout=30)
        if found.decode("ascii").splitlines() != ([item["Id"]] if item else []):
            raise RefreshError(f"Unexpected service replica inventory: {service}")

    def verify_running_inventory(self, project, items):
        found = self.pg.call(["docker", "container", "ls", "--no-trunc", "--filter",
                              f"label=com.docker.compose.project={project}", "--format", "{{.ID}}"], timeout=30)
        expected = {item["Id"] for item in items if item and item["State"].get("Running") is True}
        ids = found.decode("ascii").splitlines()
        if len(ids) != len(expected) or set(ids) != expected:
            raise RefreshError("Unexpected running Compose project inventory; review extra helpers or replicas")

    def core(self):
        result = {name: self.item(name) for name in ("postgres", *ORDER)}
        vault = self.vault.inspect_container()
        if self.unified.verify_stopped_container(vault, self.vault.verify_identity, "Vault") != "running":
            raise RefreshError("Vault is stopped; run make recover before refresh")
        if result["postgres"]["State"]["Status"] != "running":
            raise RefreshError("PostgreSQL is stopped; run make start or make recover first")
        self.verify_replica(self.vault.PROJECT, "vault", vault)
        self.verify_running_inventory(self.vault.PROJECT, (vault,))
        self.verify_running_inventory(self.pg.PROJECT, result.values())
        if vault["Config"].get("Image") != self.agent.VAULT_IMAGE:
            raise RefreshError("Vault server image contract changed; reviewed Vault maintenance required")
        result["vault"] = vault
        for name, item in result.items():
            if name not in BUILD:
                self.check_external_image(item)
        return result

    def persistent_resources(self):
        result = {}
        for kind, manifest, guard, fields in (
                ("network", self.resources.NETWORKS, self.resources.validate_existing_network, ("Id", "Created")),
                ("volume", self.resources.VOLUMES, self.resources.validate_existing_volume, ("CreatedAt", "Driver", "Mountpoint"))):
            items = self.resources.inspect_many(kind, manifest)
            for name in manifest:
                item = items[name]
                if item is None or any(not item.get(key) for key in fields):
                    raise RefreshError("Required persistent Docker resource missing or unverifiable")
                guard(name, item)
                result[(kind, name)] = tuple(item[key] for key in fields)
        names = self.pg.call(["docker", "network", "ls", "--format", "{{.Name}}"], timeout=30).decode("utf-8").splitlines()
        edge = self.vault_ui.EDGE
        if edge in names:
            self.vault_ui.verify_network(edge, self.vault_ui.PROJECT, False)
            items = self.pg.docker_json("network", "inspect", edge)
            if names.count(edge) != 1 or len(items) != 1 or not items[0].get("Id") or not items[0].get("Created"):
                raise RefreshError("Optional Vault UI network identity unavailable")
            result[("network", edge)] = (items[0]["Id"], items[0]["Created"])
        return result

    def optional(self):
        self.prisma.verify_source()
        self.vault_ui.compose()
        items = self.prisma.inventory(self.port)
        if all(item is None for item in items.values()):
            studio = "absent"
        elif all(self.prisma.running(item) for item in items.values()):
            studio = "running"
        elif all(self.prisma.stopped(item) for item in items.values()):
            studio = "stopped"
        else:
            raise RefreshError("Partial Prisma UI; disable and review the pair before refresh")
        for name, item in items.items():
            self.verify_replica(self.prisma.PROJECT, name, item)
        self.verify_running_inventory(self.prisma.PROJECT, items.values())
        if items["gateway"] is not None:
            self.check_external_image(items["gateway"])
        enabled = self.vault_ui.desired_enabled()
        gateway = self.vault_ui.inspect()
        if gateway is not None:
            state = self.unified.verify_stopped_container(gateway, self.vault_ui.verify_identity, "Vault UI")
            self.check_external_image(gateway)
            self.vault_ui.verify_network(self.vault_ui.PRIVATE, self.vault.PROJECT, True)
            self.vault_ui.verify_network(self.vault_ui.EDGE, self.vault_ui.PROJECT, False)
        else:
            state = "absent"
        self.verify_replica(self.vault_ui.PROJECT, self.vault_ui.SERVICE, gateway)
        self.verify_running_inventory(self.vault_ui.PROJECT, (gateway,))
        if enabled != (state == "running"):
            raise RefreshError("Vault UI intent differs from runtime; review with make vault-ui-status")
        return studio, items, enabled, gateway

    def preflight(self):
        self.prisma.local_docker()
        self.unified.preflight_once()
        reviewed_sources(self.pg.ROOT)
        self.unified.require("host")
        self.unified.require("resources")
        current = self.core()
        state = self.vault.status(tries=1)
        if state.get("sealed"):
            raise RefreshError("Vault is sealed; run make recover (manual Shamir unseal)")
        self.vault.verify_topology(state, require_ready=True)
        if not all(self.images.available(image) for image in self.images.IMAGES):
            raise RefreshError("Required local images missing; review image preparation before refresh")
        if not self.unified.observed_check("vault-config"):
            raise RefreshError("Vault configuration differs or is unverified; use the reviewed Vault configuration workflow")
        if not self.unified.observed_check("migrations"):
            raise RefreshError("Database migrations or grants not ready; use the reviewed migration workflow after backup")
        self.unified.require("grafana-secrets")
        if (self.agent.credential_inventory() != "present" or self.grafana_agent.credential_inventory() != "present"):
            raise RefreshError("Existing Agent credentials incomplete; reviewed recovery required")
        return current, self.persistent_resources(), self.optional()

    def build(self, current):
        self.prisma.local_docker()
        old_postgres = self.inspect_image(current["postgres"]["Image"])
        quiet(lambda: self.compose("build", *BUILD, timeout=1800),
              "Project image build failed; existing containers were not replaced (image tags or cache may have changed)")
        targets = {name: self.image_for(name) for name in BUILD}
        check_postgres_image(old_postgres, self.inspect_image(targets["postgres"]))
        return targets

    def check_schema(self):
        # Use the just-built image, current bind-mounted schema and restricted
        # file-only database credentials. Diff only; never invoke migrate deploy.
        quiet(lambda: self.compose("run", "--rm", "--no-deps", "--pull", "never", "-T",
                                   "--entrypoint", "/app/node_modules/.bin/prisma", "backend",
                                   "migrate", "diff", "--from-config-datasource", "--to-schema",
                                   "/app/prisma/schema.prisma", "--exit-code", timeout=90),
              "Prisma schema comparison failed or differs; review schema and migrations before refresh")

    def recreate(self, name, old, target, verify_lock):
        verify_lock()
        self.prisma.local_docker()
        reviewed_sources(self.pg.ROOT)
        if self.pg.compose_env() != self.env or container_state(self.item(name)) != container_state(old):
            raise RefreshError(f"Existing runtime or public configuration changed: {name}")
        reference = f"{self.pg.PROJECT}-{name}:latest" if name in BUILD else old["Config"]["Image"]
        if self.inspect_image(reference)["Id"] != target:
            raise RefreshError(f"Expected local image changed: {name}")
        self.compose("up", "-d", "--no-deps", "--force-recreate", "--no-build", "--pull", "never", name)
        quiet(self.waits[name], f"Refreshed service not ready: {name}; inspect its trusted health check")
        after = self.item(name)
        if after["Id"] == old["Id"] or after["Image"] != target or after["State"]["Status"] != "running":
            raise RefreshError(f"Refreshed service identity not verified: {name}")
        if name == "nginx":
            rendered = self.pg.call(["docker", "exec", self.nginx.NAME, "nginx", "-T"], timeout=30)
            rules = self.pg.call(["docker", "exec", self.nginx.NAME, "cat", self.nginx.PROMQL_RULES_RUNTIME], timeout=30)
            if self.nginx.rendered_config().strip() not in rendered or rules != self.nginx.PROMQL_RULES.read_bytes():
                raise RefreshError("Refreshed Nginx template or WAF rules not verified")
        return after

    def refresh_optional(self, before, verify_lock):
        studio, items, enabled, gateway = before
        verify_lock()
        self.prisma.local_docker()
        if self.optional_signature(self.optional()) != self.optional_signature(before):
            raise RefreshError("Optional UI lifecycle changed during refresh")
        if studio == "running":
            image, expected = self.prisma.backend_image()
            self.prisma.compose_up(self.port, image, recreate=True)
            after = self.prisma.inventory(self.port)
            if not all(self.prisma.running(item) for item in after.values()) or after["studio"]["Image"] != expected:
                raise RefreshError("Refreshed Prisma UI not verified; inspect make prisma-ui-status")
            self.prisma.probe(self.port, attempts=15)
        elif studio == "stopped" and items["studio"]["Image"] != self.image_for("backend"):
            # The existing enable guard rejects an outdated retained Studio.
            # Remove only this verified stopped pair; never remove its volumes.
            for name in reversed(self.prisma.SERVICES):
                self.prisma.run("docker", "rm", items[name]["Id"])
        if enabled:
            args, env = self.vault_ui.compose()
            self.vault_ui.command(args + ["up", "-d", "--no-deps", "--force-recreate", "--no-build",
                                         "--pull", "never", self.vault_ui.SERVICE], env=env, timeout=180)
            self.vault_ui.check()
        after = self.optional()
        if (after[0] == "running") != (studio == "running") or after[2] != enabled:
            raise RefreshError("Optional UI intent not preserved")
        if studio == "running" and any(after[1][name]["Id"] == items[name]["Id"] for name in items):
            raise RefreshError("Prisma UI recreation not verified")
        if enabled and after[3]["Id"] == gateway["Id"]:
            raise RefreshError("Vault UI recreation not verified")

    @staticmethod
    def optional_signature(value):
        studio, items, enabled, gateway = value
        return (studio, tuple((name, container_state(item) if item else None) for name, item in sorted(items.items())),
                enabled, container_state(gateway) if gateway else None)

    def verify_before_apply(self, current, resources, optional):
        reviewed_sources(self.pg.ROOT)
        if ({name: container_state(item) for name, item in self.core().items()}
                != {name: container_state(item) for name, item in current.items()}
                or self.persistent_resources() != resources
                or self.optional_signature(self.optional()) != self.optional_signature(optional)):
            raise RefreshError("Runtime changed during build; no recreation attempted")

    def verify_final(self, expected, resources):
        self.unified.require("nginx")
        self.unified.require("prometheus")
        self.unified.require("grafana")
        self.unified.require("grafana-https")
        self.unified.require("vault-ui")
        if ({name: container_state(item) for name, item in self.core().items()}
                != {name: container_state(item) for name, item in expected.items()}
                or self.persistent_resources() != resources):
            raise RefreshError("Refreshed runtime or persistent resource identity changed")


LABELS = ("Startup lock", "Validate existing runtime", "Build project images", "Verify schema and runtime",
          "Refresh PostgreSQL", "Refresh application and infrastructure", "Refresh optional UI", "Verify development health")


def refresh(runtime, cli, phase, status):
    with ExitStack() as stack:
        with cli.stage(LABELS[0]):
            stack.enter_context(runtime.unified.exclusive_orchestrator_lock())
            verify_lock = stack.enter_context(migration_lock(runtime.pg.LOCK))
        with cli.stage(LABELS[1]):
            current, resources, optional = runtime.preflight()
        with cli.stage(LABELS[2], phase.PREPARE):
            targets = runtime.build(current)
        with cli.stage(LABELS[3], phase.VERIFY):
            runtime.check_schema()
            runtime.verify_before_apply(current, resources, optional)
        with cli.stage(LABELS[4], phase.PREPARE) as outcome:
            if targets["postgres"] == current["postgres"]["Image"]:
                outcome.status = status.CACHED
            else:
                current["postgres"] = runtime.recreate("postgres", current["postgres"], targets["postgres"], verify_lock)
                quiet(lambda: runtime.pg.verify_database(runtime.pg.NAME), "PostgreSQL database verification failed")
        with cli.stage(LABELS[5], phase.PREPARE):
            for name in ORDER:
                with cli.step("Recreate " + name):
                    target = targets[name] if name in targets else current[name]["Image"]
                    current[name] = runtime.recreate(name, current[name], target, verify_lock)
        with cli.stage(LABELS[6], phase.PREPARE):
            runtime.refresh_optional(optional, verify_lock)
        with cli.stage(LABELS[7], phase.VERIFY):
            runtime.verify_final(current, resources)
    cli.result("DEVELOPMENT REFRESHED")

def main():
    import bootstrap_cli_progress as cli
    from bootstrap_progress import Phase, Status, emit_result
    if os.geteuid() == 0 or any(os.environ.get(key) for key in ("DOCKER_HOST", "DOCKER_CONTEXT")):
        print("ERROR: Use the ordinary user and local Docker context without overrides", file=sys.stderr)
        return 1
    try:
        runtime = Refresh()
        with cli.presentation(LABELS, "Refreshing ft_transcendence"):
            refresh(runtime, cli, Phase, Status)
        return 0
    except KeyboardInterrupt:
        emit_result("REFRESH STOPPED (interrupted; inspect runtime before retrying)", Status.CANCELLED, stream=sys.stderr)
        return 130
    except Exception as exc:
        message = str(exc) if isinstance(exc, RefreshError) else "Trusted bootstrap or Docker check failed; inspect the active stage locally"
        print("ERROR: " + message, file=sys.stderr, flush=True)
        emit_result("REFRESH STOPPED (no automatic rollback; inspect runtime before retrying)", Status.FAILED, stream=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
