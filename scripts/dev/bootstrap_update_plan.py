"""Conservative, read-only global update planner for the existing healthy stack."""
import argparse
from contextlib import contextmanager, redirect_stdout, redirect_stderr
from dataclasses import asdict, dataclass
import fcntl
import io
import os
import stat
import sys

if __package__:
    from . import bootstrap_update_baseline as baseline, bootstrap_update_checks as checks
    from . import bootstrap_update_fingerprint as fingerprints, bootstrap_update_identity as identity
    from . import bootstrap_update_inventory as inventory, bootstrap_update_runtime as runtime
else:
    import bootstrap_update_baseline as baseline
    import bootstrap_update_checks as checks
    import bootstrap_update_fingerprint as fingerprints
    import bootstrap_update_identity as identity
    import bootstrap_update_inventory as inventory
    import bootstrap_update_runtime as runtime


class PlanError(RuntimeError):
    pass


@dataclass(frozen=True)
class Plan:
    decisions: tuple
    blockers: tuple
    notices: tuple

    @property
    def allowed(self):
        return (not self.blockers and tuple(d.service for d in self.decisions) == identity.SERVICES
                and all(d.action is not identity.Action.BLOCK for d in self.decisions))


def plan(current, reviewed, *, inventories, builds, readiness, database_ready, optional):
    """All gates must pass; one unsafe service blocks the entire update."""
    drift = baseline.compare(current, reviewed)
    blockers, notices, decisions = [], [], []
    if drift is identity.Drift.UNKNOWN:
        blockers.append("Trusted update baseline missing; explicit operator review required")
    elif drift is identity.Drift.CHANGED:
        blockers.append("Reviewed configuration, resource or container lifecycle evidence changed")
    if database_ready is not True:
        blockers.append("Prisma migration history or grants not ready; reviewed database workflow required")
    expected = set(identity.SERVICES)
    if set(inventories) != expected or set(builds) != expected or set(readiness) != expected:
        raise PlanError("Incomplete application update evidence")
    if (not isinstance(optional, checks.OptionalUI) or optional.prisma not in ("absent", "stopped", "running")
            or optional.vault not in ("absent", "stopped", "running") or not identity.digest(optional.evidence)):
        raise PlanError("Optional UI evidence incomplete")
    records = {row.service: row for row in current.containers if row.project == identity.PROJECT}
    for service in identity.SERVICES:
        inv, build, record = inventories[service], builds[service], records[service]
        if (inv.service != service or build.service != service or build.base_image_id != inv.base_image_id
                or build.platform != inv.platform or inv.container is None
                or inv.container.id != record.container_id or inv.container.image != record.image_id):
            raise PlanError("Application inventory changed or mismatched build evidence")
        decision = identity.decide(service, desired=build.digest, platform=inv.platform,
                                   container=inv.container, running_image=inv.running_image,
                                   tagged_image=inv.tagged_image, drift=drift, ready=readiness[service])
        decisions.append(decision)
        if decision.action is identity.Action.BLOCK:
            blockers.append(f"{service}: {decision.reason}")
    backend = next(d for d in decisions if d.service == "backend")
    if backend.action in (identity.Action.BUILD_RECREATE, identity.Action.RECREATE):
        if optional.prisma == "running":
            blockers.append("Running Prisma Studio depends on backend image; disable it before updating backend")
        elif optional.prisma == "stopped":
            notices.append("Stopped Prisma Studio may retain an outdated image; reviewed UI maintenance required")
    if blockers:
        decisions = [identity.Decision(d.service, identity.Action.BLOCK,
                                       d.reason if d.action is identity.Action.BLOCK else "Global safety gate blocked update",
                                       d.old_image) for d in decisions]
    return Plan(tuple(decisions), tuple(blockers), tuple(notices))


@dataclass(frozen=True)
class BaselineReview:
    plan: Plan
    digest: str
    recorded: bool = False


