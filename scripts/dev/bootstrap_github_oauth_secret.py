"""Import a GitHub Client Secret exactly once, through existing provisioning.

Only the bootstrap user reads the protected local input. No secret file mount,
argv, environment variable or raw child output carries the credential.
"""
import json
import os
import re
import stat
import subprocess
from pathlib import Path

import configuration
import bootstrap_vault as vault

ROOT = Path(__file__).resolve().parents[2]
HELPER = ROOT / "scripts/dev/github_oauth_secrets_helper.py"
MARKER = "FT_GITHUB_OAUTH_SECRET_RESULT="


class OAuthSecretError(Exception):
    """Fixed, credential-free diagnostics."""


def local_secret_path():
    return Path.home() / ".config/ft-transcendence/oauth/github-client-secret"


def read_local_secret(path):
    # Reject symlinks, non-regular files, shared permissions and oversized data.
    # Open the private parent first, then the file relative to that directory.
    try:
        directory = os.open(path.parent, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
        try:
            info = os.fstat(directory)
            if info.st_uid != os.getuid() or stat.S_IMODE(info.st_mode) != 0o700:
                raise OAuthSecretError("OAuth bootstrap directory requires owner-only mode 0700")
            fd = os.open(path.name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=directory)
            with os.fdopen(fd, "rb") as stream:
                info = os.fstat(stream.fileno())
                if (not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid()
                        or stat.S_IMODE(info.st_mode) != 0o600 or info.st_nlink != 1):
                    raise OAuthSecretError("OAuth bootstrap file requires owner-only mode 0600")
                raw = stream.read(258)
        finally:
            os.close(directory)
        secret = raw.decode("ascii").removesuffix("\n")
        if not re.fullmatch(r"[A-Za-z0-9_-]{20,256}", secret, re.ASCII):
            raise OAuthSecretError("Invalid OAuth bootstrap secret format")
        return secret
    except (OSError, UnicodeError):
        raise OAuthSecretError("OAuth bootstrap file missing, unreadable or unsafe; see documentation") from None


def run_helper(mode, token, client_id, secret=None):
    if mode not in ("check", "apply"):
        raise OAuthSecretError("Unsupported OAuth secret operation")
    ca = vault.STATE / "tls/ca.crt"
    for path in (ca, HELPER):
        if not path.is_file() or path.is_symlink():
            raise OAuthSecretError("Trusted OAuth helper or Vault CA missing")
    argv = [
        "docker", "run", "--rm", "--interactive", "--read-only",
        "--network", "transcendence-vault-dev_vault_private",
        "--user", "65534:65534", "--cap-drop", "ALL",
        "--security-opt", "no-new-privileges:true", "--pids-limit", "128",
        "--mount", f"type=bind,src={HELPER},dst=/bootstrap/helper.py,readonly",
        "--mount", f"type=bind,src={ca},dst=/vault/tls/ca.crt,readonly",
        "--env", "PYTHONDONTWRITEBYTECODE=1",
        "python:3.12-alpine", "python3", "-B", "/bootstrap/helper.py", mode,
    ]
    payload = {"token": token, "client_id": client_id}
    if secret is not None:
        payload["client_secret"] = secret
    env = {key: value for key, value in os.environ.items() if key in (
        "PATH", "HOME", "USER", "DOCKER_HOST", "DOCKER_CONTEXT", "DOCKER_CONFIG", "XDG_RUNTIME_DIR")}
    try:
        result = subprocess.run(argv, input=(json.dumps(payload) + "\n").encode(),
                                stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                env=env, timeout=45, check=False)
        states = [line[len(MARKER):] for line in result.stdout.decode("utf8").splitlines()
                  if line.startswith(MARKER)]
    except (OSError, subprocess.TimeoutExpired, UnicodeError):
        raise OAuthSecretError("OAuth secret helper unavailable") from None
    if len(states) != 1 or (result.returncode, states[0]) not in (
            (0, "preserved"), (0, "created"), (2, "missing")):
        raise OAuthSecretError("OAuth secret helper failed; output withheld")
    if mode == "check" and states[0] == "created":
        raise OAuthSecretError("OAuth read-only check reported a write")
    return states[0]


def reconcile(mode, token):
    try:
        client_id = configuration.load().github_client_id
    except configuration.ConfigurationError as exc:
        raise OAuthSecretError(str(exc)) from None
    if not client_id:
        print("NOT CONFIGURED: GitHub OAuth Client ID (local authentication available)", flush=True)
        return
    state = run_helper("check", token, client_id)
    if state == "missing":
        if mode != "apply":
            raise OAuthSecretError("GitHub OAuth Client Secret missing; use make initialize")
        # No local file access when Vault already holds the matching credential.
        secret = read_local_secret(local_secret_path())
        state = run_helper("apply", token, client_id, secret)
        if state not in ("created", "preserved") or run_helper("check", token, client_id) != "preserved":
            raise OAuthSecretError("OAuth secret provisioning not verified")
    print(f"{state.upper()}: GitHub OAuth Vault credential", flush=True)
