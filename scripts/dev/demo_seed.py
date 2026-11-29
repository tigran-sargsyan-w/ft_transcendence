"""Explicit, non-destructive demo user data seeding over local HTTPS/WAF."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
from contextlib import contextmanager
from uuid import UUID, uuid5

from . import configuration
from .demo_seed_api import Api, ApiError
from .demo_seed_data import USERS, ACCEPTED, PENDING, CONVERSATIONS, EXPECTED, avatar_png, A, B, C
from .demo_seed_state import SeedError, State, state_path, valid_uuid

ROOT = configuration.ROOT
BY_KEY = {user.key: user for user in USERS}


def local_api(config):
    """Reuse the trusted app check, not the unrelated monitoring readiness path."""
    if os.geteuid() == 0 or os.environ.get("CI") or os.environ.get("GITHUB_ACTIONS"):
        raise SeedError("Use an ordinary local development operator, not root or CI")
    if any(os.environ.get(key) for key in ("DOCKER_HOST", "DOCKER_CONTEXT")):
        raise SeedError("Docker context overrides are not allowed")
    context = subprocess.run(
        ["docker", "context", "inspect", "--format", "{{json .Endpoints.docker}}"],
        capture_output=True, text=True, check=False, timeout=10,
    )
    try:
        endpoint = json.loads(context.stdout) if not context.returncode else {}
    except ValueError:
        endpoint = {}
    if not isinstance(endpoint, dict) or endpoint.get("Host") != "unix:///var/run/docker.sock":
        raise SeedError("Expected the local development Docker Unix socket")
    print("CHECK: trusted local HTTPS/WAF application and dependencies", flush=True)
    result = subprocess.run(
        [str(ROOT / "scripts/bootstrap.sh"), "--check-nginx"], cwd=ROOT,
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False, timeout=120,
    )
    if result.returncode:
        raise SeedError("Application not ready; inspect ./scripts/bootstrap.sh --check-nginx")
    # The existing helper reads only the public mkcert CA (not its private key).
    from . import certificates
    ca = Path(certificates.curl_ca_args()[1])
    api = Api(config, ca)
    health = api.request("GET", "/api/v1/health")
    if not isinstance(health, dict) or health.get("status") != "ok" or health.get("database") != "ok":
        raise SeedError("Application health is not ready")
    # A healthy old backend image is not sufficient: verify the expected
    # protected routes are present before the first registration.
    for path in ("/api/v1/messages/conversations", "/api/v1/users/me/friends",
                 "/api/v1/users/00000000-0000-4000-8000-000000000000/avatar"):
        status, _, _ = api.once("GET", path, None, None, None)
        if status != 401:
            raise SeedError("Required protected user-interaction API unavailable; verify current runtime")
    return api


def check_identity(data, user, expected_id=None):
    if (not isinstance(data, dict) or data.get("email") != user.email
            or not valid_uuid(data.get("id"))
            or not isinstance(data.get("displayName"), str)
            or not (data.get("avatarUrl") is None or isinstance(data["avatarUrl"], str))
            or (expected_id is not None and data["id"] != expected_id)):
        raise SeedError("Demo account identity conflict; refusing to use this account")


@contextmanager
def sessions(api, state):
    """Authenticate only locally recorded demo identities. Never persist cookies."""
    active = {}
    profiles = {}
    try:
        yield active, profiles
    finally:
        # Close every session we obtained even if a later operation failed.
        # A lost login/logout response may leave a server-side expiring session.
        failed = False
        for sid in active.values():
            try:
                api.logout(sid)
            except SeedError:
                failed = True
        if failed:
            print("WARN: Some demo sessions could not be closed; normal expiry applies",
                  file=sys.stderr, flush=True)


def authenticate(api, state, active, profiles, key):
    user = BY_KEY[key]
    try:
        data, sid = api.login(user, state.passwords[key])
    except ApiError as exc:
        if exc.status == 401:
            raise SeedError(f"Demo credentials no longer valid for {user.email}; no password reset") from None
        raise
    # Ensure even a mismatched identity's newly created session is closed.
    active[key] = sid
    check_identity(data, user, state.manifest["users"][key])
    profiles[key] = data


def snapshot(api, active, profiles):
    """Actual current data among verified demo accounts; never print private messages."""
    ids = {key: profile["id"] for key, profile in profiles.items()}
    by_id = {value: key for key, value in ids.items()}
    accepted, pending, conversations = set(), set(), set()
    seen_messages = set()
    online = set()
    for key, sid in active.items():
        friends = api.friends(sid)
        requests = api.requests(sid)
        if not isinstance(friends, list) or not isinstance(requests, dict):
            raise SeedError("Invalid friendship status response")
        for row in friends:
            peer = by_id.get(row["user"]["id"])
            if peer and peer != key:
                accepted.add(tuple(sorted((key, peer))))
                if row.get("isOnline") is True:
                    online.add(peer)
        for direction in ("incoming", "outgoing"):
            rows = requests[direction]
            if not isinstance(rows, list):
                raise SeedError("Invalid pending request response")
            for row in rows:
                peer = by_id.get(row["user"]["id"])
                if peer and peer != key:
                    pending.add((peer, key) if direction == "incoming" else (key, peer))
        for row in api.pages(sid, "/api/v1/messages/conversations", "items"):
            peer = by_id.get(row["user"]["id"])
            if not peer or peer == key:
                continue
            pair = tuple(sorted((key, peer)))
            if pair in conversations:
                continue
            conversations.add(pair)
            for message in api.pages(sid, f"/api/v1/messages/{ids[peer]}", "messages"):
                if ({message["senderId"], message["recipientId"]} != {ids[key], ids[peer]}
                        or not valid_uuid(message["id"])):
                    raise SeedError("Unexpected conversation participant or identity")
                seen_messages.add(message["id"])
    custom = sum(bool(profile["avatarUrl"]) for profile in profiles.values())
    counts = {
        "users": len(profiles), "custom_avatars": custom,
        "default_avatars": len(profiles) - custom, "accepted": len(accepted),
        "pending": len(pending), "conversations": len(conversations),
        "messages": len(seen_messages),
    }
    return counts, accepted, pending, conversations, online


def show_snapshot(profiles, result):
    counts, accepted, pending, conversations, online = result
    print("Actual demo data (relationships and messages between verified demo accounts):")
    for name, count in counts.items():
        print(f"  {name}: {count}")
    print("Accounts:")
    for key, profile in profiles.items():
        # Display names are user-editable. ASCII JSON escaping prevents
        # control sequences, bidi escapes, or multi-line terminal injection.
        name = json.dumps(profile["displayName"], ensure_ascii=True)
        avatar = "custom" if profile["avatarUrl"] else "default"
        presence = "online" if key in online else "not observed online"
        print(f"  {BY_KEY[key].email}: {name} ({avatar}; {presence})")
    for label, pairs in (("Accepted friendships", accepted), ("Pending requests (sender -> recipient)", pending),
                         ("Conversations", conversations)):
        print(label + ":")
        for left, right in sorted(pairs):
            print(f"  {left} -> {right}" if pairs is pending else f"  {left} / {right}")
    print("Primary demo accounts: " + BY_KEY[A].email + " and " + BY_KEY[B].email)
    print("Initial unrelated account: " + BY_KEY[C].email + " (see actual states above)")
    print("Use independent browser profiles for live presence and messaging.")


def show_credentials(state, profiles):
    """Explicit local terminal confirmation; never send credentials to stdout."""
    if not profiles or not sys.stdin.isatty() or not sys.stdout.isatty():
        return
    try:
        with open("/dev/tty", "r", encoding="utf-8") as answer, \
             open("/dev/tty", "w", encoding="utf-8") as terminal:
            terminal.write("Display verified demo-only login credentials? [y/N] ")
            terminal.flush()
            if answer.readline().strip().lower() not in ("y", "yes"):
                return
            for key in profiles:
                terminal.write(f"{BY_KEY[key].email}  {state.passwords[key]}\n")
            terminal.flush()
    except OSError:
        print("WARN: Local credential display unavailable", file=sys.stderr)


def mutation(state, step, action, validate=None):
    state.begin(step)
    result = action()
    if validate:
        validate(result)
    state.finish(step)
    return result


def seed(api, state):
    if state.load():
        if state.manifest["status"] == "complete":
            print("KEEP: demo dataset already seeded; no application writes or logins")
            print("Run make demo-seed-status for current state and credentials.")
            return
        raise SeedError("Incomplete demo run; inspect make demo-seed-status. No automatic replay or reset")
    state.initialize()
    with sessions(api, state) as (active, profiles):
        for user in USERS:
            step = "register:" + user.key
            state.begin(step)
            try:
                data = api.register(user, state.passwords[user.key])
            except ApiError as exc:
                if exc.status == 409:
                    raise SeedError(f"Demo email collision: {user.email}; existing account untouched") from None
                raise
            check_identity(data, user)
            state.finish(step, (user.key, data["id"]))
            authenticate(api, state, active, profiles, user.key)
        print("PASS: eight registered and authenticated demo identities", flush=True)
        ids = state.manifest["users"]
        for user in USERS:
            if user.custom_avatar:
                def verify_avatar(data, user=user):
                    check_identity(data, user, ids[user.key])
                    if data.get("avatarUrl") != f"/api/v1/users/{ids[user.key]}/avatar":
                        raise SeedError("Unexpected avatar response")
                mutation(state, "avatar:" + user.key,
                         lambda: api.upload(active[user.key], avatar_png(user.key)),
                         verify_avatar)
        print("PASS: six custom avatar uploads", flush=True)
        for left, right in ACCEPTED + PENDING:
            def verify_request(row):
                if (not valid_uuid(row.get("id")) or row.get("status") != "pending"
                        or row.get("direction") != "outgoing" or row["user"]["id"] != ids[right]):
                    raise SeedError("Unexpected friend request response")
            row = mutation(state, f"request:{left}:{right}",
                           lambda: api.friend_request(active[left], ids[right]), verify_request)
            if (left, right) in ACCEPTED:
                def verify_accept(data):
                    if (data.get("id") != row["id"] or data.get("status") != "accepted"
                            or data["user"]["id"] != ids[left]):
                        raise SeedError("Unexpected friend acceptance response")
                mutation(state, f"accept:{left}:{right}",
                         lambda: api.accept(active[right], row["id"]), verify_accept)
        print("PASS: initial accepted friendships and pending requests", flush=True)
        for first, second, messages in CONVERSATIONS:
            for index, content in enumerate(messages):
                sender, peer = (first, second) if index % 2 == 0 else (second, first)
                step = f"message:{first}:{second}:{index}"
                client_id = str(uuid5(UUID(state.manifest["run_id"]), step))
                def verify_message(data):
                    if (not valid_uuid(data.get("id")) or data.get("senderId") != ids[sender]
                            or data.get("recipientId") != ids[peer]
                            or data.get("clientMessageId") != client_id or data.get("content") != content):
                        raise SeedError("Unexpected direct message response")
                mutation(state, step, lambda: api.message(active[sender], ids[peer], client_id, content),
                         verify_message)
        # Refresh the authenticated profiles without additional login attempts.
        for key, sid in active.items():
            profile = api.request("GET", "/api/v1/auth/me", sid=sid)
            check_identity(profile, BY_KEY[key], ids[key])
            profiles[key] = profile
        actual = snapshot(api, active, profiles)
        if (actual[0] != EXPECTED
                or actual[1] != {tuple(sorted(pair)) for pair in ACCEPTED}
                or actual[2] != set(PENDING)
                or actual[3] != {tuple(sorted((a, b))) for a, b, _ in CONVERSATIONS}):
            raise SeedError("Initial dataset differs from the intended plan; no repair or replay")
        state.complete()
        show_snapshot(profiles, actual)
        print("RESULT: DEMO USER DATA READY", flush=True)
        show_credentials(state, profiles)


def status(api, state):
    if not state.load():
        print("STATUS: NO LOCAL DEMO DATASET; run make demo-seed")
        return
    incomplete = state.manifest["status"] != "complete"
    print("Local seed state: " + state.manifest["status"])
    if incomplete:
        print("Confirmed registrations: " + str(len(state.manifest["users"])))
        print("Confirmed mutation steps: " + str(len(state.manifest["finished"])))
        print("Unresolved mutation: " + (json.dumps(state.manifest["pending"], ensure_ascii=True)
                                          if state.manifest["pending"] else "none recorded"))
        # Journal labels contain only predefined synthetic identifiers.
        print("An interrupted dataset is not replayed or repaired automatically.")
    with sessions(api, state) as (active, profiles):
        for user in USERS:
            if user.key in state.manifest["users"]:
                authenticate(api, state, active, profiles, user.key)
        show_snapshot(profiles, snapshot(api, active, profiles))
        show_credentials(state, profiles)
    if incomplete:
        raise SeedError("Dataset incomplete; counts cover only confirmed demo identities")
    print("RESULT: DEMO DATA STATUS VERIFIED")


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("seed", "status"))
    args = parser.parse_args(argv)
    try:
        if os.geteuid() == 0 or os.environ.get("CI") or os.environ.get("GITHUB_ACTIONS"):
            raise SeedError("Use an ordinary local development operator, not root or CI")
        config = configuration.load()
        state = State(state_path(), config.app_origin)
        with state.locked():
            # Fast path: completed seeds never replay data or spend login quota.
            # Readiness still required for actual creation and status.
            if args.mode == "seed" and state.load():
                seed(None, state)
            else:
                api = local_api(config)
                (seed if args.mode == "seed" else status)(api, state)
        return 0
    except SeedError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
    except KeyboardInterrupt:
        print("ERROR: Demo operation interrupted; no automatic replay", file=sys.stderr)
    except Exception:
        # Do not print server payloads, cookies, passwords, paths or tracebacks.
        print("ERROR: Demo prerequisite, local state or API verification failed (details withheld)",
              file=sys.stderr)
    print("RESULT: DEMO OPERATION REFUSED (no reset or cleanup performed)", file=sys.stderr)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
