"""Runner regressions: no Docker daemon, live checkout, or real credentials."""
import contextlib
from datetime import datetime, timedelta, timezone
import io
import json
import os
import re
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import Mock, patch

from scripts.testing.execution import Docker, ExecutionError, clean_environment, execute
from scripts.testing.reporting import ReportError, counts
from scripts.testing.progress import SuiteProgress
from scripts.testing.runner import Runner, main, report_directory
from scripts.testing.snapshot import SYNTHETIC, SnapshotError, copy_snapshot, test_inventory
from scripts.testing.suites import PROFILES, SUITES, select
from scripts.testing.unittest_report import MethodRunner


class PlanTests(unittest.TestCase):
    def test_all_and_full_select_same_source_suites(self):
        self.assertEqual(select("all"), SUITES)
        self.assertEqual(select("full"), SUITES)
        self.assertEqual(select("live"), ())
        self.assertEqual(len({s.name for s in SUITES}), len(SUITES))

    def test_groups_partition_all_suites(self):
        groups = [p for p in PROFILES if p not in ("all", "quick", "full", "live")]
        self.assertCountEqual([s for p in groups for s in select(p)], SUITES)

    def test_quick_excludes_e2e_and_live(self):
        self.assertTrue(select("quick"))
        self.assertTrue(all(s.quick for s in select("quick")))
        self.assertFalse(any(s.group in ("e2e", "acl", "monitoring") for s in select("quick")))

    def test_plan_is_read_only_without_docker(self):
        with patch("scripts.testing.runner.report_directory", side_effect=AssertionError("no writes")), \
             patch("scripts.testing.runner.Docker", side_effect=AssertionError("no Docker")), \
             contextlib.redirect_stdout(io.StringIO()) as output:
            self.assertEqual(main(["full", "--plan"]), 0)
        self.assertIn("live-health", output.getvalue())
        self.assertIn("test_windows_ca_trust.py", output.getvalue())


class ProgressTests(unittest.TestCase):
    class Terminal(io.StringIO):
        def isatty(self):
            return True

    def progress(self, stream, env=None, width=100, height=24, names=("dev", "vault")):
        return SuiteProgress(names, "infra", stream=stream,
                             env={"TERM": "xterm"} if env is None else env,
                             terminal_width=lambda: width,
                             terminal_height=lambda: height)

    def test_plain_output_has_counts_and_continues_after_failure(self):
        stream = io.StringIO()
        progress = self.progress(stream)
        progress.begin(0)
        progress.finish_result({"status": "FAIL", "counts": {"passed": 2, "total": 3}})
        progress.begin(1)
        progress.finish_result({"status": "PASS", "counts": {"passed": 4, "total": 4}})
        self.assertIn("dev FAIL 2/3 tests", stream.getvalue())
        self.assertIn("vault PASS 4/4 tests", stream.getvalue())
        self.assertNotIn("\x1b", stream.getvalue())
        self.assertEqual(progress.next_index, 2)
        self.assertIn("2/2 | 1 passed | 1 failed", progress._bar(100, progress.clock()))

    def test_live_view_repaints_and_keeps_raw_errors_out(self):
        stream = self.Terminal()
        with patch("sys.stderr.isatty", return_value=True):
            progress = self.progress(stream)
        self.addCleanup(progress.close)
        self.assertTrue(progress.live)
        progress.begin(0)
        self.assertTrue(progress._ticker.is_alive())
        self.assertIn("PENDING", stream.getvalue())
        self.assertIn("RUNNING", stream.getvalue())
        progress.close()  # deterministic manual refresh instead of waiting
        progress.stages[0].started -= 2
        progress.refresh(force=True)
        self.assertRegex(stream.getvalue(), r"2\.[0-9]s")
        progress.finish_result({"status": "FAIL", "error": "PRIVATE-CANARY"})
        progress.begin(1)
        progress.finish_result({"status": "PASS"})
        self.assertIsNone(progress._ticker)
        self.assertEqual(progress.drawn, 0)
        self.assertIn("\x1b[31mFAIL\x1b[0m", stream.getvalue())
        self.assertIn("\x1b[32mPASS\x1b[0m", stream.getvalue())
        self.assertNotIn("PRIVATE-CANARY", stream.getvalue())

    def test_live_view_bounds_preview_and_row_width(self):
        stream = self.Terminal()
        names = tuple(f"suite-{i}" for i in range(26))
        with patch("sys.stderr.isatty", return_value=True):
            progress = self.progress(stream, width=40, height=8, names=names)
        self.addCleanup(progress.close)
        progress.begin(0)
        progress.close()
        self.assertLessEqual(progress.drawn, 5)
        self.assertIn("more pending", stream.getvalue())
        for row in progress._rows:
            self.assertLessEqual(len(re.sub(r"\x1b\[[0-9;]*m", "", row)), 39)
        progress.finish_result({"status": "PASS", "counts": {"passed": 1003, "total": 1003}})
        self.assertEqual(progress.drawn, 0)

    def test_no_ansi_for_ci_no_color_dumb_terminal_and_plain_override(self):
        for env in ({"TERM": "xterm", "CI": "true"},
                    {"TERM": "xterm", "NO_COLOR": ""},
                    {"TERM": "dumb"},
                    {"TERM": "xterm", "FT_TEST_PROGRESS": "plain"}):
            with self.subTest(env=env), patch("sys.stderr.isatty", return_value=True):
                stream = self.Terminal()
                progress = self.progress(stream, env=env)
                self.assertFalse(progress.live)
                progress.begin(0)
                progress.finish_result({"status": "PASS"})
                self.assertNotIn("\x1b", stream.getvalue())
                self.assertIsNone(progress._ticker)


