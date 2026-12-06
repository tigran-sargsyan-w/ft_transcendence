"""Read-only runtime configuration evidence for the managed development stack.

A live bind mount is not evidence that a process loaded the current contents.
Only a separately reviewed baseline may authorize a match. Secret volumes and
private TLS material are never read by this module.
"""
from dataclasses import dataclass
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import stat

if __package__:
    from . import bootstrap_update_identity as identity
else:
    import bootstrap_update_identity as identity


APP = identity.PROJECT
VAULT = "transcendence-vault-dev"
PROJECTS = {
    APP: ("compose.yml", ("collector", "graph-engine", "backend", "frontend",
                         "postgres", "docker-proxy", "nginx", "vault-backend-agent",
                         "prometheus", "grafana", "vault-grafana-agent")),
    VAULT: ("infra/vault/server/compose.yml", ("vault",)),
}
# The local adapter must not let Compose resolve unreviewed env_file/include
# directives. Changes to these control files require a reviewed contract update.
REVIEWED_MANIFESTS = {
    APP: "0e2d2ec5990af0008a27fbe7ea47f3a22f20d732b04984607ae809faac914356",
    VAULT: "70c520e439e4a624f35f4da1bf63a2c0463574d1ec8b766695a363700dd15a44",
}
# Exact public repository sources; never traverse the TLS or secret mounts.
PUBLIC = {
    (APP, "backend"): {"/app/prisma": "backend/prisma"},
    (APP, "nginx"): {
        "/etc/nginx/templates/conf.d/default.conf.template": "infra/nginx/default.conf.template",
        "/opt/owasp-crs/rules/REQUEST-900-FT-GRAFANA-PROMQL.conf":
            "infra/nginx/waf/REQUEST-900-FT-GRAFANA-PROMQL.conf",
    },
    (APP, "vault-backend-agent"): {"/vault/config/backend.hcl": "infra/vault/agent/backend.hcl"},
    (APP, "vault-grafana-agent"): {
        "/vault/config/grafana.hcl": "infra/vault/agent/grafana.hcl",
        "/vault/scripts/grafana-agent.sh": "infra/vault/scripts/grafana-agent.sh",
    },
    (APP, "prometheus"): {"/etc/prometheus": "infra/monitoring/prometheus"},
    (APP, "grafana"): {
        "/etc/grafana/grafana.ini": "infra/monitoring/grafana/grafana.ini",
        "/etc/grafana/provisioning/datasources": "infra/monitoring/grafana/provisioning/datasources",
        "/etc/grafana/provisioning/dashboards": "infra/monitoring/grafana/provisioning/dashboards",
        "/etc/grafana/dashboards": "infra/monitoring/grafana/dashboards",
    },
    (VAULT, "vault"): {"/vault/config/vault.hcl": "infra/vault/server/vault.hcl"},
}
DIRECTORIES = {
    "backend/prisma": (("migrations", "migrations/*"),
                       ("schema.prisma", "migrations/migration_lock.toml", "migrations/*/migration.sql")),
    "infra/monitoring/prometheus": (("rules", "tests"), ("prometheus.yml", "rules/*.yml", "tests/*.yml")),
    "infra/monitoring/grafana/provisioning/datasources": ((), ("*.yml",)),
    "infra/monitoring/grafana/provisioning/dashboards": ((), ("*.yml",)),
    "infra/monitoring/grafana/dashboards": ((), ("*.json",)),
}
PUBLIC_ENV = frozenset("""
CONTAINERS NETWORKS VOLUMES EVENTS PING VERSION POST GF_PATHS_LOGS GF_SERVER_DOMAIN
GF_SERVER_ROOT_URL PORT DOCKER_API_URL ENVIRONMENT_ID GRAPH_ENGINE_URL COLLECTOR_URL
APP_ORIGIN SESSION_TTL_HOURS COOKIE_SECURE DATABASE_URL_FILE GITHUB_CLIENT_ID
GITHUB_CLIENT_SECRET_FILE TWO_FACTOR_ENCRYPTION_KEY_FILE BACKEND_URL DEV_DOMAIN
POSTGRES_USER POSTGRES_DB SSL_PORT DEV_HTTPS_PORT SSL_CERT_FILE SSL_CERT_KEY_FILE
MODSEC_RULE_ENGINE MODSEC_AUDIT_LOG_FORMAT MODSEC_AUDIT_LOG_PARTS BLOCKING_PARANOIA
ALLOWED_METHODS VAULT_ADDR VAULT_CACERT PYTHONDONTWRITEBYTECODE
""".split())
SECURITY_FIELDS = (
    "Privileged", "ReadonlyRootfs", "CapAdd", "CapDrop", "SecurityOpt", "Devices",
    "DeviceRequests", "PortBindings", "PublishAllPorts", "NetworkMode", "PidMode",
    "IpcMode", "UsernsMode", "GroupAdd", "RestartPolicy", "Tmpfs", "Binds", "Mounts",
    "Dns", "DnsOptions", "DnsSearch", "ExtraHosts", "Sysctls", "Runtime", "CgroupnsMode",
    "Ulimits", "Memory", "NanoCpus", "PidsLimit", "OomKillDisable",
)
DIR_FLAGS = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
FILE_FLAGS = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK


