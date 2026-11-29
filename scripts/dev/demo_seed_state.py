"""Private local demo ownership journal. No database credentials or session tokens."""
import fcntl
import json
import os
from pathlib import Path
import re
import secrets
import stat
import tempfile
from contextlib import contextmanager
from uuid import UUID, uuid4

from . import configuration
from .demo_seed_data import USERS


class SeedError(Exception):
    """Fixed, operator-safe diagnostics only."""


ROOT = configuration.ROOT
KEYS = {user.key for user in USERS}
EMAILS = {user.email for user in USERS}
PASSWORD = re.compile(r"[0-9a-f]{48}")


def valid_uuid(value):
    try:
        return isinstance(value, str) and str(UUID(value)) == value
    except (ValueError, TypeError, AttributeError):
        return False


def state_path():
    base = Path(os.environ.get("XDG_STATE_HOME") or Path.home() / ".local/state")
    path = base / "transcendence/dev/demo-seed"
    if not path.is_absolute() or ".." in path.parts:
        raise SeedError("Demo state requires an absolute local state directory")
    if path.resolve().is_relative_to(ROOT.resolve()):
        raise SeedError("Demo credentials must be stored outside the repository")
    return path


def private_directory(path):
    """Check every ancestor; reject symlinks and untrusted writable directories."""
    uid = os.getuid()
    for parent in (*reversed(path.parents), path):
        try:
            parent.mkdir(mode=0o700)
        except FileExistsError:
            pass
        info = parent.lstat()
        private_group = (info.st_uid == uid
                         and configuration.private_primary_group(uid, info.st_gid))
        if (not stat.S_ISDIR(info.st_mode) or info.st_uid not in (0, uid)
                or info.st_mode & 0o002
                or (info.st_mode & 0o020 and not private_group)):
            raise SeedError("Unsafe demo state directory or ancestor")
    info = path.lstat()
    if info.st_uid != uid or stat.S_IMODE(info.st_mode) != 0o700:
        raise SeedError("Demo state directory must be owner-only (0700)")


def private_fd(fd):
    info = os.fstat(fd)
    if (not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid()
            or stat.S_IMODE(info.st_mode) != 0o600 or info.st_nlink != 1):
        raise SeedError("Unsafe demo state file (expected owner-only 0600)")


class State:
    def __init__(self, directory, origin):
        self.directory = directory
        self.origin = origin
        self.manifest = None
        self.passwords = None

    @contextmanager
    def locked(self):
        private_directory(self.directory)
        fd = os.open(self.directory / "seed.lock",
                     os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW | os.O_NONBLOCK, 0o600)
        try:
            private_fd(fd)
            try:
                fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                raise SeedError("Another demo seed/status invocation is running") from None
            yield self
        finally:
            os.close(fd)

    def read(self, name):
        try:
            fd = os.open(self.directory / name,
                         os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
        except FileNotFoundError:
            return None
        with os.fdopen(fd, "r", encoding="utf-8") as stream:
            private_fd(stream.fileno())
            raw = stream.read(65537)
        if len(raw) > 65536:
            raise SeedError("Demo state exceeds the expected size")
        try:
            value = json.loads(raw)
            if not isinstance(value, dict):
                raise ValueError()
            return value
        except (ValueError, UnicodeError):
            raise SeedError("Invalid demo state; no automatic repair") from None

    def write(self, name, value):
        # Existing file must be private too. Atomic replace + fsync preserves
        # the before-mutation journal on interruption or power loss.
        self.read(name)
        fd, temporary = tempfile.mkstemp(prefix=".seed-", dir=self.directory)
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as stream:
                os.fchmod(stream.fileno(), 0o600)
                json.dump(value, stream, sort_keys=True, indent=2)
                stream.write("\n")
                stream.flush()
                os.fsync(stream.fileno())
            os.replace(temporary, self.directory / name)
            dirfd = os.open(self.directory, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
            try:
                os.fsync(dirfd)
            finally:
                os.close(dirfd)
        finally:
            if os.path.exists(temporary):
                os.unlink(temporary)

    def load(self):
        manifest = self.read("manifest.json")
        credentials = self.read("credentials.json")
        if manifest is None and credentials is None:
            return False
        if not isinstance(manifest, dict) or not isinstance(credentials, dict):
            raise SeedError("Incomplete demo local state or missing credentials; no reset")
        ids = manifest.get("users")
        passwords = credentials.get("passwords")
        legacy = isinstance(passwords, dict) and set(passwords) == KEYS
        if isinstance(passwords, dict) and set(passwords) == EMAILS:
            passwords = {
                user.key: passwords[user.email]
                for user in USERS
            }
        if (manifest.get("version") != 1 or manifest.get("origin") != self.origin
                or manifest.get("checkout") != str(ROOT.resolve())
                or not valid_uuid(manifest.get("run_id"))
                or manifest.get("run_id") != credentials.get("run_id")
                or manifest.get("status") not in ("incomplete", "complete")
                or not isinstance(ids, dict) or not set(ids) <= KEYS
                or not all(valid_uuid(value) for value in ids.values())
                or len(set(ids.values())) != len(ids)
                or not isinstance(passwords, dict) or set(passwords) != KEYS
                or not all(isinstance(value, str) and PASSWORD.fullmatch(value)
                           for value in passwords.values())
                or len(set(passwords.values())) != len(passwords)
                or (manifest["status"] == "complete"
                    and (set(ids) != KEYS or manifest.get("pending") is not None))
                or not isinstance(manifest.get("finished"), list)
                or not all(isinstance(step, str) for step in manifest["finished"])
                or not (manifest.get("pending") is None
                        or isinstance(manifest["pending"], str))):
            raise SeedError("Demo state is invalid or belongs to another checkout/origin")
        self.manifest = manifest
        self.passwords = passwords
        if legacy:
            self.save_credentials()
            print("PASS: Demo credentials migrated to full email addresses")
        return True

    def initialize(self):
        if self.load():
            raise SeedError("Demo local state already exists")
        run_id = str(uuid4())
        self.passwords = {key: secrets.token_hex(24) for key in sorted(KEYS)}
        self.manifest = {
            "version": 1, "run_id": run_id, "origin": self.origin,
            "checkout": str(ROOT.resolve()), "status": "incomplete",
            "users": {}, "pending": None, "finished": [],
        }
        self.save_credentials()
        self.save()

    def save_credentials(self):
        self.write("credentials.json", {
            "run_id": self.manifest["run_id"],
            "passwords": {
                user.email: self.passwords[user.key]
                for user in USERS
            },
        })

    def save(self):
        self.write("manifest.json", self.manifest)

    def begin(self, step):
        if self.manifest["status"] != "incomplete" or self.manifest["pending"] is not None:
            raise SeedError("An earlier mutation is unresolved")
        self.manifest["pending"] = step
        self.save()

    def finish(self, step, user=None):
        if self.manifest["pending"] != step:
            raise SeedError("Unexpected demo journal transition")
        if user is not None:
            key, user_id = user
            if key not in KEYS or not valid_uuid(user_id) or user_id in self.manifest["users"].values():
                raise SeedError("Unexpected demo registration identity")
            self.manifest["users"][key] = user_id
        self.manifest["finished"].append(step)
        self.manifest["pending"] = None
        self.save()

    def complete(self):
        if self.manifest["pending"] is not None or set(self.manifest["users"]) != KEYS:
            raise SeedError("Cannot complete an unresolved dataset")
        self.manifest["status"] = "complete"
        self.save()