class SummaryTests(unittest.TestCase):
    def test_unittest(self):
        self.assertEqual(counts("unittest", "Ran 11 tests in 0.047s\n\nOK\nFT_UNITTEST_COUNTS total=11 passed=11 failed=0 skipped=0\n"),
                         {"total": 11, "passed": 11, "failed": 0, "skipped": 0})

    def test_unittest_failure_and_skip(self):
        self.assertEqual(counts("unittest", "Ran 12 tests in 1.0s\nFAILED (failures=1, errors=2, skipped=3)\nFT_UNITTEST_COUNTS total=12 passed=6 failed=3 skipped=3\n"),
                         {"total": 12, "passed": 6, "failed": 3, "skipped": 3})

    def test_node(self):
        self.assertEqual(counts("node", "# tests 37\n# suites 0\n# pass 36\n# fail 0\n# cancelled 0\n# skipped 1\n# todo 0\n")["skipped"], 1)

    def test_vitest(self):
        self.assertEqual(counts("vitest", " Test Files  27 passed (27)\n      Tests  260 passed (260)\n")["passed"], 260)
        self.assertEqual(counts("vitest", " Tests  1 failed | 3 passed | 1 skipped (5)\n")["failed"], 1)

    def test_pytest(self):
        self.assertEqual(counts("pytest", "24 passed in 0.78s\n")["total"], 24)
        self.assertEqual(counts("pytest", "2 passed, 1 skipped, 1 xfailed in 0.12s\n")["skipped"], 2)

    def test_missing_and_empty_results_fail(self):
        for kind, data in (("unittest", "Ran 0 tests in 0.0s\nOK\nFT_UNITTEST_COUNTS total=0 passed=0 failed=0 skipped=0\n"), ("node", "# tests 0\n"), ("vitest", "No test files found"), ("pytest", "no tests ran in 0.01s")):
            with self.subTest(kind=kind), self.assertRaises(ReportError):
                counts(kind, data)

    def test_unittest_rejects_unstructured_failure_summary(self):
        with self.assertRaises(ReportError):
            counts("unittest", "Ran 1 test in 0.1s\nFAILED (unexpected successes=1)\n")


    def test_unittest_rejects_duplicate_and_inconsistent_counts(self):
        valid = "FT_UNITTEST_COUNTS total=2 passed=1 failed=1 skipped=0\n"
        for output in (valid + valid, valid.replace("passed=1", "passed=2"),
                       "FT_UNITTEST_COUNTS unavailable\n", valid + "extra output\n"):
            with self.subTest(output=output), self.assertRaises(ReportError):
                counts("unittest", output)


