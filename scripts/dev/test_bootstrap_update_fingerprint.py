"""Offline build context contracts; never invoke Docker or modify the checkout."""
from pathlib import Path
import shutil
import tempfile
import unittest
from unittest.mock import patch

import bootstrap_update_fingerprint as update


ROOT = Path(__file__).resolve().parents[2]
BASE = "sha256:" + "a" * 64
OPTIONS = {"base_image_id": BASE, "platform": "linux/amd64"}


class BuildFingerprintTests(unittest.TestCase):
    def setUp(self):
        work = tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.root = Path(work.name)
        for contract in update.CONTRACTS.values():
            context = self.root / contract.context
            context.mkdir(parents=True)
            for name in update.CONTROL:
                shutil.copyfile(ROOT / contract.context / name, context / name)
            for name in contract.files:
                (context / name).write_text("fixture\n")
            for name in contract.directories or ("src",):
                (context / name).mkdir()
                (context / name / "main.txt").write_text("original\n")

    def fingerprint(self, service="frontend", **overrides):
        return update.fingerprint(self.root, service, **(OPTIONS | overrides))

    def test_all_reviewed_contexts(self):
        for service in update.CONTRACTS:
            with self.subTest(service=service):
                result = self.fingerprint(service)
                self.assertEqual(result, self.fingerprint(service))
                self.assertEqual(result.labels()["io.transcendence.build.fingerprint"], result.digest)
                with update.build_snapshot(self.root, service, **OPTIONS) as (context, copied):
                    self.assertEqual(result, copied)
                    self.assertTrue((context / "Dockerfile").is_file())
                self.assertFalse(context.exists())

    def test_dirty_added_deleted_and_mode_changes(self):
        source = self.root / "frontend/src/main.txt"
        original = self.fingerprint()
        source.write_text("updated\n")
        self.assertNotEqual(original, self.fingerprint())
        source.write_text("original\n")
        self.assertEqual(original, self.fingerprint())
        added = source.with_name("new.txt")
        added.write_text("untracked\n")
        self.assertNotEqual(original, self.fingerprint())
        added.unlink()
        source.chmod(0o755)
        self.assertNotEqual(original, self.fingerprint())
        source.unlink()
        self.assertNotEqual(original, self.fingerprint())

    def test_ignored_root_inputs_and_unused_copy_sources(self):
        original = self.fingerprint()
        context = self.root / "frontend"
        (context / "node_modules").mkdir()
        (context / "node_modules/ignored.js").write_text("ignored")
        (context / "debug.log").write_text("ignored")
        self.assertEqual(original, self.fingerprint())
        for service in ("collector", "graph-engine"):
            original = self.fingerprint(service)
            context = self.root / update.CONTRACTS[service].context
            (context / "unused.txt").write_text("not copied")
            self.assertEqual(original, self.fingerprint(service))

    def test_root_only_ignore_is_not_recursive(self):
        original = self.fingerprint()
        (self.root / "frontend/src/debug.log").write_text("actually copied")
        self.assertNotEqual(original, self.fingerprint())

    def test_base_platform_and_manifest_changes(self):
        original = self.fingerprint()
        self.assertNotEqual(original, self.fingerprint(base_image_id="sha256:" + "b" * 64))
        self.assertNotEqual(original, self.fingerprint(platform="linux/arm64"))
        (self.root / "frontend/package-lock.json").write_text("updated")
        self.assertNotEqual(original, self.fingerprint())
        with self.assertRaises(update.FingerprintError):
            self.fingerprint(base_image_id="node:latest")
        with self.assertRaises(update.FingerprintError):
            self.fingerprint(platform="windows/amd64")

    def test_control_drift_and_missing_inputs_fail_closed(self):
        context = self.root / "frontend"
        dockerfile = context / "Dockerfile"
        content = dockerfile.read_bytes()
        dockerfile.write_bytes(content + b"\nRUN echo unreviewed\n")
        with self.assertRaises(update.FingerprintError):
            self.fingerprint()
        dockerfile.write_bytes(content)
        override = context / "Dockerfile.dockerignore"
        override.touch()
        with self.assertRaises(update.FingerprintError):
            self.fingerprint()
        override.unlink()
        (context / "package.json").unlink()
        with self.assertRaises(update.FingerprintError):
            self.fingerprint()

    def test_private_and_nonregular_inputs_fail_closed(self):
        context = self.root / "frontend"
        secret = context / ".env.local"
        secret.write_text("not for logs")
        with self.assertRaisesRegex(update.FingerprintError, "Potentially private"):
            self.fingerprint()
        secret.unlink()
        link = context / "src/link"
        link.symlink_to(context / "package.json")
        with self.assertRaises(update.FingerprintError):
            self.fingerprint()
        link.unlink()
        link.hardlink_to(context / "package.json")
        with self.assertRaises(update.FingerprintError):
            self.fingerprint()

    def test_snapshot_is_independent_of_live_changes(self):
        original = self.fingerprint()
        with update.build_snapshot(self.root, "frontend", **OPTIONS) as (context, copied):
            (self.root / "frontend/src/main.txt").write_text("changed during build")
            self.assertEqual("original\n", (context / "src/main.txt").read_text())
            self.assertEqual(original, copied)
            self.assertNotEqual(copied, self.fingerprint())

    def test_snapshot_rejects_source_change_before_yield(self):
        real = update.fingerprint

        def changed(root, service, **options):
            if root == self.root:
                (root / "frontend/src/main.txt").write_text("changed during snapshot")
            return real(root, service, **options)

        with patch.object(update, "fingerprint", side_effect=changed):
            with self.assertRaisesRegex(update.FingerprintError, "changed during snapshot"):
                with update.build_snapshot(self.root, "frontend", **OPTIONS):
                    self.fail("Unverified snapshot was yielded")


if __name__ == "__main__":
    unittest.main()
