"""Read-only evidence for update planning; no provisioning or temporary containers."""
from dataclasses import asdict, dataclass
import hashlib
import os
from pathlib import Path, PurePosixPath
import stat

if __package__:
    from . import bootstrap_update_baseline as baseline, bootstrap_update_identity as identity
    from . import bootstrap_update_runtime as runtime, bootstrap_update_inventory as inventory
else:
    import bootstrap_update_baseline as baseline
    import bootstrap_update_identity as identity
    import bootstrap_update_runtime as runtime
    import bootstrap_update_inventory as inventory


class CheckError(RuntimeError):
    pass


@dataclass(frozen=True)
class OptionalUI:
    prisma: str
    vault: str
    evidence: str


# Extra public inputs not covered by the core service bind inventory. No secrets.
PROTECTED_FILES = {
    runtime.APP: ("infra/docker/postgres/Dockerfile", "infra/prisma/ui/compose.yml",
                  "infra/prisma/ui/haproxy.cfg"),
    runtime.VAULT: ("infra/vault/ui/compose.yml", "infra/vault/ui/haproxy.cfg",
                    "infra/vault/policies/backend-readonly.hcl", "infra/vault/policies/grafana-readonly.hcl",
                    "infra/vault/policies/migrator-readonly.hcl",
                    "infra/vault/policies/postgres-provisioner-readonly.hcl"),
}
HEALTH_REQUIRED = {"postgres", "backend", "graph-engine", "vault-backend-agent", "vault-grafana-agent"}


def public_file(root, source):
    if source not in {p for paths in PROTECTED_FILES.values() for p in paths}:
        raise CheckError("Unreviewed protected configuration source")
    fds = []
    try:
        fds.append(os.open(root, runtime.DIR_FLAGS))
        parts = PurePosixPath(source).parts
        for part in parts[:-1]:
            fds.append(os.open(part, runtime.DIR_FLAGS, dir_fd=fds[-1]))
        parent, name = fds[-1], parts[-1]
        before = os.stat(name, dir_fd=parent, follow_symlinks=False)
        if not stat.S_ISREG(before.st_mode) or before.st_nlink != 1 or before.st_size > 1024 * 1024:
            raise CheckError("Unsafe protected configuration file")
        with os.fdopen(os.open(name, runtime.FILE_FLAGS, dir_fd=parent), "rb") as stream:
            if runtime.signature(os.fstat(stream.fileno())) != runtime.signature(before):
                raise CheckError("Protected configuration changed during inspection")
            raw = stream.read(1024 * 1024 + 1)
            if (runtime.signature(os.fstat(stream.fileno())) != runtime.signature(before)
                    or runtime.signature(os.stat(name, dir_fd=parent, follow_symlinks=False)) != runtime.signature(before)):
                raise CheckError("Protected configuration changed during inspection")
        return (source, stat.S_IMODE(before.st_mode), hashlib.sha256(raw).hexdigest())
    except OSError:
        raise CheckError("Cannot safely inspect protected configuration") from None
    finally:
        for fd in reversed(fds):
            os.close(fd)


def env_map(entries):
    if entries is None:
        return {}
    if not isinstance(entries, list):
        raise CheckError("Invalid runtime environment metadata")
    result = {}
    for entry in entries:
        if not isinstance(entry, str):
            raise CheckError("Invalid runtime environment entry")
        key, sep, value = entry.partition("=")
        if not key or not sep or key in result:
            raise CheckError("Ambiguous runtime environment")
        result[key] = value
    return result


def vector(value):
    if value is None:
        return ()
    if not isinstance(value, list) or any(not isinstance(x, str) for x in value):
        raise CheckError("Unreviewed runtime command representation")
    return tuple(value)


def same_vector(actual, expected, *, compose_escape=False):
    # Compose JSON can escape literal dollars for re-use as a Compose source.
    current, wanted = vector(actual), vector(expected)
    return current == wanted or (compose_escape and current == tuple(x.replace("$$", "$") for x in wanted))


def reference(model, service):
    spec = model["services"][service]
    return spec.get("image") or f"{model['name']}-{service}:latest"


def options(value):
    if value is None:
        return set()
    if not isinstance(value, list) or any(not isinstance(v, str) for v in value):
        raise CheckError("Invalid runtime security options")
    return set(value)


