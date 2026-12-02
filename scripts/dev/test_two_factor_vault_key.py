"""Offline create-once and canonical key regressions (no Docker or live secrets)."""
import base64
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "infra/postgres"))
import vault_secrets_helper as helper


def encoded(data):
    return base64.urlsafe_b64encode(data).decode().rstrip("=")


def record(value):
    return {"data": {"data": {"encryption_key": value}, "metadata": {"version": 1}}}


class FakeVault:
    def __init__(self, value=None, *, deny_write=False):
        self.value = value
        self.deny_write = deny_write
        self.writes = []

    def request(self, purpose, *, payload=None):
        assert purpose == helper.TWO_FACTOR_PATH
        if payload is None:
            return self.value
        self.writes.append(payload)
        if self.deny_write or self.value is not None or payload["options"] != {"cas": 0}:
            raise helper.SecretsError("CAS refused")
        self.value = record(payload["data"]["encryption_key"])
        return {"data": {"version": 1}}


class TwoFactorVaultKeyTests(unittest.TestCase):
    def test_check_missing_never_creates(self):
        client = FakeVault()
        with patch.object(helper.secrets, "token_urlsafe") as generate:
            self.assertEqual(helper.reconcile_two_factor_key(client, "check"), "missing")
        generate.assert_not_called()
        self.assertEqual(client.writes, [])

    def test_create_once_readback_and_reuse(self):
        client = FakeVault()
        self.assertEqual(helper.reconcile_two_factor_key(client, "apply"), "created")
        key = helper.validate_two_factor_key(client.value)
        self.assertEqual(len(base64.urlsafe_b64decode(key + "=")), 32)
        self.assertEqual(client.writes[0]["options"], {"cas": 0})
        with patch.object(helper.secrets, "token_urlsafe") as generate:
            for mode in ("check", "apply", "apply"):
                self.assertEqual(helper.reconcile_two_factor_key(client, mode), "preserved")
        generate.assert_not_called()
        self.assertEqual(len(client.writes), 1)
        self.assertEqual(helper.validate_two_factor_key(client.value), key)

    def test_reject_invalid_or_noncanonical_key_without_overwrite(self):
        good = encoded(b"\xff" * 32)
        for invalid in (None, "", "x" * 42, good + "=", good[:-1] + "9", "+" + good[1:], 42):
            with self.subTest(kind=type(invalid).__name__):
                client = FakeVault(record(invalid))
                for mode in ("check", "apply"):
                    with self.assertRaises(helper.SecretsError):
                        helper.reconcile_two_factor_key(client, mode)
                self.assertEqual(client.writes, [])

    def test_wrong_shape_and_version_fail_closed(self):
        key = encoded(bytes(32))
        for value in (None, {}, {"data": {"data": {"encryption_key": key}, "metadata": {"version": True}}},
                      {"data": {"data": {"encryption_key": key, "extra": "x"}, "metadata": {"version": 1}}}):
            with self.assertRaises(helper.SecretsError):
                helper.validate_two_factor_key(value)

    def test_cas_conflict_never_retries_with_overwrite(self):
        client = FakeVault(deny_write=True)
        with self.assertRaises(helper.SecretsError):
            helper.reconcile_two_factor_key(client, "apply")
        self.assertEqual(len(client.writes), 1)
        self.assertEqual(client.writes[0]["options"], {"cas": 0})

    def test_readback_mismatch_rejected(self):
        class Mismatch(FakeVault):
            def request(self, purpose, *, payload=None):
                result = super().request(purpose, payload=payload)
                if payload is not None:
                    self.value = record(encoded(b"\x02" * 32))
                return result
        client = Mismatch()
        with patch.object(helper.secrets, "token_urlsafe", return_value=encoded(b"\x01" * 32)):
            with self.assertRaisesRegex(helper.SecretsError, "verification failed"):
                helper.reconcile_two_factor_key(client, "apply")
        self.assertEqual(len(client.writes), 1)

    def test_invalid_operation_cannot_write(self):
        client = FakeVault()
        with self.assertRaises(helper.SecretsError):
            helper.reconcile_two_factor_key(client, "rotate")
        self.assertEqual(client.writes, [])

    def test_diagnostics_do_not_expose_malformed_key(self):
        secret = "bad-sensitive-value"
        with self.assertRaises(helper.SecretsError) as error:
            helper.reconcile_two_factor_key(FakeVault(record(secret)), "apply")
        self.assertNotIn(secret, str(error.exception))


if __name__ == "__main__":
    unittest.main()
