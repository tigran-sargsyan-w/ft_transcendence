"""Import a GitHub Client Secret exactly once, through existing provisioning.

Read the credential without echo from the operator's controlling terminal.
No host secret file, argv, environment variable or raw child output carries it.
"""
import getpass
import json
import os
import re
import subprocess
import warnings
from pathlib import Path

import configuration
import bootstrap_vault as vault

ROOT = Path(__file__).resolve().parents[2]
HELPER = ROOT / "scripts/dev/github_oauth_secrets_helper.py"
MARKER = "FT_GITHUB_OAUTH_SECRET_RESULT="


class OAuthSecretError(Exception):
    """Fixed, credential-free diagnostics."""


def prompt_client_secret():
    # stdin/stdout may be redirected by the unified orchestrator. Never read
    # the credential from a pipe or allow getpass to fall back to echoed input.
    try:
        with open("/dev/tty", "w", encoding="utf-8") as terminal:
            if (not terminal.isatty()
                    or os.tcgetpgrp(terminal.fileno()) != os.getpgrp()):
                raise OAuthSecretError("GitHub OAuth requires a foreground terminal; rerun make initialize")
            with warnings.catch_warnings():
                warnings.simplefilter("error", getpass.GetPassWarning)
                secret = getpass.getpass("GitHub Client Secret (input hidden): ", stream=terminal)
    except getpass.GetPassWarning:
        raise OAuthSecretError("Cannot disable terminal echo for GitHub OAuth; input refused") from None
    except EOFError:
        raise OAuthSecretError("GitHub OAuth secret input ended; rerun make initialize") from None
    except (OSError, UnicodeError):
        raise OAuthSecretError("GitHub OAuth requires a foreground terminal; rerun make initialize") from None
    if not re.fullmatch(r"[A-Za-z0-9_-]{20,256}", secret, re.ASCII):
        raise OAuthSecretError("Invalid OAuth bootstrap secret format")
    return secret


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
        # No prompt when Vault already holds the matching credential.
        secret = prompt_client_secret()
        state = run_helper("apply", token, client_id, secret)
        if state not in ("created", "preserved") or run_helper("check", token, client_id) != "preserved":
            raise OAuthSecretError("OAuth secret provisioning not verified")
    print(f"{state.upper()}: GitHub OAuth Vault credential", flush=True)
