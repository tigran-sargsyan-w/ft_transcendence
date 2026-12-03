#!/usr/bin/env python3
"""Opt-in avatar boundary checks through the real local HTTPS/WAF gateway."""
import argparse
import getpass
import http.cookiejar
import json
import os
import ssl
import struct
import urllib.error
import urllib.parse
import urllib.request
import uuid
import zlib

MAX_AVATAR = 2 * 1024 * 1024


def chunk(kind, data):
    return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))


def png_at_size(size):
    # Valid RGB PNG with modest ancillary padding and a deterministic size.
    width = 1024
    height = (size - 8192) // (width * 3 + 1)
    pixels = b"".join(b"\0" + os.urandom(width * 3) for _ in range(height))
    header = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0))
    data = header + chunk(b"IDAT", zlib.compress(pixels, 0))
    padding = size - len(data) - 24
    if padding < 8:
        raise ValueError("Insufficient PNG padding")
    image = data + chunk(b"tEXt", b"padding\0" + b"x" * (padding - 8)) + chunk(b"IEND", b"")
    if len(image) != size:
        raise ValueError("Incorrect PNG size")
    return image


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def client(ca):
    return urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect(),
        urllib.request.HTTPSHandler(context=ssl.create_default_context(cafile=ca)),
        urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))


def request(opener, origin, method, path, body=None, content_type=None, supplied_origin=None):
    headers = {"Origin": supplied_origin or origin, "Accept": "application/json, image/webp"}
    if content_type:
        headers["Content-Type"] = content_type
    req = urllib.request.Request(origin + "/api/v1" + path, data=body, headers=headers, method=method)
    try:
        response = opener.open(req, timeout=30)
    except urllib.error.HTTPError as error:
        response = error
    with response:
        return response.status, response.headers, response.read(3 * 1024 * 1024)


def upload(opener, origin, image, extra=False, supplied_origin=None):
    boundary = "ft-avatar-" + uuid.uuid4().hex
    prefix = f"--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"boundary.png\"\r\nContent-Type: image/png\r\n\r\n".encode()
    body = prefix + image + b"\r\n"
    if extra:
        body += f"--{boundary}\r\nContent-Disposition: form-data; name=\"extra\"\r\n\r\nx\r\n".encode()
    body += f"--{boundary}--\r\n".encode()
    return request(opener, origin, "POST", "/users/me/avatar", body,
                   f"multipart/form-data; boundary={boundary}", supplied_origin)


def expect(label, result, expected):
    status, headers, body = result
    if status != expected:
        raise RuntimeError(f"{label}: expected {expected}, received {status}")
    print(f"PASS: {label} ({status})", flush=True)
    return headers, body


def json_data(result):
    return json.loads(result[2])["data"]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--origin", default="https://localhost:8443")
    parser.add_argument("--ca", required=True)
    args = parser.parse_args()
    origin = args.origin.rstrip("/")
    parsed = urllib.parse.urlsplit(origin)
    if parsed.scheme != "https" or parsed.hostname not in ("localhost", "127.0.0.1", "::1") or parsed.path or parsed.query or parsed.fragment or parsed.username or parsed.password:
        parser.error("Use a loopback HTTPS application origin")
    email = input("Disposable test account email: ").strip()
    password = getpass.getpass("Password: ")
    if input("This test replaces and removes the test avatar. Continue? [y/N] ").lower() != "y":
        return
    session = client(args.ca)
    anonymous = client(args.ca)
    login = request(session, origin, "POST", "/auth/login", json.dumps({"email": email, "password": password}).encode(), "application/json")
    del password
    expect("login", login, 200)
    started = False
    try:
        me = request(session, origin, "GET", "/auth/me")
        expect("current account", me, 200)
        user = json_data(me)
        if user["avatarUrl"] is not None:
            raise RuntimeError("Refusing to overwrite an existing avatar; use an empty disposable account")
        started = True
        near = png_at_size(1536 * 1024)
        exact = png_at_size(MAX_AVATAR)
        expect("anonymous upload rejected", upload(anonymous, origin, near), 401)
        expect("cross-origin upload rejected", upload(session, origin, near, supplied_origin="https://invalid.example"), 403)
        expect("1.5 MiB avatar", upload(session, origin, near), 201)
        expect("exact 2 MiB avatar", upload(session, origin, exact), 201)
        path = "/users/" + urllib.parse.quote(user["id"], safe="") + "/avatar"
        headers, saved = expect("read normalized avatar", request(session, origin, "GET", path), 200)
        if headers.get_content_type() != "image/webp" or not saved.startswith(b"RIFF") or "no-store" not in headers.get("Cache-Control", ""):
            raise RuntimeError("Avatar response contract mismatch")
        expect("one byte over file limit", upload(session, origin, png_at_size(MAX_AVATAR + 1)), 413)
        expect("oversized multipart envelope", upload(session, origin, png_at_size(2400 * 1024)), 413)
        expect("malformed image", upload(session, origin, b"not an image"), 400)
        expect("extra field", upload(session, origin, near, extra=True), 400)
        _, current = expect("avatar unchanged after rejected writes", request(session, origin, "GET", path), 200)
        if current != saved:
            raise RuntimeError("Rejected upload changed the avatar")
        expect("remove avatar", request(session, origin, "DELETE", "/users/me/avatar"), 204)
        expect("removed avatar unavailable", request(session, origin, "GET", path), 404)
        if json_data(request(session, origin, "GET", "/auth/me"))["avatarUrl"] is not None:
            raise RuntimeError("Avatar URL not cleared")
        print("PASS: all gateway avatar checks")
    finally:
        try:
            if started:
                expect("cleanup test avatar", request(session, origin, "DELETE", "/users/me/avatar"), 204)
        finally:
            expect("logout", request(session, origin, "POST", "/auth/logout"), 204)


if __name__ == "__main__":
    main()
