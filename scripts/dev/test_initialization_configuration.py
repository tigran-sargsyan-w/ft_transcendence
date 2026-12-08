"""Configuration lifecycle checks without Docker or host mutations."""
import contextlib
import io
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

import bootstrap_unified as unified
import bootstrap_refresh as refresh


class InitializationConfigurationTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        root = Path(self.temp.name)
        self.state = root / "state"
        self.state.mkdir()
        self.lock = self.state / "unified-startup.lock"
        self.lock.touch()
        config = root / "config"
        config.mkdir()
        self.local = config / ".env"
        self.template = config / ".env.example"
        self.template.write_text(
            "DEV_DOMAIN=localhost\nDEV_HTTP_PORT=8080\nDEV_HTTPS_PORT=8443\n"
            "DEV_VAULT_UI_PORT=8200\nDEV_PRISMA_UI_PORT=5555\n"
            "SESSION_TTL_HOURS=168\nCOOKIE_SECURE=true\n", encoding="utf-8"
        )
        for module, name, value in ((unified, "ROOT", root), (unified, "STATE", self.state),
                                    (unified, "LOCK", self.lock),
                                    (unified.configuration, "CONFIG_FILE", self.local),
                                    (unified.configuration, "TEMPLATE_FILE", self.template)):
            p = patch.object(module, name, value)
            p.start()
            self.addCleanup(p.stop)
        env = patch.dict(os.environ, {}, clear=True)
        env.start()
        self.addCleanup(env.stop)

    def test_existing_settings_do_not_trigger_inventory_or_write(self):
        self.local.write_text(self.template.read_text().replace("=8443", "=9443"))
        before = self.local.stat()
        with patch.object(unified.subprocess, "run") as run:
            self.assertEqual(unified.prepare_initialization_configuration().https_port, 9443)
        run.assert_not_called()
        self.assertEqual(self.local.stat().st_ino, before.st_ino)
        self.assertEqual(self.local.stat().st_mtime_ns, before.st_mtime_ns)

    def test_fresh_configuration_prepared_after_empty_inventory(self):
        with patch.object(unified.subprocess, "run", return_value=subprocess.CompletedProcess([], 0, stdout="unrelated\n")) as run, contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(unified.prepare_initialization_configuration().https_port, 8443)
        self.assertEqual(run.call_count, 3)
        self.assertEqual(self.local.read_text(), self.template.read_text())
        self.assertEqual(self.local.stat().st_mode & 0o777, 0o600)

    def test_existing_state_refuses_defaults(self):
        (self.state / "private").mkdir()
        with patch.object(unified.subprocess, "run") as run:
            with self.assertRaisesRegex(unified.UnifiedStartupError, "existing installation"):
                unified.prepare_initialization_configuration()
        run.assert_not_called()
        self.assertFalse(self.local.exists())

    def test_legacy_file_refuses_defaults(self):
        (self.local.parent / "development.env").write_text(self.template.read_text())
        with self.assertRaisesRegex(unified.UnifiedStartupError, "Legacy development configuration"):
            unified.initialization_configuration()
        self.assertFalse(self.local.exists())

    def test_existing_docker_resource_refuses_defaults(self):
        for index, name in enumerate(("transcendence-app-dev-postgres-1", "transcendence-vault-dev_vault_data", "transcendence-app-dev_default")):
            results = [subprocess.CompletedProcess([], 0, stdout="") for _ in range(index)]
            results.append(subprocess.CompletedProcess([], 0, stdout=name + "\n"))
            with self.subTest(name=name), patch.object(unified.subprocess, "run", side_effect=results) as run:
                with self.assertRaisesRegex(unified.UnifiedStartupError, "Existing development Docker resources"):
                    unified.prepare_initialization_configuration()
                self.assertEqual(run.call_count, index + 1)
            self.assertFalse(self.local.exists())

    def test_unavailable_inventory_fails_closed(self):
        with patch.object(unified.subprocess, "run", side_effect=subprocess.CalledProcessError(1, "docker", stderr="private-marker")):
            with self.assertRaisesRegex(unified.UnifiedStartupError, "Cannot establish fresh Docker inventory") as error:
                unified.prepare_initialization_configuration()
        self.assertNotIn("private-marker", str(error.exception))
        self.assertFalse(self.local.exists())

    def test_invalid_existing_config_is_not_replaced(self):
        self.local.write_text("invalid\n")
        with patch.object(unified.subprocess, "run") as run:
            with self.assertRaises(unified.configuration.ConfigurationError):
                unified.prepare_initialization_configuration()
        run.assert_not_called()
        self.assertEqual(self.local.read_text(), "invalid\n")

    def test_remote_context_refuses_creation(self):
        with patch.dict(os.environ, {"DOCKER_CONTEXT": "remote"}), patch.object(unified.subprocess, "run") as run:
            with self.assertRaisesRegex(unified.UnifiedStartupError, "local Docker context"):
                unified.prepare_initialization_configuration()
        run.assert_not_called()
        self.assertFalse(self.local.exists())

    def test_routine_commands_refuse_missing_config_before_dispatch(self):
        with patch.object(unified.os, "geteuid", return_value=1000), patch.object(unified, "routine") as routine, patch.object(unified.subprocess, "run") as run, contextlib.redirect_stderr(io.StringIO()) as error:
            for mode in ("start", "recover", "check", "health-report", "plan"):
                self.assertEqual(unified.main([mode]), 1)
        routine.assert_not_called()
        run.assert_not_called()
        self.assertIn("Missing config/.env", error.getvalue())
        self.assertFalse(self.local.exists())

    def test_refresh_refuses_missing_config_before_runtime_construction(self):
        with patch.object(refresh.os, "geteuid", return_value=1000), patch.object(refresh, "Refresh") as runtime, contextlib.redirect_stderr(io.StringIO()) as error:
            self.assertEqual(refresh.main(), 1)
        runtime.assert_not_called()
        self.assertIn("Missing config/.env", error.getvalue())
        self.assertFalse(self.local.exists())
