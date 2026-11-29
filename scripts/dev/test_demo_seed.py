"""Offline demo seeding regression tests; no live accounts or Docker access."""
import contextlib
import io
from pathlib import Path
import struct
import subprocess
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch
from uuid import uuid4
import zlib

from scripts.dev import demo_seed as seed
from scripts.dev import demo_seed_data as data
from scripts.dev.demo_seed_api import Api, ApiError, LocalHTTPS
from scripts.dev.demo_seed_state import State, SeedError, private_directory


def uid():
    return str(uuid4())


class FakeApi:
    """In-memory implementation of the relevant API contract, not a real backend."""
    def __init__(self):
        self.users = {}
        self.passwords = {}
        self.sessions = {}
        self.edges = {}
        self.messages = []
        self.writes = []
        self.logins = 0

    def public(self, key):
        return self.users[key].copy()

    def key_for(self, user_id):
        return next(key for key, user in self.users.items() if user["id"] == user_id)

    def register(self, user, password):
        if user.key in self.users:
            raise ApiError(409)
        self.writes.append("register")
        self.users[user.key] = {"id": uid(), "displayName": user.name,
                                "email": user.email, "avatarUrl": None}
        self.passwords[user.key] = password
        return self.public(user.key)

    def login(self, user, password):
        self.logins += 1
        if self.passwords.get(user.key) != password:
            raise ApiError(401)
        sid = uid()
        self.sessions[sid] = user.key
        return self.public(user.key), sid

    def logout(self, sid):
        del self.sessions[sid]

    def upload(self, sid, image):
        key = self.sessions[sid]
        self.writes.append("avatar")
        self.users[key]["avatarUrl"] = "/api/v1/users/" + self.users[key]["id"] + "/avatar"
        return self.public(key)

    def friend_request(self, sid, peer):
        left, right = self.sessions[sid], self.key_for(peer)
        pair = tuple(sorted((left, right)))
        if pair in self.edges:
            raise ApiError(409)
        self.writes.append("request")
        row = {"id": uid(), "sender": left, "recipient": right, "status": "pending"}
        self.edges[pair] = row
        return {"id": row["id"], "status": "pending", "direction": "outgoing",
                "user": self.public(right)}

    def accept(self, sid, request_id):
        right = self.sessions[sid]
        row = next(row for row in self.edges.values() if row["id"] == request_id)
        if row["recipient"] != right or row["status"] != "pending":
            raise ApiError(404)
        self.writes.append("accept")
        row["status"] = "accepted"
        return {"id": request_id, "status": "accepted", "user": self.public(row["sender"])}

    def message(self, sid, peer, client_id, content):
        left, right = self.sessions[sid], self.key_for(peer)
        if self.edges[tuple(sorted((left, right)))]["status"] != "accepted":
            raise ApiError(404)
        self.writes.append("message")
        row = {"id": uid(), "senderId": self.users[left]["id"], "recipientId": peer,
               "clientMessageId": client_id, "content": content}
        self.messages.append(row)
        return row.copy()

    def friends(self, sid):
        key = self.sessions[sid]
        return [{"user": self.public(b if a == key else a), "isOnline": False}
                for (a, b), row in self.edges.items()
                if key in (a, b) and row["status"] == "accepted"]

    def requests(self, sid):
        key = self.sessions[sid]
        result = {"incoming": [], "outgoing": []}
        for row in self.edges.values():
            if row["status"] != "pending":
                continue
            if row["sender"] == key:
                result["outgoing"].append({"user": self.public(row["recipient"])})
            if row["recipient"] == key:
                result["incoming"].append({"user": self.public(row["sender"])})
        return result

    def request(self, method, path, *, sid):
        assert (method, path) == ("GET", "/api/v1/auth/me")
        return self.public(self.sessions[sid])

    def pages(self, sid, path, field):
        own = self.users[self.sessions[sid]]["id"]
        if field == "items":
            assert path == "/api/v1/messages/conversations"
            peers = {row["recipientId"] if row["senderId"] == own else row["senderId"]
                     for row in self.messages if own in (row["senderId"], row["recipientId"])}
            for peer in peers:
                yield {"user": self.public(self.key_for(peer))}
        else:
            peer = path.rsplit("/", 1)[1]
            yield from (row.copy() for row in self.messages
                        if {own, peer} == {row["senderId"], row["recipientId"]})