class RuntimeConfigurationError(RuntimeError):
    pass


@dataclass(frozen=True)
class DesiredService:
    project: str
    service: str
    model_digest: str
    public_bind_digest: str
    opaque_mounts: tuple


@dataclass(frozen=True)
class DesiredProject:
    project: str
    model_digest: str
    services: tuple


def digest(value):
    try:
        data = json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False).encode("ascii")
    except (ValueError, TypeError, UnicodeError):
        raise RuntimeConfigurationError("Invalid runtime configuration evidence") from None
    return hashlib.sha256(data).hexdigest()


def signature(info):
    return (info.st_dev, info.st_ino, info.st_mode, info.st_nlink, info.st_size,
            info.st_mtime_ns, info.st_ctime_ns)


def matches(path, patterns):
    return any(len(PurePosixPath(pattern).parts) == len(path.parts) and path.match(pattern)
               for pattern in patterns)


def public_tree(root, source):
    """Hash only allowlisted public files through no-follow directory descriptors."""
    if source not in {p for mounts in PUBLIC.values() for p in mounts.values()}:
        raise RuntimeConfigurationError("Unreviewed public bind source")
    entries = []
    directory_rules = DIRECTORIES.get(source)

    def visit(parent, name, relative):
        if name.startswith("."):
            raise RuntimeConfigurationError("Unreviewed hidden public bind input")
        before = os.stat(name, dir_fd=parent, follow_symlinks=False)
        mode = stat.S_IMODE(before.st_mode)
        if stat.S_ISDIR(before.st_mode):
            if directory_rules is None or (relative.parts and not matches(relative, directory_rules[0])):
                raise RuntimeConfigurationError("Unreviewed public bind directory")
            fd = os.open(name, DIR_FLAGS, dir_fd=parent)
            try:
                if signature(os.fstat(fd)) != signature(before):
                    raise RuntimeConfigurationError("Public bind changed during inspection")
                entries.append((str(relative), "d", mode, ""))
                for child in sorted(os.listdir(fd)):
                    visit(fd, child, relative / child)
                if signature(os.fstat(fd)) != signature(before):
                    raise RuntimeConfigurationError("Public bind changed during inspection")
            finally:
                os.close(fd)
        elif stat.S_ISREG(before.st_mode) and before.st_nlink == 1:
            if directory_rules is not None and not matches(relative, directory_rules[1]):
                raise RuntimeConfigurationError("Unreviewed public bind file")
            with os.fdopen(os.open(name, FILE_FLAGS, dir_fd=parent), "rb") as stream:
                if signature(os.fstat(stream.fileno())) != signature(before):
                    raise RuntimeConfigurationError("Public bind changed during inspection")
                content = hashlib.sha256()
                for chunk in iter(lambda: stream.read(1024 * 1024), b""):
                    content.update(chunk)
                if signature(os.fstat(stream.fileno())) != signature(before):
                    raise RuntimeConfigurationError("Public bind changed during inspection")
            entries.append((str(relative), "f", mode, content.hexdigest()))
        else:
            raise RuntimeConfigurationError("Unsafe public bind input type")
        if signature(os.stat(name, dir_fd=parent, follow_symlinks=False)) != signature(before):
            raise RuntimeConfigurationError("Public bind changed during inspection")

    fds = []
    try:
        fds.append(os.open(root, DIR_FLAGS))
        parts = PurePosixPath(source).parts
        for part in parts[:-1]:
            fds.append(os.open(part, DIR_FLAGS, dir_fd=fds[-1]))
        visit(fds[-1], parts[-1], PurePosixPath())
    except OSError:
        raise RuntimeConfigurationError("Cannot safely inspect public bind input") from None
    finally:
        for fd in reversed(fds):
            os.close(fd)
    return digest(entries)


