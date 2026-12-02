"""Offline GitHub credential import: no real secrets or Docker access."""
import getpass
import os
import tempfile
import unittest
import warnings
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import bootstrap_github_oauth_secret as driver
import github_oauth_secrets_helper as helper

CLIENT = "Ov23SyntheticTest197"
SECRET = "synthetic-oauth-secret-only"


def record(client_id=CLIENT, secret=SECRET):
    return {"data": {"data": {"client_id": client_id, "client_secret": secret},
                     "metadata": {"version": 1}}}


class FakeVault:
    def __init__(self, value=None):
        self.value = value
        self.writes = []

    def request(self, payload=None):
        if payload is None:
            return self.value
        self.writes.append(payload)
        self.value = record(payload["data"]["client_id"], payload["data"]["client_secret"])


class GitHubSecretTests(unittest.TestCase):
    def test_create_once_and_readback(self):
        client = FakeVault()
        self.assertEqual(helper.reconcile(client, "apply", CLIENT, SECRET), "created")
        self.assertEqual(client.writes[0]["options"], {"cas": 0})
        self.assertEqual(helper.reconcile(client, "apply", CLIENT, "other-synthetic-secret"), "preserved")
        self.assertEqual(len(client.writes), 1)
        self.assertEqual(client.value, record())

    def test_check_is_readonly(self):
        client = FakeVault()
        self.assertEqual(helper.reconcile(client, "check", CLIENT), "missing")
        self.assertEqual(client.writes, [])

    def test_wrong_client_binding_refuses_overwrite(self):
        client = FakeVault(record(client_id="DifferentClient197"))
        with self.assertRaises(helper.SecretError):
            helper.reconcile(client, "apply", CLIENT, SECRET)
        self.assertEqual(client.writes, [])

    def test_existing_vault_secret_does_not_prompt(self):
        with patch.object(driver.configuration, "load", return_value=SimpleNamespace(github_client_id=CLIENT)), \
             patch.object(driver, "run_helper", return_value="preserved") as run, \
             patch.object(driver, "prompt_client_secret") as read:
            driver.reconcile("apply", "synthetic-root-token")
        read.assert_not_called()
        run.assert_called_once_with("check", "synthetic-root-token", CLIENT)

    def test_missing_secret_readonly_never_imports(self):
        with patch.object(driver.configuration, "load", return_value=SimpleNamespace(github_client_id=CLIENT)), \
             patch.object(driver, "run_helper", return_value="missing"), \
             patch.object(driver, "prompt_client_secret") as read:
            with self.assertRaises(driver.OAuthSecretError):
                driver.reconcile("check", "synthetic-root-token")
        read.assert_not_called()

    def test_missing_secret_imports_only_during_apply(self):
        with patch.object(driver.configuration, "load", return_value=SimpleNamespace(github_client_id=CLIENT)), \
             patch.object(driver, "run_helper", side_effect=("missing", "created", "preserved")) as run, \
             patch.object(driver, "prompt_client_secret", return_value=SECRET) as read:
            driver.reconcile("apply", "synthetic-root-token")
        read.assert_called_once()
        self.assertEqual(run.call_args_list[1].args, ("apply", "synthetic-root-token", CLIENT, SECRET))
        self.assertEqual(run.call_args_list[2].args, ("check", "synthetic-root-token", CLIENT))

    def test_unconfigured_provider_does_not_read_vault_or_prompt(self):
        with patch.object(driver.configuration, "load", return_value=SimpleNamespace(github_client_id="")), \
             patch.object(driver, "run_helper") as run, patch.object(driver, "prompt_client_secret") as read:
            driver.reconcile("apply", "synthetic-root-token")
        run.assert_not_called()
        read.assert_not_called()

    def test_failed_vault_check_does_not_prompt(self):
        with patch.object(driver.configuration, "load", return_value=SimpleNamespace(github_client_id=CLIENT)), \
             patch.object(driver, "run_helper", side_effect=driver.OAuthSecretError("refused")), \
             patch.object(driver, "prompt_client_secret") as read:
            with self.assertRaises(driver.OAuthSecretError):
                driver.reconcile("apply", "synthetic-root-token")
        read.assert_not_called()

    def test_prompt_failure_or_interrupt_does_not_write(self):
        for error in (driver.OAuthSecretError("input refused"), KeyboardInterrupt()):
            with self.subTest(error=type(error).__name__), \
                 patch.object(driver.configuration, "load", return_value=SimpleNamespace(github_client_id=CLIENT)), \
                 patch.object(driver, "run_helper", return_value="missing") as run, \
                 patch.object(driver, "prompt_client_secret", side_effect=error):
                with self.assertRaises(type(error)):
                    driver.reconcile("apply", "synthetic-root-token")
                run.assert_called_once_with("check", "synthetic-root-token", CLIENT)

    def test_hidden_input_from_foreground_tty(self):
        terminal = MagicMock()
        terminal.isatty.return_value = True
        with patch("builtins.open") as opened, \
             patch.object(driver.os, "tcgetpgrp", return_value=os.getpgrp()), \
             patch.object(driver.getpass, "getpass", return_value=SECRET) as read:
            opened.return_value.__enter__.return_value = terminal
            self.assertEqual(driver.prompt_client_secret(), SECRET)
        opened.assert_called_once_with("/dev/tty", "w", encoding="utf-8")
        read.assert_called_once_with("GitHub Client Secret (input hidden): ", stream=terminal)

    def test_no_terminal_refuses_before_input(self):
        with patch("builtins.open", side_effect=OSError("private diagnostic")), \
             patch.object(driver.getpass, "getpass") as read:
            with self.assertRaisesRegex(driver.OAuthSecretError, "foreground terminal") as error:
                driver.prompt_client_secret()
        read.assert_not_called()
        self.assertNotIn("private diagnostic", str(error.exception))

    def test_background_terminal_refuses_before_input(self):
        with patch("builtins.open") as opened, \
             patch.object(driver.os, "tcgetpgrp", return_value=os.getpgrp() + 1), \
             patch.object(driver.getpass, "getpass") as read:
            opened.return_value.__enter__.return_value.isatty.return_value = True
            with self.assertRaisesRegex(driver.OAuthSecretError, "foreground terminal"):
                driver.prompt_client_secret()
        read.assert_not_called()

    def test_unsafe_echo_fallback_is_fatal(self):
        def fallback(*args, **kwargs):
            warnings.warn("unsafe input", getpass.GetPassWarning)
            self.fail("Echoed input must not be reached")
        with patch("builtins.open") as opened, \
             patch.object(driver.os, "tcgetpgrp", return_value=os.getpgrp()), \
             patch.object(driver.getpass, "getpass", side_effect=fallback):
            opened.return_value.__enter__.return_value.isatty.return_value = True
            with self.assertRaisesRegex(driver.OAuthSecretError, "disable terminal echo"):
                driver.prompt_client_secret()

    def test_empty_invalid_or_oversized_input(self):
        for value in ("", "short", "a" * 257, SECRET + " ", "é" * 20):
            with self.subTest(length=len(value)), patch("builtins.open") as opened, \
                 patch.object(driver.os, "tcgetpgrp", return_value=os.getpgrp()), \
                 patch.object(driver.getpass, "getpass", return_value=value):
                opened.return_value.__enter__.return_value.isatty.return_value = True
                with self.assertRaisesRegex(driver.OAuthSecretError, "Invalid OAuth bootstrap secret format"):
                    driver.prompt_client_secret()

    def test_eof_and_interrupt(self):
        for error, expected in ((EOFError(), driver.OAuthSecretError),
                                (KeyboardInterrupt(), KeyboardInterrupt)):
            with self.subTest(error=type(error).__name__), patch("builtins.open") as opened, \
                 patch.object(driver.os, "tcgetpgrp", return_value=os.getpgrp()), \
                 patch.object(driver.getpass, "getpass", side_effect=error):
                opened.return_value.__enter__.return_value.isatty.return_value = True
                with self.assertRaises(expected):
                    driver.prompt_client_secret()

    def test_helper_secret_in_stdin_only_and_no_raw_failure(self):
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            (root / "tls").mkdir()
            (root / "tls/ca.crt").write_text("test CA")
            path = root / "helper.py"
            path.write_text("test helper")
            with patch.object(driver.vault, "STATE", root), patch.object(driver, "HELPER", path), \
                 patch.object(driver.subprocess, "run", return_value=SimpleNamespace(
                     returncode=1, stdout=SECRET.encode(), stderr=SECRET.encode())) as run:
                with self.assertRaises(driver.OAuthSecretError) as error:
                    driver.run_helper("apply", "synthetic-root-token", CLIENT, SECRET)
            self.assertNotIn(SECRET, str(error.exception))
            self.assertNotIn(SECRET, repr(run.call_args.args))
            self.assertNotIn(SECRET, repr(run.call_args.kwargs["env"]))
            self.assertIn(SECRET.encode(), run.call_args.kwargs["input"])
