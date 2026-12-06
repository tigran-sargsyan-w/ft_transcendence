"""Read-only build fingerprints and private snapshots for reviewed dev images.

This is deliberately not a Dockerfile parser. Unknown build/ignore contracts
must be reviewed before use. The caller must independently verify the effective
Compose build model, pin the base image and check the resulting image identity.
"""
from contextlib import contextmanager, ExitStack
from dataclasses import dataclass
from fnmatch import fnmatchcase
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import tempfile


SCHEMA = 1
NODE = "node:22-bookworm-slim"
PYTHON = "python:3.12-slim-bookworm"


class FingerprintError(RuntimeError):
    pass


@dataclass(frozen=True)
class Contract:
    context: str
    base: str
    dockerfile: str
    ignore: str
    patterns: tuple
    files: tuple
    directories: tuple = ()
    copy_all: bool = False


NODE_IGNORES = ("node_modules", "dist", "coverage", "*.log", "*.tsbuildinfo")
MANIFESTS = ("package.json", "package-lock.json")
# Digests of the reviewed control files (trailing LF is normalized for review
# only; the actual bytes still participate in the build fingerprint).
CONTRACTS = {
    "frontend": Contract(
        "frontend", NODE,
        "89222c6d948ca4a55e917272dd966b7dd96e86520dfff50b7fe0585c8ef6b59c",
        "bd4323b5c4f4996cbc754adcdb39475b1f24f329687d3fc1a52775d5c0a61abe",
        NODE_IGNORES, MANIFESTS, copy_all=True),
    "backend": Contract(
        "backend", NODE,
        "7a8400d08618620d768fef9c1d278beb93853807f5fb72c62d93b2550908ccee",
        "9320faf30e6919464b0f07c0eefdbc3a2837bfd07beee8617d7016611ca6afb9",
        NODE_IGNORES + (".env",), MANIFESTS, copy_all=True),
    "collector": Contract(
        "services/collector", NODE,
        "3fe3bb3efb6d91fe438bf1f05626b473b5c90cb89e48dda685dd089fe7f0af00",
        "cd648c4d7b86df7b5927b10c755055ec3891128086b0088ea43250b686ea1dd0",
        ("node_modules", "dist", "npm-debug.log"), MANIFESTS + ("tsconfig.json",), ("src",)),
    "graph-engine": Contract(
        "services/graph-engine", PYTHON,
        "b7941e21cd13de0bb894be2d025181b3798bf8710a42d8817a2076c3ebb26d03",
        "9fb2be9645b4dc3ecac2cda9d4e45e08eb75fed7d4a6900fc2a9cb55e4fa0941",
        (".venv", "__pycache__", "*.py[cod]", "*.egg-info", ".pytest_cache",
         ".mypy_cache", ".ruff_cache", ".env", "*.log", "tests", "fixtures",
         ".git", ".gitignore", "README.md"), ("requirements.txt",), ("app",)),
}
CONTROL = ("Dockerfile", ".dockerignore")
DIR_FLAGS = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
FILE_FLAGS = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK


@dataclass(frozen=True)
class BuildFingerprint:
    service: str
    base_image_id: str
    platform: str
    digest: str
    entries: int

    def labels(self):
        return {
            "io.transcendence.build.schema": str(SCHEMA),
            "io.transcendence.build.service": self.service,
            "io.transcendence.build.fingerprint": self.digest,
        }


def contract_for(service):
    if service not in CONTRACTS:
        raise FingerprintError("Unsupported build service")
    return CONTRACTS[service]


def private_name(name):
    lower = name.lower()
    return (lower == ".env" or lower.startswith(".env.")
            or lower in {".git", ".ssh", ".aws", ".gnupg", ".docker", ".npmrc",
                         ".netrc", ".git-credentials", "vault-init.json", "id_rsa", "id_ed25519"}
            or lower.endswith((".key", ".pem", ".p12", ".pfx", ".kdbx")))


def signature(info):
    return (info.st_dev, info.st_ino, info.st_mode, info.st_nlink,
            info.st_size, info.st_mtime_ns, info.st_ctime_ns)


@contextmanager
def context_fd(root, contract):
    with ExitStack() as stack:
        fd = os.open(root, DIR_FLAGS)
        stack.callback(os.close, fd)
        for part in Path(contract.context).parts:
            fd = os.open(part, DIR_FLAGS, dir_fd=fd)
            stack.callback(os.close, fd)
        yield fd


def read_file(fd, name, before, target=None, *, control=False):
    if not stat.S_ISREG(before.st_mode) or before.st_nlink != 1 or before.st_mode & 0o7000:
        raise FingerprintError("Unsupported build input file type or permissions")
    digest = hashlib.sha256()
    with ExitStack() as stack:
        source = stack.enter_context(os.fdopen(os.open(name, FILE_FLAGS, dir_fd=fd), "rb"))
        if signature(os.fstat(source.fileno())) != signature(before):
            raise FingerprintError("Build input changed during inspection")
        output = stack.enter_context(target.open("xb")) if target is not None else None
        if control:
            data = source.read(65537)
            if len(data) > 65536:
                raise FingerprintError("Unsupported build control file size")
            chunks = (data,)
        else:
            chunks = iter(lambda: source.read(1024 * 1024), b"")
        for chunk in chunks:
            digest.update(chunk)
            if output is not None:
                output.write(chunk)
        if (signature(os.fstat(source.fileno())) != signature(before)
                or signature(os.stat(name, dir_fd=fd, follow_symlinks=False)) != signature(before)):
            raise FingerprintError("Build input changed during inspection")
    if target is not None:
        target.chmod(stat.S_IMODE(before.st_mode))
    return digest.hexdigest(), data if control else None