def opaque_sources(root, tls, project, service):
    if (project, service) == (APP, "nginx"):
        return {"/etc/nginx/certs": str(root / "infra/nginx/certs")}
    if (project, service) == (APP, "docker-proxy"):
        return {"/var/run/docker.sock": "/var/run/docker.sock"}
    if project == APP and service in ("vault-backend-agent", "vault-grafana-agent"):
        return {"/vault/tls/ca.crt": str(tls / "ca.crt")}
    if (project, service) == (VAULT, "vault"):
        return {"/vault/tls": str(tls)}
    return {}


def desired_project(root, model, *, tls):
    """Capture the effective model and core bind evidence; no baseline is created."""
    root, tls = Path(root), Path(tls)
    if not root.is_absolute() or not tls.is_absolute() or not isinstance(model, dict):
        raise RuntimeConfigurationError("Invalid runtime model inputs")
    project = model.get("name")
    services = model.get("services")
    if project not in PROJECTS or not isinstance(services, dict):
        raise RuntimeConfigurationError("Unsupported runtime project")
    for spec in services.values():
        if not isinstance(spec, dict) or any(spec.get(key) for key in ("env_file", "secrets", "configs")):
            raise RuntimeConfigurationError("Unreviewed runtime configuration inputs")
        env = spec.get("environment", {})
        if not isinstance(env, dict) or not set(env) <= PUBLIC_ENV or any(not isinstance(v, str) for v in env.values()):
            raise RuntimeConfigurationError("Unreviewed runtime environment inputs")
    results = []
    for service in PROJECTS[project][1]:
        spec = services.get(service)
        if not isinstance(spec, dict):
            raise RuntimeConfigurationError("Managed service missing from effective model")
        public = PUBLIC.get((project, service), {})
        opaque = opaque_sources(root, tls, project, service)
        found = {}
        volumes = spec.get("volumes", [])
        if not isinstance(volumes, list):
            raise RuntimeConfigurationError("Invalid runtime mount model")
        for mount in volumes:
            if not isinstance(mount, dict) or mount.get("type") not in ("bind", "volume", "tmpfs"):
                raise RuntimeConfigurationError("Unreviewed runtime mount type")
            if mount["type"] != "bind":
                continue
            target = mount.get("target")
            if not isinstance(target, str) or target in found or mount.get("read_only") is not True:
                raise RuntimeConfigurationError("Unreviewed bind mount identity or permissions")
            found[target] = mount.get("source")
        expected = {target: str(root / source) for target, source in public.items()} | opaque
        if found != expected:
            raise RuntimeConfigurationError("Effective bind mount contract differs")
        binds = [(target, public_tree(root, source)) for target, source in sorted(public.items())]
        results.append(DesiredService(project, service, digest(spec), digest(binds), tuple(sorted(opaque))))
    return DesiredProject(project, digest(model), tuple(results))


def security_digest(item):
    """Fingerprint selected inspect security metadata, not secret values or live IPs.

    Not a replacement for existing identity guards or full effective runtime
    verification. The caller must separately validate environment and readiness.
    """
    if not isinstance(item, dict):
        raise RuntimeConfigurationError("Invalid container inspection")
    host, config, network = item.get("HostConfig"), item.get("Config"), item.get("NetworkSettings")
    mounts = item.get("Mounts")
    if not all(isinstance(part, dict) for part in (host, config, network)) or not isinstance(mounts, list):
        raise RuntimeConfigurationError("Incomplete runtime security inspection")
    nets = network.get("Networks")
    if (not isinstance(nets, dict) or any(not isinstance(v, dict) or not isinstance(v.get("NetworkID"), str)
                                         for v in nets.values())
            or any(key not in host for key in ("Privileged", "ReadonlyRootfs", "CapAdd", "CapDrop", "SecurityOpt", "PortBindings"))
            or any(not isinstance(m, dict) for m in mounts)):
        raise RuntimeConfigurationError("Incomplete runtime security metadata")
    return digest({
        "host": {key: host.get(key) for key in SECURITY_FIELDS},
        "user": config.get("User"), "working_dir": config.get("WorkingDir"),
        "mounts": sorted((digest({k: m.get(k) for k in ("Type", "Name", "Source", "Destination", "RW", "Propagation")})
                          for m in mounts)),
        "networks": {name: data["NetworkID"] for name, data in nets.items()},
    })


