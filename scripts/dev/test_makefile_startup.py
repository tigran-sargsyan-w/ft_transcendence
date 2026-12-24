"""Offline Makefile checks. Only the help target runs outside dry-run mode."""

from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[2]


class MakefileStartupContractTests(unittest.TestCase):
    def dry_run(self, *args):
        result = subprocess.run(
            ["make", "--no-print-directory", "-n", *args],
            cwd=ROOT, capture_output=True, text=True, check=False,
            timeout=10,
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        return result.stdout.strip()

    def test_help_works_with_only_the_makefile(self):
        with tempfile.TemporaryDirectory() as directory:
            (Path(directory) / "Makefile").write_bytes((ROOT / "Makefile").read_bytes())
            result = subprocess.run(
                ["make", "--no-print-directory", "help"],
                cwd=directory, capture_output=True, text=True, timeout=10,
            )
        self.assertEqual(result.returncode, 0, result.stderr)
        for command in ("initialize", "health", "demo-up", "vault-ui-enable",
                        "prisma-ui-enable", "test-plan"):
            self.assertIn(f"make {command}", result.stdout)

    def test_default_is_guarded_start(self):
        self.assertEqual(self.dry_run(), "./scripts/bootstrap.sh --start")

    def test_up_and_start_are_guarded(self):
        for target in ("up", "start"):
            with self.subTest(target=target):
                self.assertEqual(self.dry_run(target), "./scripts/bootstrap.sh --start")

    def test_initialize_is_explicit(self):
        self.assertEqual(self.dry_run("initialize"), "./scripts/bootstrap.sh --initialize")

    def test_recover_is_explicit(self):
        self.assertEqual(self.dry_run("recover"), "./scripts/bootstrap.sh --recover")

    def test_refresh_is_explicit(self):
        self.assertEqual(self.dry_run("refresh"), "python3 -B scripts/dev/bootstrap_refresh.py")

    def test_health_is_read_only(self):
        self.assertEqual(self.dry_run("health"), "./scripts/bootstrap.sh --health-report")
        self.assertEqual(self.dry_run("check-all"), "./scripts/bootstrap.sh --check-all")
        self.assertEqual(self.dry_run("plan"), "./scripts/bootstrap.sh --plan")

    def test_host_check_uses_shared_read_only_presentation(self):
        self.assertEqual(self.dry_run("check"),
                         "python3 -m scripts.dev.bootstrap_host_check")

    def test_acceptance_is_opt_in(self):
        self.assertEqual(
            self.dry_run("acceptance"),
            "python3 scripts/dev/verify_startup_idempotency.py --runs 3",
        )

    def test_vault_ui_lifecycle_is_explicit(self):
        for target, mode in (("vault-ui-enable", "enable"),
                             ("vault-ui-disable", "disable"),
                             ("vault-ui-status", "status")):
            self.assertEqual(self.dry_run(target),
                             f"python3 scripts/dev/bootstrap_vault_ui.py {mode} --progress")


if __name__ == "__main__":
    unittest.main()