class DatasetTests(unittest.TestCase):
    def test_counts_roles_and_rate_limits(self):
        keys = {user.key for user in data.USERS}
        self.assertEqual(len(keys), 8)
        self.assertEqual(sum(user.custom_avatar for user in data.USERS), 6)
        edges = data.ACCEPTED + data.PENDING
        self.assertEqual(len({frozenset(pair) for pair in edges}), 14)
        self.assertTrue(all(a in keys and b in keys and a != b for a, b in edges))
        self.assertFalse(any(data.C in pair for pair in edges))
        self.assertIn((data.A, data.B), data.ACCEPTED)
        self.assertIn((data.D, data.A), data.PENDING)
        self.assertIn((data.A, data.E), data.PENDING)
        self.assertEqual(len(data.CONVERSATIONS), 4)
        self.assertEqual(sum(len(messages) for _, _, messages in data.CONVERSATIONS), 24)
        for left, right, messages in data.CONVERSATIONS:
            self.assertIn(frozenset((left, right)), {frozenset(pair) for pair in data.ACCEPTED})
            self.assertTrue(all(0 < len(message) <= 2000 for message in messages))
        self.assertLessEqual(len(data.USERS), 10)
        self.assertLessEqual(len(edges), 30)

    def test_png_valid_and_deterministic(self):
        images = set()
        for user in data.USERS:
            image = data.avatar_png(user.key)
            self.assertEqual(image, data.avatar_png(user.key))
            self.assertEqual(image[:8], b"\x89PNG\r\n\x1a\n")
            self.assertEqual(struct.unpack(">II", image[16:24]), (96, 96))
            length = struct.unpack(">I", image[33:37])[0]
            self.assertEqual(image[37:41], b"IDAT")
            pixels = zlib.decompress(image[41:41 + length])
            self.assertEqual(len(pixels), 96 * (1 + 96 * 3))
            self.assertTrue(any(pixels))
            images.add(image)
        self.assertEqual(len(images), len(data.USERS))


