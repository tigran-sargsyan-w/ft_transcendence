"""Offline baseline schema, trust boundary and non-destructive storage tests."""
from dataclasses import replace
import json
from pathlib import Path
import tempfile
import unittest

import bootstrap_update_baseline as baseline
import bootstrap_update_identity as identity


def evidence():
    return baseline.Evidence("/checkout", "a" * 64,
                             tuple((p, "b" * 64) for p in sorted(baseline.runtime.PROJECTS)),
                             tuple(baseline.ContainerEvidence(p, s, f"{i:064x}", "sha256:" + "c" * 64,
                                                              "d" * 64, "e" * 64)
                                   for i, (p, s) in enumerate(baseline.KEYS)), "f" * 64)


class BaselineTests(unittest.TestCase):
    def setUp(self):
        work = tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.state = Path(work.name) / "state"
        self.state.mkdir(mode=0o700)
        self.path = self.state / baseline.FILENAME
        self.current = evidence()

    def record(self):
        baseline.record_initial(self.state, self.current, attestation=baseline.ATTESTATION)

    def test_roundtrip_and_private_initial_record(self):
        self.record()
        self.assertEqual(self.path.stat().st_mode & 0o777, 0o600)
        self.assertEqual(baseline.load(self.state), self.current)
        self.assertEqual(list(self.state.iterdir()), [self.path])

    def test_missing_is_unknown_and_read_does_not_create_state(self):
        self.assertIsNone(baseline.load(self.state))
        self.assertIsNone(baseline.load(self.state / "absent"))
        self.assertFalse((self.state / "absent").exists())
        self.assertIs(baseline.compare(self.current, None), identity.Drift.UNKNOWN)

    def test_attestation_and_no_overwrite(self):
        with self.assertRaises(baseline.BaselineError):
            baseline.record_initial(self.state, self.current, attestation="yes")
        self.assertFalse(self.path.exists())
        self.record()
        with self.assertRaisesRegex(baseline.BaselineError, "retained"):
            baseline.record_initial(self.state, replace(self.current, daemon="0" * 64),
                                    attestation=baseline.ATTESTATION)
        self.assertEqual(baseline.load(self.state), self.current)
        self.assertEqual(list(self.state.iterdir()), [self.path])

    def test_scope_and_container_changes_are_drift(self):
        self.assertIs(baseline.compare(self.current, self.current), identity.Drift.MATCH)
        for changed in (replace(self.current, checkout="/another"), replace(self.current, daemon="0" * 64),
                        replace(self.current, resources="1" * 64),
                        replace(self.current, containers=(replace(self.current.containers[0], lifecycle="0" * 64),)
                                + self.current.containers[1:])):
            self.assertIs(baseline.compare(changed, self.current), identity.Drift.CHANGED)

    def test_incomplete_or_duplicate_evidence_rejected(self):
        for invalid in (replace(self.current, containers=self.current.containers[:-1]),
                        replace(self.current, desired=()),
                        replace(self.current, containers=(replace(self.current.containers[0],
                                                                  container_id=self.current.containers[1].container_id),)
                                + self.current.containers[1:])):
            with self.assertRaises(baseline.BaselineError):
                baseline.encode(invalid)

    def test_malformed_and_unknown_baseline_schema_block(self):
        self.record()
        original = self.path.read_bytes()
        for raw in (b"{}", b'{"schema":1,"schema":1}', original.replace(b'"schema": 1', b'"schema": 2')):
            self.path.write_bytes(raw)
            with self.assertRaises(baseline.BaselineError):
                baseline.load(self.state)
        doc = json.loads(original)
        doc["evidence"]["secret"] = "unexpected"
        self.path.write_text(json.dumps(doc))
        with self.assertRaises(baseline.BaselineError):
            baseline.load(self.state)

    def test_unsafe_permissions_symlink_and_hardlink_block(self):
        self.record()
        self.path.chmod(0o644)
        with self.assertRaises(baseline.BaselineError):
            baseline.load(self.state)
        self.path.chmod(0o600)
        target = self.state / "other"
        target.hardlink_to(self.path)
        with self.assertRaises(baseline.BaselineError):
            baseline.load(self.state)
        self.path.unlink()
        self.path.symlink_to(target)
        with self.assertRaises(baseline.BaselineError):
            baseline.load(self.state)
        alias = self.state.parent / "alias"
        alias.symlink_to(self.state, target_is_directory=True)
        with self.assertRaises(baseline.BaselineError):
            baseline.load(alias)


if __name__ == "__main__":
    unittest.main()