def initial_review(current, reviewed, *, inventories, builds, readiness, database_ready, optional):
    """Produce a review token, never silently enroll the observed runtime."""
    if reviewed is not None:
        raise PlanError("Existing baseline retained; reviewed replacement is not supported")
    proposed = plan(current, current, inventories=inventories, builds=builds,
                    readiness=readiness, database_ready=database_ready, optional=optional)
    if not proposed.allowed:
        raise PlanError("Initial baseline safety checks blocked: " + "; ".join(proposed.blockers))
    token = runtime.digest({"baseline": asdict(current), "optional": asdict(optional),
                            "inventories": {s: asdict(inventories[s]) for s in identity.SERVICES},
                            "builds": {s: asdict(builds[s]) for s in identity.SERVICES}})
    return BaselineReview(proposed, token)


def record_review(state, current, review, expected):
    if not identity.digest(expected) or review.digest != expected:
        raise PlanError("Reviewed evidence changed; run baseline review again")
    baseline.record_initial(state, current, attestation=baseline.ATTESTATION)
    if baseline.load(state) != current:
        raise PlanError("Baseline write not verified; inspect local state before retrying")
    return BaselineReview(review.plan, review.digest, recorded=True)


def verify_lock(meta, label, *, private):
    if not stat.S_ISREG(meta.st_mode):
        raise PlanError(f"{label}: expected a regular lifecycle lock file")
    if meta.st_uid != os.getuid():
        raise PlanError(f"{label}: lifecycle lock must be owned by the current user")
    if meta.st_nlink != 1:
        raise PlanError(f"{label}: lifecycle lock must have exactly one hardlink")
    mode = stat.S_IMODE(meta.st_mode)
    if mode & (0o077 if private else 0o022):
        required = "no group/other access" if private else "no group/other write access"
        raise PlanError(f"{label}: unsafe lifecycle lock permissions ({mode:04o}); require {required}")


@contextmanager
def planning_locks(state, migration):
    """Acquire existing lock inodes without creating or changing any files."""
    directory = baseline.directory_fd(state)
    handles = []
    flags = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK
    locks = (("unified-startup.lock", directory, True, "Unified startup lock"),
             (str(migration), None, False, "Migration lock (run-migrations.sh)"))
    try:
        for path, parent, private, label in locks:
            try:
                fd = os.open(path, flags, dir_fd=parent)
            except OSError:
                raise PlanError(f"{label}: cannot safely open existing lifecycle lock") from None
            handles.append((fd, path, parent, private, label))
            verify_lock(os.fstat(fd), label, private=private)
            try:
                fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                raise PlanError(f"{label}: another startup, update or migration workflow is running") from None
        yield
        for fd, path, parent, private, label in handles:
            meta = os.fstat(fd)
            if not os.path.samestat(meta, os.stat(path, dir_fd=parent, follow_symlinks=False)):
                raise PlanError(f"{label}: lifecycle lock identity changed during planning")
            verify_lock(meta, label, private=private)
    except OSError:
        raise PlanError("Existing lifecycle locks unavailable or changed; review initialized runtime") from None
    finally:
        for fd, _, _, _, _ in reversed(handles):
            os.close(fd)
        os.close(directory)


def step(label, callback):
    """Hide raw child output and errors; only our reviewed diagnostic is public."""
    try:
        with redirect_stdout(io.StringIO()), redirect_stderr(io.StringIO()):
            return callback()
    except (PlanError, checks.CheckError, baseline.BaselineError, runtime.RuntimeConfigurationError,
            inventory.InventoryError, fingerprints.FingerprintError, identity.IdentityError) as exc:
        raise PlanError(f"{label}: {exc}") from None
    except Exception as exc:
        raise PlanError(f"{label}: existing guard failed ({type(exc).__name__}); inspect locally") from None


def local_plan(mode="plan", expected=None):
    if os.geteuid() == 0 or any(os.environ.get(key) for key in ("DOCKER_HOST", "DOCKER_CONTEXT")):
        raise PlanError("Use the ordinary user and local Docker context without overrides")
    with inventory.legacy_module_path():
        return _local_plan(mode, expected)