def compare_desired(current, reviewed):
    """Compare desired evidence only. MATCH does not authorize runtime changes."""
    if reviewed is None:
        return identity.Drift.UNKNOWN
    if not isinstance(current, DesiredProject) or not isinstance(reviewed, DesiredProject):
        raise RuntimeConfigurationError("Invalid configuration baseline")
    return identity.Drift.MATCH if current == reviewed else identity.Drift.CHANGED


def verify_manifest(root, project):
    """Reject unreviewed Compose source before invoking model resolution."""
    if project not in PROJECTS:
        raise RuntimeConfigurationError("Unsupported runtime project")
    parts = PurePosixPath(PROJECTS[project][0]).parts
    fds = []
    try:
        fds.append(os.open(root, DIR_FLAGS))
        for part in parts[:-1]:
            fds.append(os.open(part, DIR_FLAGS, dir_fd=fds[-1]))
        parent, name = fds[-1], parts[-1]
        before = os.stat(name, dir_fd=parent, follow_symlinks=False)
        if not stat.S_ISREG(before.st_mode) or before.st_nlink != 1 or before.st_size > 1024 * 1024:
            raise RuntimeConfigurationError("Unsafe Compose source")
        with os.fdopen(os.open(name, FILE_FLAGS, dir_fd=parent), "rb") as stream:
            if signature(os.fstat(stream.fileno())) != signature(before):
                raise RuntimeConfigurationError("Compose source changed during inspection")
            data = stream.read(1024 * 1024 + 1)
            if (signature(os.fstat(stream.fileno())) != signature(before)
                    or signature(os.stat(name, dir_fd=parent, follow_symlinks=False)) != signature(before)):
                raise RuntimeConfigurationError("Compose source changed during inspection")
        if hashlib.sha256(data).hexdigest() != REVIEWED_MANIFESTS[project]:
            raise RuntimeConfigurationError("Compose source differs from reviewed contract")
    except OSError:
        raise RuntimeConfigurationError("Cannot safely inspect Compose source") from None
    finally:
        for fd in reversed(fds):
            os.close(fd)


def capture_local_desired(project):
    """Use the trusted Compose model helper, with no writes or secret probes."""
    if __package__:
        from .bootstrap_update_inventory import legacy_module_path
    else:
        from bootstrap_update_inventory import legacy_module_path
    if project not in PROJECTS:
        raise RuntimeConfigurationError("Unsupported runtime project")
    if os.geteuid() == 0 or any(os.environ.get(key) for key in ("DOCKER_HOST", "DOCKER_CONTEXT")):
        raise RuntimeConfigurationError("Use the ordinary user and local Docker context without overrides")
    with legacy_module_path():
        import bootstrap_postgres as pg
        import bootstrap_resources as resources

        try:
            endpoint = json.loads(pg.call(["docker", "context", "inspect", "--format", "{{json .Endpoints.docker}}"], timeout=30))
        except (ValueError, TypeError, UnicodeError):
            raise RuntimeConfigurationError("Invalid Docker context inspection") from None
        if not isinstance(endpoint, dict) or endpoint.get("Host") != "unix:///var/run/docker.sock":
            raise RuntimeConfigurationError("Expected local Docker Unix socket")
        tls = Path(os.environ.get("XDG_STATE_HOME", str(Path.home() / ".local/state"))) / "transcendence/dev/tls"
        path = PROJECTS[project][0]
        def capture():
            verify_manifest(resources.ROOT, project)
            model = resources.compose_model(project, path)
            verify_manifest(resources.ROOT, project)
            return desired_project(resources.ROOT, model, tls=tls)

        first, second = capture(), capture()
        if first != second:
            raise RuntimeConfigurationError("Runtime configuration changed during inspection")
        return first