def scan(fd, contract, target=None):
    # Only the reviewed root-level patterns are interpreted. No generic glob,
    # negation, Dockerfile-specific ignore or additional build context support.
    names = os.listdir(fd)
    if "Dockerfile.dockerignore" in names:
        raise FingerprintError("Dockerfile-specific ignore requires review")
    controls = {}
    for name, expected in zip(CONTROL, (contract.dockerfile, contract.ignore)):
        info = os.stat(name, dir_fd=fd, follow_symlinks=False)
        raw_digest, data = read_file(fd, name, info, control=True)
        if hashlib.sha256(data.rstrip(b"\n")).hexdigest() != expected:
            raise FingerprintError("Build control file differs from reviewed contract")
        controls[name] = raw_digest
    root_mode = stat.S_IMODE(os.fstat(fd).st_mode)
    if root_mode & 0o7000 or root_mode & 0o700 != 0o700:
        raise FingerprintError("Unsupported build context permissions")
    entries = [(".", "d", root_mode, "")]

    def walk(directory, relative):
        before = os.fstat(directory)
        for name in sorted(os.listdir(directory)):
            if not relative:
                if any(fnmatchcase(name, pattern) for pattern in contract.patterns):
                    continue
                if not contract.copy_all and name not in CONTROL + contract.files + contract.directories:
                    continue
            if private_name(name):
                raise FingerprintError("Potentially private build input; review exclusions")
            path = relative + (name,)
            item = os.stat(name, dir_fd=directory, follow_symlinks=False)
            mode = stat.S_IMODE(item.st_mode)
            dest = target.joinpath(*path) if target is not None else None
            if stat.S_ISDIR(item.st_mode):
                if mode & 0o7000 or mode & 0o700 != 0o700:
                    raise FingerprintError("Unsupported build input directory permissions")
                child = os.open(name, DIR_FLAGS, dir_fd=directory)
                try:
                    if signature(os.fstat(child)) != signature(item):
                        raise FingerprintError("Build input directory changed during inspection")
                    if dest is not None:
                        dest.mkdir(mode=0o700)
                    entries.append(("/".join(path), "d", mode, ""))
                    walk(child, path)
                finally:
                    os.close(child)
                if signature(os.stat(name, dir_fd=directory, follow_symlinks=False)) != signature(item):
                    raise FingerprintError("Build input directory changed during inspection")
                if dest is not None:
                    dest.chmod(mode)
            else:
                digest, _ = read_file(directory, name, item, dest)
                entries.append(("/".join(path), "f", mode, digest))
        if signature(os.fstat(directory)) != signature(before):
            raise FingerprintError("Build input directory changed during inspection")

    walk(fd, ())
    if target is not None:
        target.chmod(root_mode)
    found = {name: (kind, digest) for name, kind, _, digest in entries}
    if (any(found.get(name) != ("f", digest) for name, digest in controls.items())
            or any(found.get(name, (None,))[0] != "f" for name in contract.files)
            or any(found.get(name, (None,))[0] != "d" for name in contract.directories)):
        raise FingerprintError("Missing or changing required build inputs")
    return sorted(entries)


def _compute(root, service, *, base_image_id, platform, target=None):
    contract = contract_for(service)
    if not isinstance(base_image_id, str) or not re.fullmatch(r"sha256:[0-9a-f]{64}", base_image_id):
        raise FingerprintError("Immutable base image ID required")
    if platform not in ("linux/amd64", "linux/arm64"):
        raise FingerprintError("Unsupported build platform")
    try:
        with context_fd(root, contract) as fd:
            entries = scan(fd, contract, target)
    except OSError:
        raise FingerprintError("Cannot safely inspect build inputs") from None
    payload = (SCHEMA, service, contract.base, base_image_id, platform, entries)
    digest = hashlib.sha256(json.dumps(payload, separators=(",", ":")).encode("ascii")).hexdigest()
    return BuildFingerprint(service, base_image_id, platform, digest, len(entries))


def fingerprint(root, service, *, base_image_id, platform):
    """Inspect the working tree without writing files or calling Docker."""
    return _compute(root, service, base_image_id=base_image_id, platform=platform)


@contextmanager
def build_snapshot(root, service, *, base_image_id, platform):
    """Yield a private, independently checked context and its fingerprint.

    The executor must build this context, not the live checkout, and recheck the
    desired fingerprint before deployment. This does not pin the builder itself.
    """
    options = dict(base_image_id=base_image_id, platform=platform)
    with tempfile.TemporaryDirectory(prefix="ft-update-", dir="/tmp") as work:
        snapshot_root = Path(work)
        target = snapshot_root / contract_for(service).context
        target.mkdir(mode=0o700, parents=True)
        copied = _compute(root, service, target=target, **options)
        if (fingerprint(snapshot_root, service, **options) != copied
                or fingerprint(root, service, **options) != copied):
            raise FingerprintError("Build inputs changed during snapshot preparation")
        yield target, copied