def _local_plan(mode="plan", expected=None):
    # Existing helpers deliberately use script-style imports. Do not call their
    # transitive check/main/apply modes: some use temporary Docker containers.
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
    import bootstrap_grafana_https as grafana_https
    import bootstrap_migrations as migrations
    import bootstrap_prisma_ui as prisma
    import bootstrap_vault_ui as vault_ui

    root = pg.ROOT
    state = pg.STATE
    if not state.is_absolute() or state == root or root in state.parents:
        raise PlanError("Update state must be outside the checkout")

    def read(*args):
        return pg.call(["docker", *args], timeout=30)

    def daemon_id():
        endpoint = inventory.decode(read("context", "inspect", "--format", "{{json .Endpoints.docker}}"))
        if not isinstance(endpoint, dict) or endpoint.get("Host") != "unix:///var/run/docker.sock":
            raise PlanError("Expected local Docker Unix socket")
        value = read("info", "--format", "{{.ID}}").decode("ascii").strip()
        if not value or len(value) > 128 or any(c.isspace() for c in value):
            raise PlanError("Docker daemon identity unavailable")
        return runtime.digest(value)

    guards = {"vault": vault.verify_identity, "postgres": pg.verify_identity,
              "vault-backend-agent": agent.verify_identity, "backend": backend.verify_identity,
              "frontend": frontend.verify_identity, "nginx": nginx.verify_identity,
              "prometheus": prometheus.verify_identity, "grafana": grafana.verify_identity,
              "vault-grafana-agent": grafana_agent.verify_identity}

    def guard(project, service, item):
        if service in support.SERVICES:
            support.verify_identity(service, item)
        else:
            guards[service](item)

    def optional_ui(current):
        prisma.verify_source()
        vault_ui.verify_source()
        items = prisma.inventory(pg.configuration.load().prisma_ui_port)
        gateway = vault_ui.inspect()
        enabled = vault_ui.desired_enabled()
        if gateway is not None:
            vault_ui.verify_identity(gateway)
            vault_ui.verify_network(vault_ui.PRIVATE, runtime.VAULT, True)
            vault_ui.verify_network(vault_ui.EDGE, vault_ui.PROJECT, False)
        optional = checks.optional_state(items, gateway, enabled)
        if optional.prisma == "running":
            deployed = next(row.image_id for row in current.containers if row.service == "backend")
            if items["studio"]["Image"] != deployed:
                raise PlanError("Running Prisma Studio image differs from backend")
        return optional

    def capture():
        models = {}
        for project, (path, _) in runtime.PROJECTS.items():
            runtime.verify_manifest(root, project)
            models[project] = resources.compose_model(project, path)
            runtime.verify_manifest(root, project)
        for project, (_, services) in runtime.PROJECTS.items():
            names = read("container", "ls", "--filter", f"label=com.docker.compose.project={project}",
                         "--format", "{{.Names}}").decode("utf-8").splitlines()
            if set(names) != {f"{project}-{service}-1" for service in services} or len(names) != len(services):
                raise PlanError("Unexpected running core project inventory; review recovery or extra services")
        current = checks.capture_stack(root, daemon=daemon_id(), tls=state / "tls", models=models,
                                       get_container=lambda p, s: pg.exact_container(f"{p}-{s}-1"),
                                       guard=guard, read=read, resources=resources)
        protected = {checks.reference(models[row.project], row.service): row.image_id
                     for row in current.containers if row.service not in identity.SERVICES}
        # Shared external images must have one consistent immutable identity.
        for row in current.containers:
            if row.service not in identity.SERVICES and protected[checks.reference(models[row.project], row.service)] != row.image_id:
                raise PlanError("Protected services use inconsistent image identities")
        if inventory.image_tags(read, protected) != protected:
            raise PlanError("Protected local image tags differ from deployed images")
        inv, builds = {}, {}
        for service in identity.SERVICES:
            inv[service] = step(service + " inventory", lambda: inventory.capture_local(service))
            item = inv[service]
            builds[service] = step(service + " build inputs", lambda: fingerprints.fingerprint(
                root, service, base_image_id=item.base_image_id, platform=item.platform))
        return current, inv, builds, optional_ui(current)

    def readiness(optional):
        vault.verify_topology(vault.status(tries=1), require_ready=True)
        pg.verify_database(pg.NAME)
        database = checks.migration_ready(migrations.migration_state)
        backend.verify_http_health()
        support.probe_services()
        frontend.probe_http()
        nginx.verify_routes()
        prometheus.probe_http()
        grafana.probe_http()
        grafana_https.check()
        if optional.prisma == "running":
            prisma.probe(pg.configuration.load().prisma_ui_port)
        if optional.vault == "running":
            vault_ui.probe_ui()
        return database

    with planning_locks(state, pg.LOCK):
        reviewed = baseline.load(state)
        first = step("Capture reviewed runtime evidence", capture)
        database = step("Read-only database and application readiness", lambda: readiness(first[3]))
        second = step("Recheck runtime and build inputs", capture)
        if first != second or reviewed != baseline.load(state):
            raise PlanError("Runtime, build inputs or baseline changed during planning")
        current, inv, builds, optional = second
        options = dict(inventories=inv, builds=builds, readiness={s: True for s in identity.SERVICES},
                       database_ready=database, optional=optional)
        if mode == "plan":
            return plan(current, reviewed, **options)
        review = initial_review(current, reviewed, **options)
        if mode == "review-baseline":
            return review
        if mode == "record-baseline":
            return record_review(state, current, review, expected)
        raise PlanError("Unsupported update planning mode")


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", nargs="?", default="plan",
                        choices=("plan", "review-baseline", "record-baseline"))
    parser.add_argument("--expect", help="Exact digest from a separately reviewed baseline")
    args = parser.parse_args(argv)
    if args.mode == "record-baseline":
        if not identity.digest(args.expect):
            parser.error("record-baseline requires --expect with the reviewed digest")
    elif args.expect is not None:
        parser.error("--expect is only valid for record-baseline")
    print("=== Unified development update plan ===", flush=True)
    try:
        if args.mode == "record-baseline":
            if not sys.stdin.isatty() or not sys.stdout.isatty():
                raise PlanError("Interactive operator review required to record a baseline")
            print("Only record after independently reviewing the deployed configuration and Prisma schema.")
            print("A healthy runtime and matching current files do not prove which bind contents were loaded.")
            if input("Type REVIEWED-UPDATE-BASELINE to record the initial baseline: ").strip() != baseline.ATTESTATION:
                raise PlanError("Baseline review cancelled")
        result = step("Update planning", lambda: local_plan(args.mode, args.expect))
        if isinstance(result, BaselineReview):
            print("NOTICE: Current evidence is not proof of historically loaded bind contents or schema compatibility.")
            print("NOTICE: Independently review protected configuration and database schema before enrollment.")
            print("Review digest: " + result.digest)
            if result.recorded:
                print("RESULT: INITIAL BASELINE RECORDED (no deployment applied)")
                return 0
            print("NOTICE: Hypothetical plan only; baseline has not been recorded.")
            for decision in result.plan.decisions:
                print(f"{decision.action.value}: {decision.service} — {decision.reason}")
            print("RESULT: BASELINE REVIEW READY (no changes applied)")
            return 0
        for decision in result.decisions:
            print(f"{decision.action.value}: {decision.service} — {decision.reason}")
        for reason in result.notices:
            print("NOTICE: " + reason)
        for reason in result.blockers:
            print("BLOCK: " + reason)
        print("RESULT: UPDATE PLAN READY (no changes applied)" if result.allowed else
              "RESULT: UPDATE BLOCKED (no changes applied)")
        return 0 if result.allowed else 1
    except (PlanError, EOFError, KeyboardInterrupt) as exc:
        reason = str(exc) if isinstance(exc, PlanError) else "Operator review cancelled"
        print(f"BLOCK: {reason}", file=sys.stderr)
        print("RESULT: UPDATE BLOCKED (no deployment applied)", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
