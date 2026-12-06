"""Private, explicitly reviewed runtime baseline; never adopt legacy state implicitly."""
from dataclasses import asdict, dataclass
import json
import os
from pathlib import Path
import stat
import tempfile

if __package__:
    from . import bootstrap_update_identity as identity, bootstrap_update_runtime as runtime
else:
    import bootstrap_update_identity as identity
    import bootstrap_update_runtime as runtime


SCHEMA = 1
FILENAME = "update-baseline-v1.json"
ATTESTATION = "REVIEWED-UPDATE-BASELINE"
LIMIT = 128 * 1024
KEYS = tuple(sorted((project, service) for project, (_, services) in runtime.PROJECTS.items()
                    for service in services))


class BaselineError(RuntimeError):
    pass


@dataclass(frozen=True)
class ContainerEvidence:
    project: str
    service: str
    container_id: str
    image_id: str
    security: str
    lifecycle: str


@dataclass(frozen=True)
class Evidence:
    checkout: str
    daemon: str
    desired: tuple
    containers: tuple
    resources: str


def valid(evidence):
    if not isinstance(evidence, Evidence):
        raise BaselineError("Invalid baseline evidence")
    if (not isinstance(evidence.checkout, str) or not Path(evidence.checkout).is_absolute()
            or ".." in Path(evidence.checkout).parts or not identity.digest(evidence.daemon)
            or not identity.digest(evidence.resources)):
        raise BaselineError("Invalid baseline scope")
    if (not isinstance(evidence.desired, tuple)
            or any(not isinstance(row, tuple) or len(row) != 2 or not identity.digest(row[1])
                   for row in evidence.desired)
            or tuple(row[0] for row in evidence.desired) != tuple(sorted(runtime.PROJECTS))):
        raise BaselineError("Incomplete desired configuration baseline")
    if (not isinstance(evidence.containers, tuple)
            or any(not isinstance(row, ContainerEvidence) for row in evidence.containers)
            or tuple((row.project, row.service) for row in evidence.containers) != KEYS):
        raise BaselineError("Incomplete runtime container baseline")
    for row in evidence.containers:
        if (not identity.digest(row.container_id) or not identity.image_id(row.image_id)
                or not identity.digest(row.security) or not identity.digest(row.lifecycle)):
            raise BaselineError("Invalid runtime container evidence")
    if len({row.container_id for row in evidence.containers}) != len(KEYS):
        raise BaselineError("Repeated runtime container identity")
    return evidence


def encode(evidence):
    return (json.dumps({"schema": SCHEMA, "evidence": asdict(valid(evidence))},
                       sort_keys=True, indent=2, allow_nan=False) + "\n").encode("ascii")


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise BaselineError("Duplicate baseline field")
        result[key] = value
    return result


def decode(data):
    try:
        doc = json.loads(data, object_pairs_hook=unique_object)
        if set(doc) != {"schema", "evidence"} or type(doc["schema"]) is not int or doc["schema"] != SCHEMA:
            raise BaselineError("Unsupported update baseline schema")
        body = doc["evidence"]
        evidence = Evidence(body["checkout"], body["daemon"], tuple(tuple(r) for r in body["desired"]),
                            tuple(ContainerEvidence(**r) for r in body["containers"]), body["resources"])
        if set(body) != set(asdict(evidence)):
            raise BaselineError("Unexpected baseline fields")
    except (ValueError, TypeError, KeyError, UnicodeError, AttributeError):
        raise BaselineError("Invalid update baseline document") from None
    return valid(evidence)


def compare(current, reviewed):
    valid(current)
    if reviewed is None:
        return identity.Drift.UNKNOWN
    return identity.Drift.MATCH if current == valid(reviewed) else identity.Drift.CHANGED


def directory_fd(directory):
    """Open an existing private state directory without following ancestors."""
    directory = Path(directory)
    if not directory.is_absolute() or ".." in directory.parts:
        raise BaselineError("Unsafe baseline state directory")
    fd = os.open("/", os.O_RDONLY | os.O_DIRECTORY)
    try:
        for part in directory.parts[1:]:
            child = os.open(part, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=fd)
            os.close(fd)
            fd = child
        meta = os.fstat(fd)
        if meta.st_uid != os.getuid() or stat.S_IMODE(meta.st_mode) != 0o700:
            raise BaselineError("Baseline state directory must be private and user-owned")
        return fd
    except BaseException:
        os.close(fd)
        raise


def load(directory):
    """Missing baseline is UNKNOWN; unsafe/corrupt state is never absence."""
    try:
        fd = directory_fd(directory)
    except FileNotFoundError:
        return None
    except OSError:
        raise BaselineError("Cannot safely open baseline state directory") from None
    try:
        try:
            handle = os.open(FILENAME, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=fd)
        except FileNotFoundError:
            return None
        with os.fdopen(handle, "rb") as stream:
            before = os.fstat(stream.fileno())
            if (not stat.S_ISREG(before.st_mode) or before.st_uid != os.getuid()
                    or stat.S_IMODE(before.st_mode) != 0o600 or before.st_nlink != 1 or before.st_size > LIMIT):
                raise BaselineError("Unsafe update baseline file")
            raw = stream.read(LIMIT + 1)
            if (len(raw) > LIMIT or runtime.signature(os.fstat(stream.fileno())) != runtime.signature(before)
                    or runtime.signature(os.stat(FILENAME, dir_fd=fd, follow_symlinks=False)) != runtime.signature(before)):
                raise BaselineError("Update baseline changed during inspection")
        return decode(raw)
    except OSError:
        raise BaselineError("Cannot safely read update baseline") from None
    finally:
        os.close(fd)


def record_initial(directory, evidence, *, attestation):
    """Publish only an explicitly reviewed initial baseline; never overwrite.

    Caller must hold lifecycle locks, independently verify readiness/configuration
    and repeat capture after operator review. No automatic enrollment by planner.
    """
    if attestation != ATTESTATION:
        raise BaselineError("Explicit baseline review required")
    data = encode(evidence)
    if len(data) > LIMIT:
        raise BaselineError("Update baseline is too large")
    fd = None
    name = None
    try:
        fd = directory_fd(directory)
        # Use the open directory descriptor, not a path that could be replaced.
        handle, path = tempfile.mkstemp(prefix=".update-baseline-", dir=f"/proc/self/fd/{fd}")
        name = Path(path).name
        with os.fdopen(handle, "wb") as stream:
            os.fchmod(stream.fileno(), 0o600)
            stream.write(data)
            stream.flush()
            os.fsync(stream.fileno())
        os.link(name, FILENAME, src_dir_fd=fd, dst_dir_fd=fd, follow_symlinks=False)
        os.unlink(name, dir_fd=fd)
        name = None
        os.fsync(fd)
    except FileExistsError:
        raise BaselineError("Existing baseline retained; reviewed replacement required") from None
    except OSError:
        raise BaselineError("Cannot safely publish update baseline; inspect local state") from None
    finally:
        if fd is not None:
            try:
                if name is not None:
                    os.unlink(name, dir_fd=fd)
            finally:
                os.close(fd)
