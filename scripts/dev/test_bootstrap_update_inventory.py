"""Mock Docker inventory without starting containers or pulling images."""
import json
from pathlib import Path
import subprocess
import sys
import unittest
from unittest.mock import Mock, patch

import bootstrap_update_identity as identity
import bootstrap_update_inventory as update


SERVICE = "frontend"
REFERENCE = identity.canonical_image(SERVICE)
BASE_REF = "node:22-bookworm-slim"
BASE, OLD, NEW = ("sha256:" + letter * 64 for letter in "abc")


def listed(reference, image):
    repository, tag = reference.rsplit(":", 1)
    return json.dumps({"Repository": repository, "Tag": tag, "ID": image}).encode()


def inspected(image, tags):
    return json.dumps([{"Id": image, "Os": "linux", "Architecture": "amd64",
                        "RepoTags": tags, "Config": {"Labels": None}}]).encode()


def container():
    return {"Id": "d" * 64, "Image": OLD, "Name": "/transcendence-app-dev-frontend-1",
            "Config": {"Image": REFERENCE},
            "State": {"Running": True, "Status": "running", "Paused": False,
                      "Restarting": False, "Dead": False, "OOMKilled": False}}


class InventoryTests(unittest.TestCase):
    def setUp(self):
        self.listing = b"\n".join((listed(BASE_REF, BASE), listed(REFERENCE, NEW)))
        self.images = {BASE: inspected(BASE, [BASE_REF]), OLD: inspected(OLD, []),
                       NEW: inspected(NEW, [REFERENCE])}
        self.get_container = Mock(return_value=container())
        self.verify = Mock()
        self.calls = []

    def read(self, *args):
        self.calls.append(args)
        if args == ("image", "ls", "--all", "--no-trunc", "--format", "{{json .}}"):
            return self.listing
        if len(args) == 3 and args[:2] == ("image", "inspect") and args[2] in self.images:
            return self.images[args[2]]
        self.fail(f"Unexpected Docker command: {args}")

    def capture(self):
        return update.capture_service(SERVICE, base_reference=BASE_REF, read=self.read,
                                      get_container=self.get_container, verify_container=self.verify)

    def test_legacy_path_restored_on_success_and_failure(self):
        original = sys.path[:]
        with update.legacy_module_path():
            self.assertEqual(sys.path[0], str(Path(update.__file__).resolve().parent))
        self.assertEqual(sys.path, original)
        with patch.object(update, "_capture_local", side_effect=RuntimeError("blocked")):
            with self.assertRaisesRegex(RuntimeError, "blocked"):
                update.capture_local(SERVICE)
        self.assertEqual(sys.path, original)

    def test_running_image_and_canonical_tag_are_independent(self):
        result = self.capture()
        self.assertEqual((result.base_image_id, result.platform), (BASE, "linux/amd64"))
        self.assertEqual(result.container.image, OLD)
        self.assertEqual(result.running_image.id, OLD)
        self.assertEqual(result.tagged_image.id, NEW)
        self.assertEqual(self.verify.call_count, 2)
        self.assertTrue(all(call[0] == "image" and call[1] in ("ls", "inspect") for call in self.calls))

    def test_missing_canonical_tag_and_container_are_explicit(self):
        self.listing = listed(BASE_REF, BASE)
        self.get_container.return_value = None
        result = self.capture()
        self.assertIsNone(result.tagged_image)
        self.assertIsNone(result.container)
        self.assertIsNone(result.running_image)

    def test_base_missing_or_ambiguous_tag_blocks(self):
        for listing in (listed(REFERENCE, NEW), self.listing + b"\n" + listed(REFERENCE, OLD)):
            self.listing = listing
            with self.assertRaises(update.InventoryError):
                self.capture()

    def test_inspect_tag_or_id_mismatch_blocks(self):
        for raw in (inspected(NEW, []), inspected(OLD, [REFERENCE])):
            self.images[NEW] = raw
            with self.assertRaises(update.InventoryError):
                self.capture()

    def test_listing_error_is_not_treated_as_missing(self):
        self.listing = b"not JSON"
        with self.assertRaises(update.InventoryError):
            self.capture()

    def test_container_replacement_during_capture_blocks(self):
        self.get_container.side_effect = [container(), container() | {"Id": "e" * 64}]
        with self.assertRaisesRegex(update.InventoryError, "container changed"):
            self.capture()

    def test_tag_move_during_capture_blocks(self):
        def move(service):
            self.listing = listed(BASE_REF, BASE) + b"\n" + listed(REFERENCE, OLD)
            return container()

        self.get_container.side_effect = move
        with self.assertRaisesRegex(update.InventoryError, "references changed"):
            self.capture()

    def test_service_guard_failure_is_not_ignored(self):
        self.verify.side_effect = RuntimeError("guard rejected runtime")
        with self.assertRaisesRegex(RuntimeError, "guard rejected"):
            self.capture()


class PackageIntegrationTests(unittest.TestCase):
    def test_package_capture_imports_real_legacy_helpers_without_docker(self):
        root = Path(__file__).resolve().parents[2]
        code = """
import sys
from unittest.mock import patch
sys.path.insert(0, sys.argv[1])
from scripts.dev import bootstrap_update_inventory as update
before = sys.path[:]
with patch.object(update.os, 'geteuid', return_value=0):
    try:
        update.capture_local('frontend')
    except update.InventoryError as exc:
        assert 'ordinary user' in str(exc)
    else:
        raise AssertionError('Expected root guard')
assert sys.path == before
"""
        result = subprocess.run([sys.executable, "-I", "-c", code, str(root)],
                                cwd=root, capture_output=True, text=True, timeout=30)
        self.assertEqual(result.returncode, 0, result.stderr)


if __name__ == "__main__":
    unittest.main()