class StateAndSeedTests(unittest.TestCase):
    def setUp(self):
        # Use the runner's private home, not a world-writable /tmp ancestor.
        self.tmp = tempfile.TemporaryDirectory(dir=Path.home())
        self.addCleanup(self.tmp.cleanup)
        self.directory = Path(self.tmp.name) / "state"
        self.state = State(self.directory, "https://localhost:8443")
        self.api = FakeApi()
        self.stdout = io.StringIO()
        # Suppress all normal output; never reveal demo credentials in tests.
        self.enterContext(contextlib.redirect_stdout(self.stdout))
        self.patcher = patch.object(seed, "show_credentials")
        self.patcher.start()
        self.addCleanup(self.patcher.stop)

    def run_seed(self):
        with self.state.locked():
            seed.seed(self.api, self.state)

    def run_status(self):
        with self.state.locked():
            seed.status(self.api, self.state)

    def test_initial_seed_and_noop_rerun(self):
        self.run_seed()
        self.assertEqual(self.state.manifest["status"], "complete")
        self.assertEqual(self.api.logins, 8)
        self.assertEqual(len(self.api.messages), 24)
        self.assertEqual(len(self.api.edges), 14)
        self.assertEqual(len(self.api.writes), 62)
        self.assertEqual(len(self.state.manifest["finished"]), 62)
        self.assertEqual(self.api.sessions, {})
        self.assertEqual(self.directory.stat().st_mode & 0o777, 0o700)
        for file in self.directory.iterdir():
            self.assertEqual(file.stat().st_mode & 0o777, 0o600)
        old = list(self.api.writes)
        self.run_seed()
        self.assertEqual(self.api.writes, old)
        self.assertEqual(self.api.logins, 8)
        for password in self.state.passwords.values():
            self.assertNotIn(password, self.stdout.getvalue())
            self.assertNotIn(password, (self.directory / "manifest.json").read_text())

    def test_status_reflects_edits_without_repair(self):
        self.run_seed()
        self.api.users[data.A]["displayName"] = "Changed demo name"
        self.api.users[data.A]["avatarUrl"] = None
        del self.api.edges[tuple(sorted((data.A, data.B)))]
        # Existing history remains even when the friendship is removed.
        self.api.messages.append({"id": uid(), "senderId": self.api.users[data.A]["id"],
                                  "recipientId": self.api.users[data.F]["id"]})
        old = list(self.api.writes)
        self.run_seed()
        self.run_status()
        self.assertEqual(self.api.writes, old)
        self.assertEqual(self.api.sessions, {})
        self.assertIn("Changed demo name", self.stdout.getvalue())
        self.assertIn("custom_avatars: 5", self.stdout.getvalue())
        self.assertIn("accepted: 9", self.stdout.getvalue())
        self.assertIn("messages: 25", self.stdout.getvalue())

    def test_collision_does_not_adopt_existing_account(self):
        existing = self.api.register(data.USERS[0], "not-a-demo-password")
        old = list(self.api.writes)
        with self.assertRaisesRegex(SeedError, "collision"):
            self.run_seed()
        self.assertEqual(self.api.writes, old)
        self.assertEqual(self.api.logins, 0)
        self.assertEqual(self.api.users[data.A], existing)
        self.assertEqual(self.state.manifest["users"], {})
        with self.assertRaisesRegex(SeedError, "Incomplete demo run"):
            self.run_seed()

    def test_lost_registration_response_is_never_replayed(self):
        original = self.api.register

        def lost(user, password):
            original(user, password)
            raise SeedError("response lost")

        with patch.object(self.api, "register", side_effect=lost):
            with self.assertRaisesRegex(SeedError, "response lost"):
                self.run_seed()
        self.assertEqual(self.state.manifest["pending"], "register:" + data.A)
        self.assertEqual(len(self.api.users), 1)
        with self.assertRaisesRegex(SeedError, "Incomplete demo run"):
            self.run_seed()
        self.assertEqual(len(self.api.users), 1)

    def test_incomplete_status_reports_only_confirmed_users(self):
        with patch.object(self.api, "upload", side_effect=SeedError("failed")):
            with self.assertRaises(SeedError):
                self.run_seed()
        with self.assertRaisesRegex(SeedError, "Dataset incomplete"):
            self.run_status()
        self.assertIn("Confirmed registrations: 8", self.stdout.getvalue())
        self.assertEqual(self.api.sessions, {})
        self.assertEqual(self.state.manifest["status"], "incomplete")

    def test_invalid_credentials_are_never_reset(self):
        self.run_seed()
        self.api.passwords[data.A] = "changed"
        old = list(self.api.writes)
        with self.assertRaisesRegex(SeedError, "no longer valid"):
            self.run_status()
        self.assertEqual(self.api.writes, old)
        self.assertEqual(self.api.passwords[data.A], "changed")

    def test_identity_mismatch_stops_and_closes_session(self):
        self.run_seed()
        self.api.users[data.A]["id"] = uid()
        with self.assertRaisesRegex(SeedError, "identity conflict"):
            self.run_status()
        self.assertEqual(self.api.sessions, {})

    def test_credentials_use_full_email_addresses(self):
        self.run_seed()
        with self.state.locked():
            stored = self.state.read("credentials.json")
        expected = {
            user.email: self.state.passwords[user.key]
            for user in data.USERS
        }
        self.assertTrue(stored["passwords"] == expected)
        self.assertEqual(stored["run_id"], self.state.manifest["run_id"])
        self.assertEqual(
            (self.directory / "credentials.json").stat().st_mode & 0o777,
            0o600,
        )

    def test_legacy_credentials_migrate_without_account_changes(self):
        self.run_seed()
        passwords = self.state.passwords.copy()
        old_writes = list(self.api.writes)
        with self.state.locked():
            self.state.write("credentials.json", {
                "run_id": self.state.manifest["run_id"],
                "passwords": passwords,
            })
        self.run_seed()
        self.assertTrue(self.state.passwords == passwords)
        self.assertEqual(self.api.writes, old_writes)
        self.assertEqual(self.api.logins, 8)
        with self.state.locked():
            stored = self.state.read("credentials.json")
        self.assertTrue(stored["passwords"] == {
            user.email: passwords[user.key] for user in data.USERS
        })

    def test_mixed_credential_keys_are_refused(self):
        self.run_seed()
        with self.state.locked():
            stored = self.state.read("credentials.json")
            user = data.USERS[0]
            stored["passwords"][user.key] = stored["passwords"].pop(user.email)
            self.state.write("credentials.json", stored)
        with self.assertRaisesRegex(SeedError, "Demo state is invalid"):
            self.run_seed()

    def test_missing_credentials_fail_closed(self):
        self.run_seed()
        (self.directory / "credentials.json").unlink()
        with self.assertRaisesRegex(SeedError, "missing credentials"):
            self.run_seed()
        self.assertFalse((self.directory / "credentials.json").exists())

    def test_unsafe_credentials_and_symlink_refused(self):
        self.run_seed()
        path = self.directory / "credentials.json"
        path.chmod(0o644)
        with self.assertRaisesRegex(SeedError, "Unsafe demo state file"):
            self.run_seed()
        path.chmod(0o600)
        path.rename(self.directory / "saved.json")
        path.symlink_to(self.directory / "saved.json")
        with self.assertRaises(OSError):
            self.run_seed()

    def test_json_null_not_treated_as_missing_state(self):
        self.directory.mkdir(mode=0o700)
        path = self.directory / "manifest.json"
        path.write_text("null")
        path.chmod(0o600)
        with self.assertRaisesRegex(SeedError, "Invalid demo state"):
            self.run_seed()

    def test_origin_mismatch_refused(self):
        self.run_seed()
        different = State(self.directory, "https://another.test:8443")
        with different.locked(), self.assertRaisesRegex(SeedError, "another checkout/origin"):
            different.load()

    def test_concurrent_lock_refused(self):
        with self.state.locked():
            with self.assertRaisesRegex(SeedError, "Another demo seed"):
                with State(self.directory, self.state.origin).locked():
                    self.fail("second lock acquired")

    def test_world_writable_ancestor_refused(self):
        parent = Path(self.tmp.name) / "unsafe"
        parent.mkdir()
        parent.chmod(0o777)
        with self.assertRaisesRegex(SeedError, "Unsafe demo state directory"):
            private_directory(parent / "state")


