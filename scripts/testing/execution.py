"""Bounded processes and test-owned Docker resources; no live stack operations."""
import os
from pathlib import Path
import re
import signal
import subprocess
import time

LABEL = "ft.testing.run"
SOCKET = "unix:///var/run/docker.sock"


class ExecutionError(RuntimeError):
    pass


def clean_environment(home, run_id):
    # Deliberately omit credentials, .env, proxy, Docker context and npm settings.
    return {"PATH": os.environ.get("PATH", os.defpath), "HOME": str(home),
            "LANG": "C.UTF-8", "LC_ALL": "C.UTF-8", "NO_COLOR": "1",
            "PYTHONDONTWRITEBYTECODE": "1", "DOCKER_HOST": SOCKET,
            "DOCKER_CONFIG": str(home / ".docker"), "FT_TEST_RUN_ID": run_id,
            "DOTENV_CONFIG_PATH": "/dev/null", "CI": "true"}


def execute(argv, *, cwd, env, log, timeout):
    """Never read from the operator's stdin; kill the command process group on timeout/interrupt."""
    with log.open("ab") as stream:
        stream.write(("\n--- " + Path(argv[0]).name + " ---\n").encode())
        stream.flush()
        offset = stream.tell()
        try:
            child = subprocess.Popen(argv, cwd=cwd, env=env, stdin=subprocess.DEVNULL,
                                     stdout=stream, stderr=subprocess.STDOUT,
                                     start_new_session=True)
        except OSError:
            raise ExecutionError(f"Command unavailable: {Path(argv[0]).name}") from None
        try:
            code = child.wait(timeout=timeout)
        except (subprocess.TimeoutExpired, KeyboardInterrupt) as exc:
            try:
                os.killpg(child.pid, signal.SIGTERM)
            except ProcessLookupError:
                pass
            # Allow shell EXIT/finally cleanup, then kill remaining group members.
            try:
                child.wait(timeout=5)
            except subprocess.TimeoutExpired:
                pass
            try:
                os.killpg(child.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            child.wait()
            if isinstance(exc, KeyboardInterrupt):
                raise
            raise ExecutionError(f"Command exceeded {timeout}s: {Path(argv[0]).name}") from None
    # Only the summary tail is interpreted. Full output remains in the private log.
    with log.open("rb") as stream:
        stream.seek(max(offset, log.stat().st_size - 262144))
        output = stream.read().decode("utf-8", errors="replace")
    return code, output


class Docker:
    def __init__(self, cwd, env, run_id):
        self.cwd, self.env, self.run_id = cwd, env, run_id
        self.label = f"{LABEL}={run_id}"
        self.images = set()

    def call(self, *args, timeout=30, check=True):
        try:
            result = subprocess.run(["docker", *args], cwd=self.cwd, env=self.env,
                                    stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                                    stderr=subprocess.PIPE, text=True, timeout=timeout,
                                    check=False)
        except (OSError, subprocess.TimeoutExpired):
            raise ExecutionError(f"Docker {args[0]} unavailable or timed out") from None
        if check and result.returncode:
            raise ExecutionError(f"Docker {args[0]} failed (exit {result.returncode})")
        return result

    def preflight(self):
        # A local daemon only. No caller-supplied DOCKER_HOST/DOCKER_CONTEXT.
        if not Path("/var/run/docker.sock").is_socket():
            raise ExecutionError("Local /var/run/docker.sock unavailable")
        self.call("version", "--format", "{{.Server.Version}}")
        self.call("compose", "version")
        self.call("buildx", "version")

    def image(self, component):
        tag = f"ft-transcendence-test-{component}:{self.run_id}"
        if self.call("image", "inspect", tag, check=False).returncode == 0:
            raise ExecutionError("Reserved test image tag already exists")
        self.images.add(tag)
        return tag

    def flags(self):
        return ["docker", "run", "--rm", "--pull", "never", "--label", self.label,
                "--security-opt", "no-new-privileges:true", "--cap-drop", "ALL"]

    def remove_owned(self, kind, name):
        template = ('{{.Id}} {{ index .Config.Labels "ft.testing.run" }}' if kind == "container"
                    else '{{.Id}} {{ index .Labels "ft.testing.run" }}')
        item = self.call(kind, "inspect", "--format", template, name, check=False)
        if item.returncode:
            return  # --rm may already have removed it; final inventory verifies absence.
        fields = item.stdout.split()
        if len(fields) != 2 or not re.fullmatch(r"[a-f0-9]{64}", fields[0]) or fields[1] != self.run_id:
            raise ExecutionError(f"Refused cleanup of unowned {kind}")
        args = ("container", "rm", "-f", "-v") if kind == "container" else ("network", "rm")
        self.call(*args, fields[0])

    def cleanup(self):
        """Only exact run-label resources and reserved per-run image tags are removed."""
        errors = []
        for kind, list_args, rm_args, template in (
            ("container", ["ps", "-aq", "--no-trunc"], ["container", "rm", "-f", "-v"], '{{ index .Config.Labels "ft.testing.run" }}'),
            ("network", ["network", "ls", "-q", "--no-trunc"], ["network", "rm"], '{{ index .Labels "ft.testing.run" }}'),
        ):
            try:
                ids = self.call(*list_args, "--filter", f"label={self.label}").stdout.split()
                for item in ids:
                    if not re.fullmatch(r"[a-f0-9]{12,64}", item):
                        raise ExecutionError("Unexpected Docker resource identifier")
                    inspected = self.call(kind, "inspect", "--format", template, item, check=False)
                    if inspected.returncode or inspected.stdout.strip() != self.run_id:
                        # --rm can win the race with inspect. Recheck inventory below.
                        continue
                    self.call(*rm_args, item)
                if self.call(*list_args, "--filter", f"label={self.label}").stdout.strip():
                    errors.append(f"Run-owned {kind} resources remain")
            except ExecutionError as exc:
                errors.append(str(exc))
        for tag in sorted(self.images):
            try:
                probe = self.call("image", "inspect", "--format", '{{ index .Config.Labels "ft.testing.run" }}', tag, check=False)
                if probe.returncode == 0:
                    if probe.stdout.strip() != self.run_id:
                        errors.append(f"Refused cleanup of unowned image tag {tag}")
                    else:
                        self.call("image", "rm", tag)
                # Failed builds may have no tag; distinguish daemon outage via preflight below.
            except ExecutionError as exc:
                errors.append(str(exc))
        try:
            self.call("version", "--format", "{{.Server.Version}}")
        except ExecutionError as exc:
            errors.append(str(exc))
        return errors

    def wait_postgres(self, name):
        deadline = time.monotonic() + 60
        while time.monotonic() < deadline:
            # TCP, not the temporary Unix-socket-only init server.
            result = self.call("exec", name, "pg_isready", "-h", "127.0.0.1", "-U",
                               "transcendence_e2e", "-d", "transcendence_e2e", check=False, timeout=5)
            if result.returncode == 0:
                return
            time.sleep(1)
        raise ExecutionError("Disposable PostgreSQL did not become ready")
