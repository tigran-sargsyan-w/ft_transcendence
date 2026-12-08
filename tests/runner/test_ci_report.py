"""Exercise the CI report contract without a hosted runner or Docker daemon."""

import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

from scripts.testing import ci_report as ci
from scripts.testing.ci_plan import build_plan
from scripts.testing.suites import PLATFORM_EXCLUSION

HEAD = "a" * 40
DIGEST = "b" * 64
PRIVATE = "PRIVATE-TEST-SENTINEL"


def counts(passed=1, failed=0, skipped=0):
    return {"total": passed + failed + skipped, "passed": passed,
            "failed": failed, "skipped": skipped}


def report(profile, plan):
    rows = [{"name": name, "status": "PASS", "seconds": 1.5,
             "counts": counts() if name in plan["counted_suites"] else None,
             "log": PRIVATE, "error": None} for name in plan["profiles"][profile]]
    return {"schema": 1, "profile": profile,
            "run_id": f"{list(plan['profiles']).index(profile) + 1:032x}",
            "status": "passed", "provenance": {"head": HEAD, "source_sha256": DIGEST,
                                                   "source": PRIVATE, "files": 100},
            "started_at": "2026-12-03T14:00:00+00:00",
            "finished_at": "2026-12-03T14:01:00+00:00",
            "live_deployed_revision_verified": False,
            "platform_exclusions": [PLATFORM_EXCLUSION] if profile == "infra" else [],
            "results": rows, "cleanup_errors": [], "test_files": [PRIVATE],
            "counted_tests": ci.sum_counts(rows),
            "suites_with_counts": sum(row["counts"] is not None for row in rows)}


def refresh_totals(value):
    value["counted_tests"] = ci.sum_counts(value["results"])
    value["suites_with_counts"] = sum(row["counts"] is not None for row in value["results"])


