"""Copy the working tree, not HEAD, to a private, secret-excluding snapshot.

Only Git-listed tracked and non-ignored untracked regular files are copied.
Git is used read-only. Never mount the live checkout into an offline test.
"""
import hashlib
import os
from pathlib import Path, PurePosixPath
import shutil
import stat
import subprocess

from scripts.dev import configuration


TEMPLATE = Path("config/.env.example")
LOCAL = Path("config/.env")
SYNTHETIC = """DEV_DOMAIN=localhost
DEV_HTTP_PORT=8080
DEV_HTTPS_PORT=8443
DEV_VAULT_UI_PORT=8200
DEV_PRISMA_UI_PORT=5555
SESSION_TTL_HOURS=168
COOKIE_SECURE=true
GITHUB_CLIENT_ID=
"""
GENERATED = {"node_modules", "__pycache__", ".pytest_cache", ".venv", ".test-results", ".git"}
BUILD_ROOTS = ((), ("frontend",), ("backend",), ("services", "collector"), ("services", "graph-engine"))


class SnapshotError(RuntimeError):
    pass


def git(root, *args):
    env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
    env["GIT_OPTIONAL_LOCKS"] = "0"
    return subprocess.check_output(
        ["git", "--no-pager", *args], cwd=root, env=env,
        stderr=subprocess.DEVNULL, timeout=30,
    )


def excluded(path):
    """Known generated outputs; secrets are rejected, not silently copied."""
    return (any(part in GENERATED for part in path.parts)
            or any(path.parts[:len(prefix)] == prefix and len(path.parts) > len(prefix)
                   and path.parts[len(prefix)] in {"dist", "build", "coverage"} for prefix in BUILD_ROOTS)
            or path.parts[:4] == ("backend", "src", "generated", "prisma")
            or path.parts[:3] == ("infra", "nginx", "certs")
            or path.suffix in (".pyc", ".pyo", ".tsbuildinfo", ".log"))


def sensitive(path):
    name = path.name.lower()
    return (name == ".env" or (name.startswith(".env.") and name != ".env.example")
            or name in {"vault-init.json", ".npmrc", ".netrc", ".git-credentials", "id_rsa", "id_ed25519"}
            or name.endswith((".key", ".p12", ".pfx", "-key.pem", ".kdbx"))
            or any(p.lower() in {".ssh", ".aws", ".gnupg", ".docker"} for p in path.parts))