def verify_process(model, service, item, image):
    """Compare reviewed Compose settings with the actual container and image defaults.

    Never persist or print environment entries or command strings. Existing
    service-specific identity guards remain mandatory. This is not proof of
    loaded bind contents or of every Docker default/security setting.
    """
    spec = model["services"][service]
    cfg, host, defaults = item.get("Config"), item.get("HostConfig"), image.get("Config")
    if not all(isinstance(part, dict) for part in (cfg, host, defaults)) or image.get("Id") != item.get("Image"):
        raise CheckError("Runtime image configuration unverified")
    expected_ref = reference(model, service)
    if cfg.get("Image") not in (expected_ref, expected_ref.removesuffix(":latest")):
        raise CheckError("Runtime image reference differs from Compose")
    expected_env = env_map(defaults.get("Env")) | spec.get("environment", {})
    if env_map(cfg.get("Env")) != expected_env:
        raise CheckError("Runtime environment differs from reviewed Compose and image defaults")
    for model_key, config_key in (("user", "User"), ("working_dir", "WorkingDir")):
        if (cfg.get(config_key) or "") != (spec.get(model_key, defaults.get(config_key)) or ""):
            raise CheckError("Runtime user or working directory differs")
    entrypoint = spec.get("entrypoint")
    expected_entrypoint = defaults.get("Entrypoint") if entrypoint is None else entrypoint
    expected_cmd = spec.get("command")
    if expected_cmd is None and entrypoint is None:
        expected_cmd = defaults.get("Cmd")
    if (not same_vector(cfg.get("Entrypoint"), expected_entrypoint, compose_escape=entrypoint is not None)
            or not same_vector(cfg.get("Cmd"), expected_cmd, compose_escape=spec.get("command") is not None)):
        raise CheckError("Runtime command or entrypoint differs")
    wanted_health = spec.get("healthcheck") or {}
    default_health = defaults.get("Healthcheck") or {}
    expected_test = wanted_health.get("test", default_health.get("Test"))
    if wanted_health.get("disable") is True:
        expected_test = ["NONE"]
    if not same_vector((cfg.get("Healthcheck") or {}).get("Test"), expected_test,
                       compose_escape="test" in wanted_health):
        raise CheckError("Runtime healthcheck command differs")
    if (host.get("Privileged") is not spec.get("privileged", False)
            or host.get("ReadonlyRootfs") is not spec.get("read_only", False)
            or host.get("Devices") or host.get("DeviceRequests") or host.get("PublishAllPorts")
            or host.get("PidMode") or host.get("UsernsMode")
            or host.get("IpcMode") not in (None, "", "private")):
        raise CheckError("Runtime privilege settings differ")
    for model_key, inspect_key in (("cap_add", "CapAdd"), ("cap_drop", "CapDrop"), ("group_add", "GroupAdd"),
                                   ("security_opt", "SecurityOpt")):
        expected, actual = options(spec.get(model_key)), options(host.get(inspect_key))
        if model_key.startswith("cap_"):
            expected, actual = {v.upper() for v in expected}, {v.upper() for v in actual}
        if expected != actual:
            raise CheckError("Runtime capabilities, groups or security options differ")
    wanted_tmpfs = {}
    for value in spec.get("tmpfs") or []:
        target, _, flags = value.partition(":")
        wanted_tmpfs[target] = set(flags.split(",")) if flags else set()
    actual_tmpfs = {target: set(flags.split(",")) if flags else set()
                    for target, flags in (host.get("Tmpfs") or {}).items()}
    if wanted_tmpfs != actual_tmpfs:
        raise CheckError("Runtime tmpfs configuration differs")
    expected_restart = spec.get("restart", "no")
    if ((host.get("RestartPolicy") or {}).get("Name") or "no") != expected_restart:
        raise CheckError("Runtime restart policy differs")
    networks = spec.get("networks") or {"default": {}}
    expected_networks = {model["networks"][key]["name"] for key in networks}
    if set((item.get("NetworkSettings") or {}).get("Networks") or {}) != expected_networks:
        raise CheckError("Runtime network attachments differ")
    expected_ports = {}
    for port in spec.get("ports", []):
        key = f"{port['target']}/{port.get('protocol', 'tcp')}"
        expected_ports.setdefault(key, []).append((port.get("host_ip", ""), str(port["published"])))
    actual_ports = {key: [(p.get("HostIp", ""), p["HostPort"]) for p in values]
                    for key, values in (host.get("PortBindings") or {}).items()}
    if {k: sorted(v) for k, v in expected_ports.items()} != {k: sorted(v) for k, v in actual_ports.items()}:
        raise CheckError("Runtime published ports differ")
    expected_mounts = {}
    for mount in spec.get("volumes", []):
        kind, target = mount["type"], mount["target"]
        if kind == "tmpfs":
            continue
        source = mount["source"] if kind == "bind" else model["volumes"][mount["source"]]["name"]
        expected_mounts[target] = (kind, source, not mount.get("read_only", False))
    actual_mounts = {}
    for mount in item.get("Mounts", []):
        kind, target = mount.get("Type"), mount.get("Destination")
        if kind == "tmpfs":
            continue
        if target in actual_mounts:
            raise CheckError("Repeated runtime mount target")
        source = mount.get("Name") if kind == "volume" else mount.get("Source")
        actual_mounts[target] = (kind, source, mount.get("RW"))
    for target, wanted in expected_mounts.items():
        if actual_mounts.get(target) != wanted:
            raise CheckError("Runtime mount source or permissions differ")
    for target in actual_mounts.keys() - expected_mounts.keys():
        kind, source, writable = actual_mounts[target]
        if (kind != "volume" or target not in (defaults.get("Volumes") or {})
                or not identity.digest(source) or writable is not True):
            raise CheckError("Unexpected runtime mount")


