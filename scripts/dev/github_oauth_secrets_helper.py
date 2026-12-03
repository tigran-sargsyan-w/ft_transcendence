#!/usr/bin/env python3
"""Vault-private CAS=0 import of externally issued GitHub credentials."""
import json
import re
import ssl
import sys
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, HTTPSHandler, ProxyHandler, Request, build_opener

ENDPOINT = "https://vault:8200/v1/kv/data/ft-transcendence/dev/oauth/github"
MARKER = "FT_GITHUB_OAUTH_SECRET_RESULT="


class SecretError(Exception):
    pass


class RejectRedirects(HTTPRedirectHandler):
    def redirect_request(self, request, fp, code, msg, headers, newurl):
        return None


class VaultClient:
    def __init__(self, token):
        context = ssl.create_default_context(cafile="/vault/tls/ca.crt")
        context.minimum_version = ssl.TLSVersion.TLSv1_2
        self.opener = build_opener(ProxyHandler({}), HTTPSHandler(context=context), RejectRedirects())
        self.token = token

    def request(self, payload=None):
        headers = {"X-Vault-Token": self.token, "Accept": "application/json"}
        data = None
        if payload is not None:
            data = json.dumps(payload).encode()
            headers["Content-Type"] = "application/json"
        request = Request(ENDPOINT, data=data, headers=headers,
                          method="GET" if payload is None else "POST")
        try:
            with self.opener.open(request, timeout=12) as response:
                raw = response.read(1024 * 1024 + 1)
        except HTTPError as exc:
            if payload is None and exc.code == 404:
                return None
            raise SecretError("Vault OAuth operation refused") from None
        except (URLError, OSError, TimeoutError, ssl.SSLError):
            raise SecretError("Vault OAuth connection failed") from None
        if len(raw) > 1024 * 1024:
            raise SecretError("Vault OAuth response too large")
        try:
            return json.loads(raw)
        except (ValueError, UnicodeError):
            raise SecretError("Invalid Vault OAuth response") from None


def valid_id(value):
    return isinstance(value, str) and re.fullmatch(r"[A-Za-z0-9_]{8,128}", value, re.ASCII)


def valid_secret(value):
    return isinstance(value, str) and re.fullmatch(r"[A-Za-z0-9_-]{20,256}", value, re.ASCII)


def validate(response, client_id):
    try:
        data = response["data"]["data"]
        version = response["data"]["metadata"]["version"]
        if (set(data) != {"client_id", "client_secret"} or data["client_id"] != client_id
                or not valid_secret(data["client_secret"])
                or type(version) is not int or version < 1):
            raise ValueError
        return data["client_secret"]
    except (KeyError, TypeError, ValueError):
        raise SecretError("Stored OAuth credential does not match configuration") from None


def reconcile(client, mode, client_id, secret=None):
    if mode not in ("check", "apply") or not valid_id(client_id):
        raise SecretError("Invalid OAuth configuration")
    found = client.request()
    if found is not None:
        validate(found, client_id)
        return "preserved"
    if mode == "check":
        return "missing"
    if not valid_secret(secret):
        raise SecretError("Missing or invalid OAuth bootstrap secret")
    client.request({"options": {"cas": 0}, "data": {"client_id": client_id, "client_secret": secret}})
    written = client.request()
    if written is None or validate(written, client_id) != secret:
        raise SecretError("OAuth credential write verification failed")
    return "created"


def main():
    try:
        if len(sys.argv) != 2 or sys.argv[1] not in ("check", "apply"):
            raise SecretError("Unsupported operation")
        raw = sys.stdin.buffer.readline(4097)
        if len(raw) > 4096 or not raw.endswith(b"\n"):
            raise SecretError("Invalid bootstrap input")
        data = json.loads(raw)
        token = data["token"]
        if not isinstance(token, str) or not token or any(c in token for c in "\r\n\x00"):
            raise SecretError("Invalid operator token")
        state = reconcile(VaultClient(token), sys.argv[1], data["client_id"], data.get("client_secret"))
        print(MARKER + state, flush=True)
        return 2 if state == "missing" else 0
    except (SecretError, OSError, ValueError, UnicodeError, KeyError, TypeError):
        print("ERROR: GitHub OAuth provisioning refused (values withheld)", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