class MethodResultTests(unittest.TestCase):
    def run_fixture(self, case):
        output = io.StringIO()
        result = MethodRunner(stream=output, verbosity=2).run(
            unittest.defaultTestLoader.loadTestsFromTestCase(case))
        return result, output.getvalue()

    def test_multiple_subtest_failures_count_once(self):
        class Fixture(unittest.TestCase):
            def test_many(self):
                for i in range(9):
                    with self.subTest(i=i):
                        self.fail("synthetic failure")
                with self.subTest(kind="error"):
                    raise RuntimeError("synthetic error")

            def test_pass(self):
                pass

        result, output = self.run_fixture(Fixture)
        self.assertEqual(len(result.failures), 9)
        self.assertEqual(len(result.errors), 1)
        self.assertFalse(result.wasSuccessful())
        self.assertEqual(counts("unittest", output),
                         {"total": 2, "passed": 1, "failed": 1, "skipped": 0})

    def test_skipped_subtests_count_once_and_failure_dominates(self):
        class Fixture(unittest.TestCase):
            def test_skips(self):
                for i in range(3):
                    with self.subTest(i=i):
                        self.skipTest("synthetic skip")

            def test_mixed(self):
                with self.subTest(kind="skip"):
                    self.skipTest("synthetic skip")
                with self.subTest(kind="fail"):
                    self.fail("synthetic failure")

            @unittest.skip("synthetic skip")
            def test_whole_skip(self):
                pass

        _, output = self.run_fixture(Fixture)
        self.assertEqual(counts("unittest", output),
                         {"total": 3, "passed": 0, "failed": 1, "skipped": 2})

    def test_expected_failure_and_unexpected_success_remain_failures(self):
        class Fixture(unittest.TestCase):
            @unittest.expectedFailure
            def test_expected(self):
                self.fail("synthetic failure")

            @unittest.expectedFailure
            def test_unexpected(self):
                pass

        _, output = self.run_fixture(Fixture)
        self.assertEqual(counts("unittest", output),
                         {"total": 2, "passed": 0, "failed": 2, "skipped": 0})

    def test_fixture_error_or_skip_refuses_method_counts(self):
        for error in (RuntimeError, unittest.SkipTest):
            class Fixture(unittest.TestCase):
                @classmethod
                def setUpClass(cls):
                    raise error("synthetic fixture error")

                def test_never_runs(self):
                    pass

            with self.subTest(error=error):
                result, output = self.run_fixture(Fixture)
                self.assertIsNone(result.method_counts())
                self.assertIn("FT_UNITTEST_COUNTS unavailable", output)
                with self.assertRaises(ReportError):
                    counts("unittest", output)

    def test_fixture_teardown_error_after_pass_refuses_counts(self):
        class Fixture(unittest.TestCase):
            def test_pass(self):
                pass

            @classmethod
            def tearDownClass(cls):
                raise RuntimeError("synthetic teardown error")

        result, output = self.run_fixture(Fixture)
        self.assertEqual(result.testsRun, 1)
        self.assertFalse(result.wasSuccessful())
        self.assertIsNone(result.method_counts())
        with self.assertRaises(ReportError):
            counts("unittest", output)

    def test_cli_discovery_and_explicit_names_preserve_exit_status(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "test_fixture.py").write_text(
                "import unittest\n"
                "class Fixture(unittest.TestCase):\n"
                "    def test_pass(self): pass\n"
                "    def test_fail(self):\n"
                "        for i in range(3):\n"
                "            with self.subTest(i=i): self.fail('synthetic')\n"
                "    def test_skip(self): self.skipTest('synthetic')\n"
            )
            env = dict(os.environ, PYTHONPATH=os.pathsep.join((
                str(Path(__file__).resolve().parents[2]), str(root))),
                PYTHONDONTWRITEBYTECODE="1")
            for args, code, expected in (
                (["discover", "-s", directory, "-p", "test_*.py", "-v"], 1, (3, 1, 1, 1)),
                (["-v", "test_fixture.Fixture.test_pass"], 0, (1, 1, 0, 0)),
                (["-v", "test_fixture.Fixture.test_skip"], 1, (1, 0, 0, 1)),
            ):
                with self.subTest(args=args):
                    proc = subprocess.run([sys.executable, "-u", "-m",
                                           "scripts.testing.unittest_report", *args],
                                          cwd=root, env=env, stdout=subprocess.PIPE,
                                          stderr=subprocess.STDOUT, text=True, timeout=10)
                    self.assertEqual(proc.returncode, code, proc.stdout)
                    self.assertEqual(counts("unittest", proc.stdout),
                                     dict(zip(("total", "passed", "failed", "skipped"), expected)))


class SnapshotTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.base = Path(self.temp.name)
        self.root = self.base / "repo"
        self.root.mkdir()
        self.git("init", "-q")
        self.git("config", "user.name", "Runner test")
        self.git("config", "user.email", "runner@example.invalid")
        (self.root / "config").mkdir()
        (self.root / "config/.env.example").write_text(SYNTHETIC.replace("GITHUB_CLIENT_ID=", "GITHUB_CLIENT_ID=Synthetic123"))
        (self.root / ".gitignore").write_text(".env\n/config/.env.*\n!/config/.env.example\nnode_modules/\n.test-results/\n")
        (self.root / "source.txt").write_text("old")
        (self.root / "deleted.txt").write_text("old")
        self.git("add", ".")
        self.git("commit", "-qm", "fixture")

    def git(self, *args):
        env = {**os.environ, "GIT_CONFIG_NOSYSTEM": "1", "GIT_CONFIG_GLOBAL": "/dev/null"}
        return subprocess.check_output(["git", *args], cwd=self.root, env=env, stderr=subprocess.PIPE)

    def copy(self):
        return copy_snapshot(self.root, self.base / "snapshot", self.base / "public-template.env")

    def test_snapshot_uses_dirty_and_untracked_source_not_head(self):
        (self.root / "source.txt").write_text("changed")
        (self.root / "deleted.txt").unlink()
        (self.root / "new.txt").write_text("untracked")
        (self.root / ".env").write_text("PRIVATE_CANARY")
        local = self.root / "config/.env"
        local.write_text("PRIVATE_CANARY")
        (self.root / "config/.env.backup").write_text("PRIVATE_CANARY")
        (self.root / "node_modules").mkdir()
        (self.root / "node_modules/private").write_text("PRIVATE_CANARY")
        before = self.git("status", "--porcelain")
        result = self.copy()
        dest = self.base / "snapshot"
        self.assertEqual((dest / "source.txt").read_text(), "changed")
        self.assertEqual((dest / "new.txt").read_text(), "untracked")
        self.assertFalse((dest / "deleted.txt").exists())
        self.assertFalse((dest / ".env").exists())
        self.assertFalse((dest / "node_modules").exists())
        self.assertFalse((dest / ".git").exists())
        self.assertFalse((dest / "config/.env.backup").exists())
        self.assertEqual((dest / "config/.env").read_text(), SYNTHETIC)
        self.assertEqual((dest / "config/.env.example").read_text(), SYNTHETIC)
        self.assertIn("Synthetic123", (self.base / "public-template.env").read_text())
        self.assertEqual(local.read_text(), "PRIVATE_CANARY")
        self.assertEqual(result["head"], self.git("rev-parse", "HEAD").decode().strip())
        self.assertEqual(before, self.git("status", "--porcelain"))

    def test_clean_checkout_needs_no_local_configuration(self):
        local = self.root / "config/.env"
        self.assertFalse(local.exists())
        self.copy()
        dest = self.base / "snapshot"
        self.assertEqual((dest / "config/.env").read_text(), SYNTHETIC)
        self.assertEqual((dest / "config/.env").stat().st_mode & 0o777, 0o644)
        self.assertFalse(local.exists())

    def test_force_added_local_configuration_is_refused(self):
        local = self.root / "config/.env"
        local.write_text("PRIVATE_CANARY")
        self.git("add", "-f", "config/.env")
        with self.assertRaisesRegex(SnapshotError, "private"):
            self.copy()
        self.assertEqual(local.read_text(), "PRIVATE_CANARY")

    def test_missing_template_is_refused(self):
        (self.root / "config/.env.example").unlink()
        with self.assertRaisesRegex(SnapshotError, "template.*missing"):
            self.copy()
        self.assertFalse((self.base / "snapshot/config/.env").exists())

    def test_invalid_template_is_refused_without_leaking_value(self):
        (self.root / "config/.env.example").write_text(SYNTHETIC + "SECRET=PRIVATE_CANARY\n")
        with self.assertRaisesRegex(SnapshotError, "Invalid public configuration template") as exc:
            self.copy()
        self.assertNotIn("PRIVATE_CANARY", str(exc.exception))
        self.assertFalse((self.base / "public-template.env").exists())
        self.assertFalse((self.base / "snapshot/config/.env").exists())

    def test_unignored_private_env_is_refused(self):
        (self.root / ".env.local").write_text("PRIVATE_CANARY")
        with self.assertRaisesRegex(SnapshotError, "private"):
            self.copy()

    def test_symlink_not_followed(self):
        (self.root / "outside").symlink_to(self.base)
        with self.assertRaisesRegex(SnapshotError, "Symlink"):
            self.copy()

    def test_unknown_test_file_is_not_ignored(self):
        (self.root / "test_unregistered.py").write_text("pass")
        self.copy()
        with self.assertRaisesRegex(SnapshotError, "Unregistered test files"):
            test_inventory(self.base / "snapshot")

    def test_known_test_files_inventoried(self):
        (self.root / "tests/dev").mkdir(parents=True)
        (self.root / "tests/dev/test_new.py").write_text("pass")
        self.copy()
        self.assertEqual(test_inventory(self.base / "snapshot"), ["tests/dev/test_new.py"])


class ExecutionTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)

    def test_env_never_inherits_secrets_or_remote_docker(self):
        with patch.dict(os.environ, {"VAULT_TOKEN": "canary", "DATABASE_URL": "canary", "DOCKER_HOST": "tcp://remote:2375", "NPM_TOKEN": "canary", "DOCKER_CONTEXT": "remote"}):
            env = clean_environment(self.root, "a" * 32)
        self.assertNotIn("VAULT_TOKEN", env)
        self.assertNotIn("DATABASE_URL", env)
        self.assertNotIn("NPM_TOKEN", env)
        self.assertNotIn("DOCKER_CONTEXT", env)
        self.assertEqual(env["DOCKER_HOST"], "unix:///var/run/docker.sock")

    def test_process_exit_and_output(self):
        rc, output = execute([sys.executable, "-c", "print('summary'); raise SystemExit(7)"], cwd=self.root, env=os.environ.copy(), log=self.root / "test.log", timeout=3)
        self.assertEqual(rc, 7)
        self.assertIn("summary", output)

    def test_process_timeout(self):
        with self.assertRaisesRegex(ExecutionError, "exceeded"):
            execute([sys.executable, "-c", "import time; time.sleep(20)"], cwd=self.root, env=os.environ.copy(), log=self.root / "test.log", timeout=0.1)

    def test_cleanup_refuses_unowned_container(self):
        docker = Docker(self.root, {}, "a" * 32)
        docker.call = Mock(return_value=subprocess.CompletedProcess([], 0, "b" * 64 + " " + "c" * 32, ""))
        with self.assertRaisesRegex(ExecutionError, "unowned"):
            docker.remove_owned("container", "not-owned")
        self.assertEqual(docker.call.call_count, 1)

    def test_cleanup_uses_verified_id_not_name(self):
        docker = Docker(self.root, {}, "a" * 32)
        docker.call = Mock(return_value=subprocess.CompletedProcess([], 0, "b" * 64 + " " + "a" * 32, ""))
        docker.remove_owned("container", "owned")
        docker.call.assert_called_with("container", "rm", "-f", "-v", "b" * 64)

    def test_report_directory_refuses_symlink(self):
        (self.root / ".test-results").symlink_to(self.root)
        with self.assertRaises(ExecutionError):
            report_directory(self.root)

    def test_report_directory_is_timestamped_private_and_unique(self):
        start = datetime(2026, 12, 3, 12, 30, 10, tzinfo=timezone.utc)
        first = report_directory(self.root, "infra", started_at=start)
        concurrent = report_directory(self.root, "infra", started_at=start)
        later = report_directory(self.root, "frontend", started_at=start + timedelta(seconds=1))
        self.assertRegex(first.name, r"^run-2026-12-03_12-30-10_UTC-infra-[a-z0-9_]+$")
        self.assertNotEqual(first, concurrent)
        self.assertLess(first.name, later.name)
        self.assertLess(concurrent.name, later.name)
        self.assertEqual(first.stat().st_mode & 0o777, 0o700)
        self.assertEqual(first.parent.stat().st_mode & 0o777, 0o700)

    def test_report_directory_rejects_unknown_profile(self):
        with self.assertRaisesRegex(ExecutionError, "Unknown report profile"):
            report_directory(self.root, "../unsafe")
        self.assertFalse((self.root / ".test-results").exists())

    def test_report_has_start_and_finish_timestamps(self):
        start = datetime.now(timezone.utc) - timedelta(seconds=1)
        report = report_directory(self.root, "infra", started_at=start)
        temp = self.root / "temp"
        temp.mkdir()
        runner = Runner(self.root, "infra", report, temp, "a" * 32, started_at=start)
        runner.save()
        data = json.loads((report / "report.json").read_text())
        self.assertEqual(data["started_at"], start.isoformat())
        self.assertIsNone(data["finished_at"])
        with patch("scripts.testing.runner.copy_snapshot", side_effect=SnapshotError("synthetic failure")), \
             contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(runner.run(), 1)
        data = json.loads((report / "report.json").read_text())
        self.assertEqual(data["started_at"], start.isoformat())
        finish = datetime.fromisoformat(data["finished_at"])
        self.assertEqual(finish.utcoffset(), timedelta(0))
        self.assertGreaterEqual(finish, start)

    def test_frontend_lint_excludes_dependencies_and_generated_output(self):
        temp = self.root / "temp"
        temp.mkdir()
        runner = Runner(self.root, "frontend", self.root, temp, "a" * 32)
        runner.node = Mock()
        runner.dispatch("frontend-lint")
        runner.node.assert_called_once_with(
            "frontend", "npm", "run", "lint", "--",
            "--ignore-pattern", "node_modules/",
            "--ignore-pattern", "dist/",
            "--ignore-pattern", "build/",
            "--ignore-pattern", "coverage/",
        )

    def test_infra_allows_disposable_executables_without_host_access(self):
        temp = self.root / "temp"
        temp.mkdir()
        runner = Runner(self.root, "infra", self.root, temp, "a" * 32)
        runner.build = Mock(return_value="test-image")
        runner.cmd = Mock()

        runner.infra("true")

        args = runner.cmd.call_args.args[0]
        mounts = [args[i + 1] for i, value in enumerate(args)
                  if value == "--tmpfs"]
        options = next(m.split(":", 1)[1].split(",") for m in mounts
                       if m.startswith("/tmp:"))

        self.assertIn("exec", options)
        self.assertIn("nosuid", options)
        self.assertIn("nodev", options)
        self.assertNotIn("noexec", options)
        self.assertIn("--read-only", args)
        self.assertEqual(args[args.index("--network") + 1], "none")
        self.assertEqual(args[args.index("--cap-drop") + 1], "ALL")
        self.assertIn("no-new-privileges:true", args)
        self.assertIn("DOCKER_HOST=unix:///nonexistent-test-daemon.sock", args)
        self.assertFalse(any("docker.sock" in value for value in args))

    def test_runner_step_marks_failure_and_reports_count(self):
        report = self.root / "reports"
        report.mkdir()
        temp = self.root / "temp"
        temp.mkdir()
        runner = Runner(self.root, "all", report, temp, "a" * 32)
        with patch("scripts.testing.runner.execute", return_value=(0, "Ran 2 tests in 0.1s\nOK (skipped=1)\nFT_UNITTEST_COUNTS total=2 passed=1 failed=0 skipped=1\n")), contextlib.redirect_stdout(io.StringIO()):
            self.assertFalse(runner.step("sample", lambda: runner.cmd(["python"], kind="unittest"), 1, 1))
        data = json.loads((report / "report.json").read_text())
        self.assertEqual(data["results"][0]["status"], "FAIL")
        self.assertEqual(data["results"][0]["counts"]["skipped"], 1)

    def test_non_counted_profile_omits_zero_over_zero(self):
        report = self.root / "reports"
        report.mkdir()
        temp = self.root / "temp"
        temp.mkdir()
        runner = Runner(self.root, "acl", report, temp, "a" * 32)
        runner.docker.preflight = Mock()
        runner.docker.cleanup = Mock(return_value=[])
        with patch("scripts.testing.runner.copy_snapshot", return_value={}), \
             patch("scripts.testing.runner.test_inventory", return_value=[]), \
             patch.object(runner, "dispatch"), \
             contextlib.redirect_stdout(io.StringIO()) as output:
            self.assertEqual(runner.run(), 0)
        self.assertIn("RESULT: PASSED — 2/2 suites", output.getvalue())
        self.assertIn("Individual test counts: not available for this run", output.getvalue())
        self.assertNotIn("0/0 counted tests", output.getvalue())
        data = json.loads((report / "report.json").read_text())
        self.assertEqual(data["suites_with_counts"], 0)
        self.assertTrue(all(r["counts"] is None for r in data["results"]))

    def test_progress_runner_continues_after_failure(self):
        report = self.root / "reports"
        report.mkdir()
        temp = self.root / "temp"
        temp.mkdir()
        runner = Runner(self.root, "infra", report, temp, "a" * 32)
        runner.docker.preflight = Mock()
        runner.docker.cleanup = Mock(return_value=[])

        def dispatch(name):
            if name == "dev":
                raise ExecutionError("synthetic failure")

        with patch("scripts.testing.runner.copy_snapshot", return_value={}), \
             patch("scripts.testing.runner.test_inventory", return_value=[]), \
             patch.object(runner, "dispatch", side_effect=dispatch), \
             contextlib.redirect_stdout(io.StringIO()) as output:
            self.assertEqual(runner.run(), 1)
        self.assertIn("dev FAIL", output.getvalue())
        self.assertIn("vault PASS", output.getvalue())
        self.assertIn("RESULT: FAILED", output.getvalue())
        runner.docker.cleanup.assert_called_once()
        self.assertIsNone(runner.progress._ticker)

    def test_progress_runner_marks_remaining_suites_on_interrupt(self):
        report = self.root / "reports"
        report.mkdir()
        temp = self.root / "temp"
        temp.mkdir()
        runner = Runner(self.root, "live", report, temp, "a" * 32)
        with patch.object(runner, "cmd", side_effect=KeyboardInterrupt), \
             contextlib.redirect_stdout(io.StringIO()) as output:
            self.assertEqual(runner.run(), 130)
        self.assertIn("live-health FAIL", output.getvalue())
        self.assertIn("live-check-all NOT RUN", output.getvalue())
        self.assertIn("RESULT: INTERRUPTED", output.getvalue())
        self.assertIsNone(runner.progress._ticker)

    def test_failed_preflight_marks_all_selected_suites_not_run(self):
        report = self.root / "reports"
        report.mkdir()
        temp = self.root / "temp"
        temp.mkdir()
        runner = Runner(self.root, "quick", report, temp, "a" * 32)
        with patch("scripts.testing.runner.copy_snapshot", side_effect=SnapshotError("synthetic failure")), contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(runner.run(), 1)
        data = json.loads((report / "report.json").read_text())
        self.assertEqual(data["status"], "failed")
        self.assertEqual(len(data["results"]), len(select("quick")))
        self.assertTrue(all(r["status"] == "NOT RUN" for r in data["results"]))