def container_evidence(project, service, item):
    state = item.get("State") or {}
    if (state.get("Running") is not True or state.get("Status") != "running"
            or any(state.get(key) is not False for key in ("Paused", "Restarting", "Dead", "OOMKilled"))):
        raise CheckError("Core service is not safely running; use reviewed recovery")
    health = state.get("Health")
    if (health is not None and (not isinstance(health, dict) or health.get("Status") != "healthy")
            or service in HEALTH_REQUIRED and health is None):
        raise CheckError("Core service health is not ready")
    created, started, count = item.get("Created"), state.get("StartedAt"), item.get("RestartCount")
    if not all(isinstance(x, str) and x for x in (created, started)) or type(count) is not int or count < 0:
        raise CheckError("Runtime lifecycle metadata incomplete")
    return baseline.ContainerEvidence(project, service, item.get("Id"), item.get("Image"),
                                      runtime.security_digest(item), runtime.digest((created, started, count)))


def resource_evidence(resources):
    rows = []
    for kind, manifest in (("network", resources.NETWORKS), ("volume", resources.VOLUMES)):
        found = resources.inspect_many(kind, manifest)
        if set(found) != set(manifest) or any(item is None for item in found.values()):
            raise CheckError("Managed Docker resources missing; use reviewed recovery")
        for name, item in sorted(found.items()):
            if kind == "network":
                resources.validate_existing_network(name, item)
                fields = ("Id", "Created", "Driver", "Internal", "IPAM", "Scope", "Options")
                if not identity.digest(item.get("Id")) or not item.get("Created"):
                    raise CheckError("Network lifecycle identity incomplete")
            else:
                resources.validate_existing_volume(name, item)
                fields = ("CreatedAt", "Driver", "Mountpoint", "Scope")
                if not item.get("CreatedAt") or not item.get("Mountpoint") or item.get("Options"):
                    raise CheckError("Volume lifecycle identity or options unverified")
            rows.append((kind, name, {key: item.get(key) for key in fields}))
    return runtime.digest(rows)


def capture_stack(root, *, daemon, tls, models, get_container, guard, read, resources):
    desired, actual = [], []
    for project in sorted(runtime.PROJECTS):
        model = models[project]
        evidence = runtime.desired_project(root, model, tls=tls)
        extras = [public_file(root, path) for path in PROTECTED_FILES[project]]
        desired.append((project, runtime.digest((asdict(evidence), extras))))
        for service in sorted(runtime.PROJECTS[project][1]):
            item = get_container(project, service)
            if not isinstance(item, dict):
                raise CheckError(f"Core container missing: {service}")
            try:
                guard(project, service, item)
                image = inventory.inspect_id(read, item.get("Image"))
                verify_process(model, service, item, image)
                actual.append(container_evidence(project, service, item))
            except (CheckError, inventory.InventoryError, runtime.RuntimeConfigurationError) as exc:
                raise CheckError(f"{service}: {exc}") from None
            except Exception as exc:
                raise CheckError(f"{service}: existing identity guard failed ({type(exc).__name__})") from None
    return baseline.valid(baseline.Evidence(str(root), daemon, tuple(desired), tuple(actual),
                                           resource_evidence(resources)))


def optional_state(prisma_items, vault_item, vault_enabled):
    """Classify independently guarded optional UIs; incomplete pairs block."""
    def state(item):
        if item is None:
            return "absent"
        if not identity.digest(item.get("Id")) or not identity.image_id(item.get("Image")):
            raise CheckError("Optional UI identity unverified")
        status = item.get("State") or {}
        if any(status.get(key) is not False for key in ("Paused", "Restarting", "Dead", "OOMKilled")):
            raise CheckError("Optional UI state unsafe")
        if status.get("Running") is True and status.get("Status") == "running":
            return "running"
        if status.get("Running") is False and status.get("Status") in ("created", "exited"):
            return "stopped"
        raise CheckError("Optional UI state unsafe")

    if set(prisma_items) != {"gateway", "studio"}:
        raise CheckError("Prisma UI inventory incomplete")
    states = {state(item) for item in prisma_items.values()}
    if len(states) != 1:
        raise CheckError("Prisma UI pair incomplete; review before updating")
    prisma = states.pop()
    vault = state(vault_item)
    if type(vault_enabled) is not bool or vault_enabled != (vault == "running"):
        raise CheckError("Vault UI intent differs from runtime")
    records = [(name, item["Id"], item["Image"], state(item))
               for name, item in sorted(prisma_items.items()) if item is not None]
    if vault_item is not None:
        records.append(("vault-ui", vault_item["Id"], vault_item["Image"], vault))
    return OptionalUI(prisma, vault, runtime.digest(records))


def migration_ready(check):
    """Use the existing read-only SQL history/grants validation, never migrate."""
    state = check()
    if state not in ("ready", "pending"):
        raise CheckError("Database compatibility unverified")
    return state == "ready"