class CIReportTests(unittest.TestCase):
    def setUp(self):
        self.plan = build_plan()
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.artifacts = self.root / "artifacts"

    def normalize(self, value, profile="e2e"):
        return ci.normalize_report(value, profile, HEAD, self.plan)

    def populate(self):
        for profile in self.plan["profiles"]:
            self.write_artifact(profile, self.normalize(report(profile, self.plan), profile))

    def write_artifact(self, profile, data):
        path = self.artifacts / f"ci-report-{profile}" / "report.json"
        ci.write_json(path, data)
        return path

    def aggregate(self, result="success"):
        return ci.aggregate(self.artifacts, HEAD, result, self.plan)

    def raw_local(self, value):
        path = self.root / "local" / "run-fixture-e2e" / "report.json"
        ci.write_json(path, value)
        return path

    def test_complete_matrix_aggregates_all_suites(self):
        self.populate()
        result = self.aggregate()
        self.assertEqual(result["status"], "passed")
        self.assertEqual(result["expected_profiles"], len(self.plan["profiles"]))
        self.assertEqual(result["received_profiles"], result["expected_profiles"])
        self.assertEqual(result["passed_suites"], self.plan["suite_count"])
        self.assertEqual(result["counted_tests"], counts(len(self.plan["counted_suites"])))
        self.assertEqual(result["source_sha256"], DIGEST)
        self.assertEqual(result["errors"], [])

    def test_non_counted_suites_do_not_get_invented_counts(self):
        self.populate()
        result = self.aggregate()
        self.assertEqual(result["profiles"]["monitoring"]["suites_with_counts"], 0)
        self.assertEqual(result["profiles"]["monitoring"]["counted_tests"], counts(0))
        self.assertIn("| monitoring | PASSED | 3/3 | — |", ci.markdown_summary(result))

    def test_collect_allowlists_report_fields(self):
        raw = report("e2e", self.plan)
        raw["status"] = "failed"
        raw["cleanup_errors"] = [PRIVATE]
        raw["results"][0].update(status="FAIL", error=PRIVATE, counts=counts(0, 1))
        refresh_totals(raw)
        path = self.raw_local(raw)
        normalized = ci.collect(path.parent.parent, "e2e", HEAD, self.plan)
        self.assertNotIn(PRIVATE, json.dumps(normalized))
        self.assertEqual(normalized["cleanup_errors"], ["Cleanup error"])
        self.assertEqual(normalized["counted_tests"], counts(0, 1))
        self.assertEqual(normalized["status"], "failed")

    def test_collect_refuses_missing_multiple_or_symlinked_runs(self):
        local = self.root / "local"
        local.mkdir()
        with self.assertRaises(ci.CIReportError):
            ci.collect(local, "e2e", HEAD, self.plan)
        path = self.raw_local(report("e2e", self.plan))
        other = local / "run-other"
        other.mkdir()
        with self.assertRaises(ci.CIReportError):
            ci.collect(local, "e2e", HEAD, self.plan)
        other.rmdir()
        original = self.root / "original.json"
        path.rename(original)
        path.symlink_to(original)
        with self.assertRaises(ci.CIReportError):
            ci.collect(local, "e2e", HEAD, self.plan)

    def test_missing_artifact_fails_gate_and_preserves_partial_counts(self):
        self.populate()
        (self.artifacts / "ci-report-e2e" / "report.json").unlink()
        result = self.aggregate()
        self.assertEqual(result["status"], "failed")
        self.assertEqual(result["received_profiles"], len(self.plan["profiles"]) - 1)
        self.assertIn("MISSING/INVALID", ci.markdown_summary(result))

    def test_missing_artifact_root_fails_gate(self):
        result = self.aggregate()
        self.assertEqual(result["status"], "failed")
        self.assertEqual(result["received_profiles"], 0)

    def test_unexpected_and_duplicate_artifact_entries_fail(self):
        self.populate()
        (self.artifacts / "ci-report-live").mkdir()
        self.assertEqual(self.aggregate()["status"], "failed")
        (self.artifacts / "ci-report-live").rmdir()
        (self.artifacts / "ci-report-e2e" / "second.json").write_text("{}")
        self.assertEqual(self.aggregate()["status"], "failed")

    def test_failed_cancelled_or_skipped_matrix_fails_even_with_green_reports(self):
        self.populate()
        for state in ("failure", "cancelled", "skipped"):
            with self.subTest(state=state):
                result = self.aggregate(state)
                self.assertEqual(result["status"], "failed")
                self.assertEqual(result["passed_suites"], self.plan["suite_count"])

    def test_failed_interrupted_and_cleanup_failed_reports_fail_gate(self):
        self.populate()
        for status in ("failed", "interrupted", "cleanup"):
            with self.subTest(status=status):
                value = report("e2e", self.plan)
                value["status"] = "failed" if status == "cleanup" else status
                if status == "cleanup":
                    value["cleanup_errors"] = [PRIVATE]
                else:
                    value["results"][0].update(status="FAIL", counts=None)
                refresh_totals(value)
                self.write_artifact("e2e", self.normalize(value))
                self.assertEqual(self.aggregate()["status"], "failed")

    def test_not_run_suite_never_passes_gate(self):
        self.populate()
        value = report("e2e", self.plan)
        value["status"] = "failed"
        value["results"] = [{"name": "backend-e2e", "status": "NOT RUN", "error": PRIVATE}]
        value["counted_tests"] = counts(0)
        value["suites_with_counts"] = 0
        self.write_artifact("e2e", self.normalize(value))
        self.assertEqual(self.aggregate()["status"], "failed")

    def test_incomplete_duplicate_unknown_and_reordered_suites_fail(self):
        original = report("infra", self.plan)
        variants = [original["results"][:-1], original["results"] + original["results"][:1],
                    list(reversed(original["results"])), [{**original["results"][0], "name": "unexpected"}, *original["results"][1:]]]
        for rows in variants:
            with self.subTest(rows=len(rows)), self.assertRaises(ci.CIReportError):
                self.normalize({**original, "results": rows}, "infra")

    def test_wrong_schema_profile_head_or_run_id_rejected(self):
        original = report("e2e", self.plan)
        for key, value in (("schema", True), ("schema", 2), ("profile", "live"),
                           ("run_id", "bad"), ("provenance", None),
                           ("provenance", {"head": "c" * 40, "source_sha256": DIGEST}),
                           ("provenance", {"head": HEAD, "source_sha256": "bad"})):
            with self.subTest(key=key, value=value), self.assertRaises(ci.CIReportError):
                self.normalize({**original, key: value})

    def test_different_snapshot_hash_or_duplicate_run_id_fails_gate(self):
        self.populate()
        raw = report("e2e", self.plan)
        raw["provenance"]["source_sha256"] = "c" * 64
        self.write_artifact("e2e", self.normalize(raw))
        self.assertEqual(self.aggregate()["status"], "failed")
        raw["provenance"]["source_sha256"] = DIGEST
        raw["run_id"] = report("infra", self.plan)["run_id"]
        self.write_artifact("e2e", self.normalize(raw))
        self.assertEqual(self.aggregate()["status"], "failed")

    def test_malformed_counts_rejected(self):
        for value in (counts(0), counts(0, 1), counts(0, 0, 1), {**counts(), "total": 2},
                      {**counts(), "passed": True}, {**counts(), "passed": -1},
                      {**counts(), "extra": 1}, None):
            with self.subTest(value=value):
                raw = report("e2e", self.plan)
                raw["results"][0]["counts"] = value
                with self.assertRaises(ci.CIReportError):
                    self.normalize(raw)

    def test_counts_for_non_counted_suite_rejected(self):
        value = report("monitoring", self.plan)
        value["results"][0]["counts"] = counts()
        refresh_totals(value)
        with self.assertRaises(ci.CIReportError):
            self.normalize(value, "monitoring")

    def test_aggregate_count_mismatch_rejected(self):
        value = report("e2e", self.plan)
        with self.assertRaises(ci.CIReportError):
            self.normalize({**value, "counted_tests": counts(2)})
        with self.assertRaises(ci.CIReportError):
            self.normalize({**value, "suites_with_counts": 0})

    def test_running_invalid_timestamps_and_status_rejected(self):
        value = report("e2e", self.plan)
        for key, invalid in (("status", "running"), ("status", "failed"), ("finished_at", None),
                             ("finished_at", "2025-01-01T00:00:00+00:00"),
                             ("started_at", "2026-12-03T14:00:00"),
                             ("live_deployed_revision_verified", True), ("platform_exclusions", [PRIVATE])):
            with self.subTest(key=key), self.assertRaises(ci.CIReportError):
                self.normalize({**value, key: invalid})

    def test_invalid_durations_rejected(self):
        for value in (None, True, -1, float("nan"), float("inf"), "1"):
            with self.subTest(value=value):
                raw = report("e2e", self.plan)
                raw["results"][0]["seconds"] = value
                with self.assertRaises(ci.CIReportError):
                    self.normalize(raw)

    def test_artifact_with_extra_private_fields_rejected_without_leak(self):
        self.populate()
        raw = self.normalize(report("e2e", self.plan))
        raw["extra"] = PRIVATE
        self.write_artifact("e2e", raw)
        result = self.aggregate()
        self.assertEqual(result["status"], "failed")
        self.assertNotIn(PRIVATE, json.dumps(result))

    def test_invalid_json_and_duplicate_keys_rejected(self):
        path = self.root / "bad.json"
        for content in ('{', '{"schema":1,"schema":1}', '{"seconds": NaN}'):
            with self.subTest(content=content):
                path.write_text(content)
                with self.assertRaises(ci.CIReportError):
                    ci.read_report(path)

    def test_collect_and_aggregate_cli_exit_status_and_summary(self):
        path = self.raw_local(report("e2e", self.plan))
        self.populate()
        target = self.artifacts / "ci-report-e2e" / "report.json"
        command = [sys.executable, "-m", "scripts.testing.ci_report"]
        collected = subprocess.run([*command, "collect", "--reports", str(path.parent.parent),
                                    "--profile", "e2e", "--head", HEAD, "--output", str(target)],
                                   capture_output=True, text=True)
        self.assertEqual(collected.returncode, 0, collected.stderr)
        output = self.root / "combined.json"
        markdown = self.root / "summary.md"
        args = [*command, "aggregate", "--reports", str(self.artifacts), "--head", HEAD,
                "--output", str(output), "--summary", str(markdown), "--matrix-result"]
        passed = subprocess.run([*args, "success"], capture_output=True, text=True)
        self.assertEqual(passed.returncode, 0, passed.stderr)
        self.assertEqual(json.loads(output.read_text())["status"], "passed")
        self.assertIn("**PASSED**", markdown.read_text())
        failed = subprocess.run([*args, "failure"], capture_output=True, text=True)
        self.assertEqual(failed.returncode, 1, failed.stderr)
        self.assertEqual(json.loads(output.read_text())["status"], "failed")
        self.assertIn("**FAILED**", markdown.read_text())
        self.assertNotIn(PRIVATE, failed.stdout + failed.stderr + markdown.read_text())


if __name__ == "__main__":
    unittest.main()
