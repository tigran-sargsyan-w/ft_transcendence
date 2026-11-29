"""Loopback-only HTTPS client for the existing application API."""
import http.client
from http.cookies import CookieError, SimpleCookie
import json
import secrets
import re
import socket
import ssl
import time

from .demo_seed_state import SeedError, valid_uuid

MAX_RESPONSE = 4 * 1024 * 1024
RATE_WAIT_BUDGET = 65
RATE_WINDOW = 61


class ApiError(SeedError):
    def __init__(self, status):
        self.status = status
        super().__init__(f"Application API returned HTTP {status}")


class LocalHTTPS(http.client.HTTPSConnection):
    """Force the local endpoint; verify TLS using the configured hostname."""

    def connect(self):
        raw = socket.create_connection(("127.0.0.1", self.port), self.timeout)
        try:
            self.sock = self._context.wrap_socket(raw, server_hostname=self.host)
        except BaseException:
            raw.close()
            raise


class Api:
    def __init__(self, config, ca_file):
        self.config = config
        self.context = ssl.create_default_context(cafile=str(ca_file))
        self.context.minimum_version = ssl.TLSVersion.TLSv1_2
        self.waited = 0

    def once(self, method, path, body, content_type, sid):
        if not path.startswith("/api/v1/") or "\r" in path or "\n" in path:
            raise SeedError("Invalid local API path")
        headers = {"Accept": "application/json", "Origin": self.config.app_origin,
                   "Sec-Fetch-Site": "same-origin"}
        if content_type:
            headers["Content-Type"] = content_type
        if sid:
            headers["Cookie"] = "sid=" + sid
        connection = LocalHTTPS(self.config.domain, self.config.https_port,
                                context=self.context, timeout=12)
        try:
            connection.request(method, path, body=body, headers=headers)
            response = connection.getresponse()
            raw = response.read(MAX_RESPONSE + 1)
            if len(raw) > MAX_RESPONSE:
                raise SeedError("Application API response exceeds safety bound")
            return response.status, response.getheaders(), raw
        except (OSError, http.client.HTTPException):
            # Never retry an uncertain mutation or print raw transport errors.
            raise SeedError("Local HTTPS request failed or timed out; outcome may be unknown") from None
        finally:
            connection.close()

    def request(self, method, path, *, payload=None, sid=None, avatar=None,
                expected=200, session=False):
        body, content_type = None, None
        if avatar is not None:
            boundary = "ftseed" + secrets.token_hex(16)
            body = (f'--{boundary}\r\nContent-Disposition: form-data; name="file"; '
                    'filename="demo.png"\r\nContent-Type: image/png\r\n\r\n').encode()
            body += avatar + f"\r\n--{boundary}--\r\n".encode()
            content_type = "multipart/form-data; boundary=" + boundary
        elif payload is not None:
            body = json.dumps(payload, ensure_ascii=True).encode()
            content_type = "application/json"

        status, headers, raw = self.once(method, path, body, content_type, sid)
        if status == 429:
            # Only explicit rate rejection may be retried; never transport/5xx.
            # No spoofed IP or weakened rate limit. Bound wait for the entire
            # command (including status immediately after seed).
            if self.waited + RATE_WINDOW > RATE_WAIT_BUDGET:
                raise SeedError("Rate limit still active; retry status later")
            print("WAIT: API rate limit reached; waiting for its existing window", flush=True)
            self.waited += RATE_WINDOW
            time.sleep(RATE_WINDOW)
            status, headers, raw = self.once(method, path, body, content_type, sid)
        if status != expected:
            raise ApiError(status)
        if expected == 204:
            return None
        try:
            decoded = json.loads(raw)
            data = decoded["data"]
        except (ValueError, UnicodeError, KeyError, TypeError):
            raise SeedError("Invalid application response envelope") from None
        if not session:
            return data
        try:
            cookies = SimpleCookie()
            for name, value in headers:
                if name.lower() == "set-cookie":
                    cookies.load(value)
            cookie = cookies["sid"]
            token = cookie.value
            if (not token or not cookie["secure"] or not cookie["httponly"]
                    or not re.fullmatch(r"[A-Za-z0-9_-]{43}", token)):
                raise ValueError()
        except (KeyError, ValueError, TypeError, CookieError):
            raise SeedError("Unexpected authenticated session cookie") from None
        return data, token

    def register(self, user, password):
        return self.request("POST", "/api/v1/auth/register", expected=201,
                            payload={"email": user.email, "displayName": user.name,
                                     "password": password})

    def login(self, user, password):
        return self.request("POST", "/api/v1/auth/login", session=True,
                            payload={"email": user.email, "password": password})

    def logout(self, sid):
        return self.request("POST", "/api/v1/auth/logout", sid=sid, expected=204)

    def upload(self, sid, image):
        return self.request("POST", "/api/v1/users/me/avatar", sid=sid,
                            avatar=image, expected=201)

    def friend_request(self, sid, peer):
        return self.request("POST", "/api/v1/users/me/friend-requests", sid=sid,
                            payload={"targetUserId": peer}, expected=201)

    def accept(self, sid, request_id):
        if not valid_uuid(request_id):
            raise SeedError("Invalid friendship request identity")
        return self.request("POST", f"/api/v1/users/me/friend-requests/{request_id}/accept",
                            sid=sid, expected=200)

    def message(self, sid, peer, client_id, content):
        return self.request("POST", f"/api/v1/messages/{peer}", sid=sid, expected=201,
                            payload={"clientMessageId": client_id, "content": content})

    def friends(self, sid):
        return self.request("GET", "/api/v1/users/me/friends", sid=sid)

    def requests(self, sid):
        return self.request("GET", "/api/v1/users/me/friend-requests", sid=sid)

    def pages(self, sid, path, field):
        """Bound API pagination and reject cycles rather than report partial counts."""
        seen = set()
        cursor = None
        for _ in range(100):
            suffix = "?limit=50" + (f"&before={cursor}" if cursor else "")
            page = self.request("GET", path + suffix, sid=sid)
            if (not isinstance(page, dict) or not isinstance(page.get(field), list)
                    or "nextCursor" not in page):
                raise SeedError("Invalid paginated application response")
            yield from page[field]
            cursor = page.get("nextCursor")
            if cursor is None:
                return
            if not valid_uuid(cursor) or cursor in seen:
                raise SeedError("Invalid or repeated application pagination cursor")
            seen.add(cursor)
        raise SeedError("Dataset status exceeds pagination safety bound; counts incomplete")