def copy_snapshot(root, dest, template_config):
    """Return provenance of the copied tree; abort on unsafe or changing inputs."""
    root = root.resolve()
    if Path(os.fsdecode(git(root, "rev-parse", "--show-toplevel").rstrip(b"\n"))).resolve() != root:
        raise SnapshotError("Run from the repository root")
    head = git(root, "rev-parse", "HEAD").decode().strip()
    paths = sorted(set(git(root, "ls-files", "-z", "--cached", "--others",
                           "--exclude-standard").split(b"\0")) - {b""})
    dest.mkdir(mode=0o755)
    dest.chmod(0o755)
    digest = hashlib.sha256()
    count = 0
    for raw in paths:
        relative = PurePosixPath(os.fsdecode(raw))
        if relative.is_absolute() or ".." in relative.parts or not relative.parts:
            raise SnapshotError("Unsafe Git path")
        if excluded(relative):
            continue
        if sensitive(relative):
            raise SnapshotError(f"Refusing potentially private tracked/untracked file: {relative}")
        source = root / relative
        # Do not follow symlinked directories or files, even for an untracked path.
        for parent in (source, *source.parents):
            if parent == root:
                break
            if parent.is_symlink():
                raise SnapshotError(f"Symlink in source path: {relative}")
        try:
            before = source.lstat()
        except FileNotFoundError:
            continue  # working-tree deletion, not the old HEAD contents
        if not stat.S_ISREG(before.st_mode):
            raise SnapshotError(f"Non-regular source (including submodule): {relative}")
        target = dest / relative
        target.parent.mkdir(parents=True, exist_ok=True)
        flags = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK
        with os.fdopen(os.open(source, flags), "rb") as stream:
            opened = os.fstat(stream.fileno())
            if (opened.st_dev, opened.st_ino, opened.st_size, opened.st_mtime_ns) != (
                before.st_dev, before.st_ino, before.st_size, before.st_mtime_ns
            ):
                raise SnapshotError(f"Source changed during snapshot: {relative}")
            with target.open("xb") as output:
                shutil.copyfileobj(stream, output)
            after = os.fstat(stream.fileno())
        if (after.st_size, after.st_mtime_ns, after.st_ctime_ns) != (
                before.st_size, before.st_mtime_ns, before.st_ctime_ns):
            raise SnapshotError(f"Source changed during snapshot: {relative}")
        mode = 0o755 if before.st_mode & 0o111 else 0o644
        target.chmod(mode)
        # Hash source paths and contents, including the original public template.
        digest.update(raw + b"\0" + str(mode).encode() + b"\0")
        with target.open("rb") as stream:
            digest.update(hashlib.file_digest(stream, "sha256").digest())
        count += 1
    for directory in dest.rglob("*"):
        if directory.is_dir():
            directory.chmod(0o755)
    template = dest / TEMPLATE
    if not template.is_file():
        raise SnapshotError("Public configuration template config/.env.example missing")
    # Reject invalid templates before any Docker build or mount. The real local
    # dotenv is never read: ignored files are absent from Git's inventory and
    # a force-added private dotenv is rejected by sensitive() above.
    try:
        configuration.load(template)
    except configuration.ConfigurationError as exc:
        raise SnapshotError(f"Invalid public configuration template: {exc}") from None
    # Keep the original template only for the separate offline schema check.
    # Both files in the test snapshot contain synthetic settings. They must be
    # readable by the isolated, non-root test container (UID 10001).
    shutil.copyfile(template, template_config)
    template_config.chmod(0o644)
    template.write_text(SYNTHETIC, encoding="utf-8")
    template.chmod(0o644)
    with (dest / LOCAL).open("x", encoding="utf-8") as stream:
        stream.write(SYNTHETIC)
    (dest / LOCAL).chmod(0o644)
    if git(root, "rev-parse", "HEAD").decode().strip() != head:
        raise SnapshotError("HEAD changed during snapshot")
    return {"head": head, "source_sha256": digest.hexdigest(), "files": count,
            "source": "working tree (tracked + non-ignored untracked files)"}


def test_inventory(source):
    """Detect new test files outside the explicit adapters instead of ignoring them."""
    inventory = []
    unknown = []
    for path in sorted(source.rglob("*")):
        if not path.is_file():
            continue
        relative = path.relative_to(source).as_posix()
        name = path.name
        parent = path.parent.relative_to(source).as_posix()
        if name.startswith("test_") and name.endswith(".py"):
            covered = (parent in {"scripts/dev", "tests/dev", "tests/benchmarks", "tests/runner", "infra/vault/scripts", "demo-lab"}
                       or relative.startswith("services/graph-engine/tests/")
                       or relative == "infra/postgres/test_fresh_provisioning.py")
        elif any(token in name for token in (".test.", ".spec.", ".e2e-spec.")):
            covered = ((relative.startswith("frontend/tests/") and name.endswith(".test.mjs"))
                       or (relative.startswith("backend/test/") and name.endswith((".spec.ts", ".e2e-spec.ts")))
                       or (relative.startswith("services/collector/test/") and name.endswith(".spec.ts"))
                       or relative == "backend/scripts/demo-watch-format.test.mjs"
                       or relative == "infra/monitoring/prometheus/tests/demo-lab.test.yml")
        elif relative.startswith("tests/integration/") and name.endswith(".sh"):
            covered = relative == "tests/integration/test_incident_acl.sh"
        else:
            continue
        inventory.append(relative)
        if not covered:
            unknown.append(relative)
    if unknown:
        raise SnapshotError("Unregistered test files: " + ", ".join(unknown))
    return inventory
