"""Offline GitHub credential import: no real secrets or Docker access."""
import os
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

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

    def test_existing_vault_secret_does_not_read_local_file(self):
        with patch.object(driver.configuration, "load", return_value=SimpleNamespace(github_client_id=CLIENT)), \
             patch.object(driver, "run_helper", return_value="preserved") as run, \
             patch.object(driver, "read_local_secret") as read:
            driver.reconcile("apply", "synthetic-root-token")
        read.assert_not_called()
        run.assert_called_once_with("check", "synthetic-root-token", CLIENT)

    def test_missing_secret_readonly_never_imports(self):
        with patch.object(driver.configuration, "load", return_value=SimpleNamespace(github_client_id=CLIENT)), \
             patch.object(driver, "run_helper", return_value="missing"), \
             patch.object(driver, "read_local_secret") as read:
            with self.assertRaises(driver.OAuthSecretError):
                driver.reconcile("check", "synthetic-root-token")
        read.assert_not_called()

    def test_missing_secret_imports_only_during_apply(self):
        with patch.object(driver.configuration, "load", return_value=SimpleNamespace(github_client_id=CLIENT)), \
             patch.object(driver, "run_helper", side_effect=("missing", "created", "preserved")) as run, \
             patch.object(driver, "read_local_secret", return_value=SECRET) as read:
            driver.reconcile("apply", "synthetic-root-token")
        read.assert_called_once()
        self.assertEqual(run.call_args_list[1].args, ("apply", "synthetic-root-token", CLIENT, SECRET))

    def test_unconfigured_provider_does_not_read_vault_or_local_secret(self):
        with patch.object(driver.configuration, "load", return_value=SimpleNamespace(github_client_id="")), \
             patch.object(driver, "run_helper") as run, patch.object(driver, "read_local_secret") as read:
            driver.reconcile("apply", "synthetic-root-token")
        run.assert_not_called()
        read.assert_not_called()

    def test_private_regular_input_only(self):
        with tempfile.TemporaryDirectory() as td:
            directory = Path(td) / "oauth"
            directory.mkdir(mode=0o700)
            path = directory / "github-client-secret"
            path.write_text(SECRET + "\n")
            path.chmod(0o600)
            self.assertEqual(driver.read_local_secret(path), SECRET)
            path.chmod(0o644)
            with self.assertRaises(driver.OAuthSecretError):
                driver.read_local_secret(path)
            path.chmod(0o600)
            directory.chmod(0o755)
            with self.assertRaises(driver.OAuthSecretError):
                driver.read_local_secret(path)
            directory.chmod(0o700)
            path.rename(directory / "target")
            path.symlink_to(directory / "target")
            with self.assertRaises(driver.OAuthSecretError):
                driver.read_local_secret(path)

    def test_rejects_fifo_and_oversized_input(self):
        with tempfile.TemporaryDirectory() as td:
            directory = Path(td)
            directory.chmod(0o700)
            path = directory / "secret"
            os.mkfifo(path, 0o600)
            with self.assertRaises(driver.OAuthSecretError):
                driver.read_local_secret(path)
            path.unlink()
            path.write_text("a" * 4096)
            path.chmod(0o600)
            with self.assertRaises(driver.OAuthSecretError):
                driver.read_local_secret(path)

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