class ApiTests(unittest.TestCase):
    def api(self):
        with patch("scripts.dev.demo_seed_api.ssl.create_default_context"):
            return Api(SimpleNamespace(domain="localhost", https_port=8443,
                                       app_origin="https://localhost:8443"), "/unused/ca.pem")

    def test_session_cookie_matches_backend_base64url_contract(self):
        api = self.api()
        token = "Ab9_-" * 8 + "Ab9"
        result = (200, [("Set-Cookie", f"sid={token}; Path=/; HttpOnly; Secure; SameSite=Lax")],
                  b'{"data":{"id":"user"}}')
        with patch.object(api, "once", return_value=result):
            profile, sid = api.login(data.USERS[0], "dummy")
        self.assertEqual(sid, token)
        self.assertEqual(profile, {"id": "user"})

    def test_missing_secure_cookie_rejected(self):
        api = self.api()
        with patch.object(api, "once", return_value=(200, [("Set-Cookie", "sid=" + "a"*43 + "; HttpOnly")],
                                                    b'{"data":{}}')):
            with self.assertRaisesRegex(SeedError, "session cookie"):
                api.login(data.USERS[0], "dummy")

    def test_429_has_one_bounded_retry(self):
        api = self.api()
        with patch.object(api, "once", side_effect=[(429, [], b""),
                                                    (200, [], b'{"data":{}}'),
                                                    (429, [], b"")]) as request, \
             patch("scripts.dev.demo_seed_api.time.sleep") as sleep, \
             contextlib.redirect_stdout(io.StringIO()):
            api.request("GET", "/api/v1/auth/me")
            with self.assertRaisesRegex(SeedError, "Rate limit still active"):
                api.request("GET", "/api/v1/auth/me")
        sleep.assert_called_once_with(61)
        self.assertEqual(request.call_count, 3)

    def test_no_retry_on_server_error_or_unknown_outcome(self):
        for failure in ((500, [], b"secret response"), SeedError("unknown outcome")):
            api = self.api()
            with patch.object(api, "once", side_effect=[failure]) as request, \
                 patch("scripts.dev.demo_seed_api.time.sleep") as sleep:
                with self.assertRaises(SeedError) as exc:
                    api.register(data.USERS[0], "dummy")
                self.assertNotIn("secret response", str(exc.exception))
                self.assertEqual(request.call_count, 1)
                sleep.assert_not_called()

    def test_multipart_uses_existing_file_field(self):
        api = self.api()
        image = data.avatar_png(data.A)
        with patch.object(api, "once", return_value=(201, [], b'{"data":{}}')) as request:
            api.upload("token", image)
        method, path, body, content_type, sid = request.call_args.args
        self.assertEqual((method, path, sid), ("POST", "/api/v1/users/me/avatar", "token"))
        self.assertIn(b'name="file"', body)
        self.assertIn(image, body)
        self.assertTrue(content_type.startswith("multipart/form-data; boundary="))

    def test_pagination_cycle_rejected(self):
        api = self.api()
        cursor = uid()
        with patch.object(api, "request", return_value={"items": [], "nextCursor": cursor}):
            with self.assertRaisesRegex(SeedError, "repeated"):
                list(api.pages("token", "/api/v1/messages/conversations", "items"))

    def test_loopback_pinned_and_tls_hostname_preserved(self):
        context, raw = Mock(), Mock()
        conn = LocalHTTPS("transcendence.test", 8443, context=context, timeout=12)
        with patch("scripts.dev.demo_seed_api.socket.create_connection", return_value=raw) as connect:
            conn.connect()
        connect.assert_called_once_with(("127.0.0.1", 8443), 12)
        context.wrap_socket.assert_called_once_with(raw, server_hostname="transcendence.test")

    def test_missing_pagination_cursor_rejected(self):
        api = self.api()
        with patch.object(api, "request", return_value={"items": []}):
            with self.assertRaisesRegex(SeedError, "Invalid paginated"):
                list(api.pages("token", "/api/v1/messages/conversations", "items"))

    def test_make_targets_are_explicit(self):
        root = Path(__file__).resolve().parents[2]
        result = subprocess.run(["make", "--no-print-directory", "-n", "demo-seed", "demo-seed-status"],
                                cwd=root, capture_output=True, text=True, check=True)
        self.assertEqual(result.stdout.splitlines(), [
            "python3 -m scripts.dev.demo_seed seed", "python3 -m scripts.dev.demo_seed status"
        ])


if __name__ == "__main__":
    unittest.main()
