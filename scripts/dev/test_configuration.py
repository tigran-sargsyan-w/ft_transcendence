"""Offline checks; no host, Docker or certificate store mutations."""
import os
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

if __package__:
    from . import configuration as cfg
else:
    import configuration as cfg


class DevelopmentConfigurationTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.path = Path(self.temp.name) / ".env"
        self.template = self.path.with_name(".env.example")
        self.sample = (
            "DEV_DOMAIN=transcendence.test\nDEV_HTTP_PORT=8080\n"
            "DEV_HTTPS_PORT=8443\nDEV_VAULT_UI_PORT=8200\nDEV_PRISMA_UI_PORT=5555\n"
            "SESSION_TTL_HOURS=168\nCOOKIE_SECURE=true\n"
        )

    def load(self, text=None):
        self.path.write_text(self.sample if text is None else text, encoding="utf-8")
        return cfg.load(self.path)

    @unittest.skipUnless(os.name == "posix", "POSIX file modes")
    def test_public_file_modes(self):
        self.path.write_text(self.sample, encoding="utf-8")
        for mode in (0o600, 0o644, 0o664):
            with self.subTest(mode=oct(mode)), patch.object(cfg, "private_primary_group", return_value=True):
                self.path.chmod(mode)
                self.assertEqual(cfg.load(self.path).domain, "transcendence.test")
                self.assertEqual(self.path.stat().st_mode & 0o777, mode)
        for mode, private in ((0o664, False), (0o666, True), (0o646, True)):
            with self.subTest(mode=oct(mode)), patch.object(cfg, "private_primary_group", return_value=private):
                self.path.chmod(mode)
                with self.assertRaisesRegex(cfg.ConfigurationError, "permissions"):
                    cfg.load(self.path)

    @unittest.skipUnless(os.name == "posix", "POSIX user/group database")
    def test_private_primary_group(self):
        owner = SimpleNamespace(pw_uid=1000, pw_gid=1000, pw_name="ubuntu")
        other = SimpleNamespace(pw_uid=1001, pw_gid=1001, pw_name="other")
        with patch("pwd.getpwuid", return_value=owner), \
                patch("grp.getgrgid", return_value=SimpleNamespace(gr_mem=[])) as group, \
                patch("pwd.getpwall", return_value=[owner, other]) as users:
            self.assertTrue(cfg.private_primary_group(1000, 1000))
            self.assertFalse(cfg.private_primary_group(1000, 1001))
            group.return_value.gr_mem = ["other"]
            self.assertFalse(cfg.private_primary_group(1000, 1000))
            group.return_value.gr_mem = ["ubuntu"]
            other.pw_gid = 1000
            self.assertFalse(cfg.private_primary_group(1000, 1000))
            other.pw_gid = 1001
            self.assertTrue(cfg.private_primary_group(1000, 1000))
            users.side_effect = OSError("unavailable")
            self.assertFalse(cfg.private_primary_group(1000, 1000))

    @unittest.skipUnless(os.name == "posix", "POSIX file types")
    def test_refuses_symlink_and_fifo(self):
        target = self.path.with_suffix(".real")
        target.write_text(self.sample, encoding="utf-8")
        self.path.symlink_to(target)
        with self.assertRaisesRegex(cfg.ConfigurationError, "file type"):
            cfg.load(self.path)
        self.path.unlink()
        os.mkfifo(self.path)
        with self.assertRaisesRegex(cfg.ConfigurationError, "file type"):
            cfg.load(self.path)

    def test_repository_config_valid(self):
        self.assertIsInstance(cfg.load(), cfg.DevelopmentConfiguration)
        self.assertIsInstance(cfg.load(cfg.TEMPLATE_FILE), cfg.DevelopmentConfiguration)

    def test_prepare_local_creates_valid_private_file(self):
        self.template.write_text(self.sample, encoding="utf-8")
        result = cfg.prepare_local(source=self.template, target=self.path)
        self.assertEqual(result, cfg.load(self.path))
        self.assertEqual(self.path.read_text(), self.sample)
        self.assertEqual(self.path.stat().st_mode & 0o777, 0o600)
        self.assertEqual(set(self.path.parent.iterdir()), {self.template, self.path})

    def test_prepare_local_preserves_existing_settings(self):
        existing = self.load(self.sample.replace("=8443", "=9443"))
        before = self.path.stat()
        self.template.write_text(self.sample, encoding="utf-8")
        self.assertEqual(cfg.prepare_local(source=self.template, target=self.path), existing)
        self.assertEqual(self.path.stat().st_ino, before.st_ino)
        self.assertEqual(self.path.stat().st_mtime_ns, before.st_mtime_ns)
        self.assertIn("DEV_HTTPS_PORT=9443", self.path.read_text())

    def test_prepare_local_invalid_template_does_not_create_target(self):
        self.template.write_text(self.sample + "SECRET=private-marker\n", encoding="utf-8")
        with self.assertRaises(cfg.ConfigurationError) as error:
            cfg.prepare_local(source=self.template, target=self.path)
        self.assertNotIn("private-marker", str(error.exception))
        self.assertFalse(self.path.exists())

    def test_prepare_local_invalid_existing_file_is_not_overwritten(self):
        self.template.write_text(self.sample, encoding="utf-8")
        self.path.write_text("invalid\n", encoding="utf-8")
        with self.assertRaises(cfg.ConfigurationError):
            cfg.prepare_local(source=self.template, target=self.path)
        self.assertEqual(self.path.read_text(), "invalid\n")

    def test_prepare_local_rejects_dangling_symlink(self):
        self.template.write_text(self.sample, encoding="utf-8")
        missing = self.path.with_name("missing")
        self.path.symlink_to(missing)
        with self.assertRaises(cfg.ConfigurationError):
            cfg.prepare_local(source=self.template, target=self.path)
        self.assertTrue(self.path.is_symlink())
        self.assertFalse(missing.exists())

    def test_prepare_local_rejects_symlinked_directory(self):
        self.template.write_text(self.sample, encoding="utf-8")
        actual = self.path.parent / "actual"
        actual.mkdir()
        alias = self.path.parent / "alias"
        alias.symlink_to(actual, target_is_directory=True)
        with self.assertRaisesRegex(cfg.ConfigurationError, "directory"):
            cfg.prepare_local(source=self.template, target=alias / ".env")
        self.assertFalse((actual / ".env").exists())

    def test_prepare_local_rejects_unsafe_directory_permissions(self):
        self.template.write_text(self.sample, encoding="utf-8")
        self.path.parent.chmod(0o777)
        try:
            with self.assertRaisesRegex(cfg.ConfigurationError, "directory"):
                cfg.prepare_local(source=self.template, target=self.path)
            self.assertFalse(self.path.exists())
        finally:
            self.path.parent.chmod(0o700)

    def test_prepare_local_never_overwrites_concurrent_creation(self):
        self.template.write_text(self.sample, encoding="utf-8")
        def race(*args, **kwargs):
            self.path.write_text("operator contents\n", encoding="utf-8")
            raise FileExistsError()
        with patch.object(cfg.os, "link", side_effect=race):
            with self.assertRaisesRegex(cfg.ConfigurationError, "appeared"):
                cfg.prepare_local(source=self.template, target=self.path)
        self.assertEqual(self.path.read_text(), "operator contents\n")
        self.assertEqual(set(self.path.parent.iterdir()), {self.template, self.path})

    def test_missing_local_file_has_no_template_fallback(self):
        self.template.write_text(self.sample, encoding="utf-8")
        with patch.object(cfg, "CONFIG_FILE", self.path), \
                patch.object(cfg, "TEMPLATE_FILE", self.template):
            with self.assertRaisesRegex(cfg.ConfigurationMissing, "Missing config/.env"):
                cfg.load()
        self.assertFalse(self.path.exists())

    def test_sample_defaults(self):
        config = self.load()
        self.assertEqual(config.app_origin, "https://transcendence.test:8443")
        self.assertEqual(config.http_origin, "http://transcendence.test:8080")
        self.assertEqual(config.vault_ui_url, "https://localhost:8200/ui/")
        self.assertEqual(config.session_ttl_hours, 168)
        self.assertEqual(config.prisma_ui_url, "https://localhost:5555/")
        self.assertEqual(config.public_environment()["DEV_PRISMA_UI_PORT"], "5555")

    def test_localhost_and_changed_ports(self):
        config = self.load(self.sample.replace("transcendence.test", "localhost")
                           .replace("=8443", "=9443").replace("=8080", "=9080")
                           .replace("=8200", "=9200"))
        self.assertEqual(config.app_origin, "https://localhost:9443")
        self.assertEqual(config.http_origin, "http://localhost:9080")
        self.assertEqual(config.health_url, "https://localhost:9443/api/v1/health")
        self.assertEqual(config.grafana_root_url, "https://localhost:9443/grafana/")
        self.assertEqual(config.vault_ui_url, "https://localhost:9200/ui/")

    def test_vault_localhost_independent_of_app_domain(self):
        config = self.load(self.sample.replace("transcendence.test", "example.test"))
        self.assertEqual(config.vault_ui_url, "https://localhost:8200/ui/")

    def test_environment_does_not_override(self):
        with patch.dict(os.environ, {"DEV_DOMAIN": "evil.test", "APP_ORIGIN": "https://evil.test",
                                     "COOKIE_SECURE": "false", "POSTGRES_PASSWORD": "secret"}):
            config = self.load()
            public = config.public_environment()
        self.assertEqual(public["APP_ORIGIN"], "https://transcendence.test:8443")
        self.assertEqual(public["COOKIE_SECURE"], "true")
        self.assertNotIn("POSTGRES_PASSWORD", public)
        self.assertEqual(set(public), cfg.KEYS | {"APP_ORIGIN", "GRAFANA_ROOT_URL"})

    def test_compose_adapter_uses_validated_public_environment(self):
        config = self.load(self.sample.replace("transcendence.test", "example.test"))
        with patch.dict(os.environ, {"APP_ORIGIN": "https://wrong.test", "COOKIE_SECURE": "false",
                                    "FT_DEV_TLS_DIR": "/tmp/test-tls"}, clear=True), \
                patch.object(cfg, "load", return_value=config), \
                patch.object(cfg.os, "execvpe") as execute:
            cfg.compose_command(["-f", "compose.yml", "config"])
        command, args, env = execute.call_args.args
        self.assertEqual(command, "docker")
        self.assertEqual(args, ["docker", "compose", "--env-file", "/dev/null",
                                "-f", "compose.yml", "config"])
        self.assertEqual(env["APP_ORIGIN"], "https://example.test:8443")
        self.assertEqual(env["COOKIE_SECURE"], "true")
        self.assertEqual(env["FT_DEV_TLS_DIR"], "/tmp/test-tls")

    def test_compose_adapter_invalid_config_never_executes(self):
        with patch.object(cfg, "load", side_effect=cfg.ConfigurationError("Invalid configuration")), \
                patch.object(cfg.os, "execvpe") as execute:
            with self.assertRaises(cfg.ConfigurationError):
                cfg.compose_command(["config"])
            execute.assert_not_called()

    def test_github_client_id_is_public_and_validated(self):
        config = self.load(self.sample + "GITHUB_CLIENT_ID=Ov23SyntheticClient123\n")
        self.assertEqual(config.github_client_id, "Ov23SyntheticClient123")
        self.assertEqual(config.public_environment()["GITHUB_CLIENT_ID"], config.github_client_id)
        self.assertEqual(self.load().github_client_id, "")
        for value in ("short", "a b", "https://example.test", "abc;defgh", "a" * 129):
            with self.subTest(value=value), self.assertRaises(cfg.ConfigurationError):
                self.load(self.sample + "GITHUB_CLIENT_ID=" + value + "\n")

    def test_invalid_domains(self):
        for value in ("", "https://localhost", "localhost:8443", "*.test", "a..test",
                      "-a.test", "a-.test", "a.test/path", "a.test;", "a.test\nfoo=bar",
                      "127.0.0.1", "example.com", "LOCALHOST", "a.test.", "a test", "$HOME", "é.test"):
            with self.subTest(value=value), self.assertRaises(cfg.ConfigurationError):
                self.load(self.sample.replace("transcendence.test", value))

    def test_invalid_ports(self):
        for value in ("0", "80", "65536", "-1", "08", "8.5", " 8443", "8443 ", "${PORT}"):
            with self.subTest(value=value), self.assertRaises(cfg.ConfigurationError):
                self.load(self.sample.replace("=8443", "=" + value))

    def test_duplicate_ports(self):
        with self.assertRaises(cfg.ConfigurationError):
            self.load(self.sample.replace("=8443", "=8080"))

    def test_prisma_port_validation(self):
        for value in ("8200", "8443", "8080", "80", "65536", "invalid"):
            with self.subTest(value=value), self.assertRaises(cfg.ConfigurationError):
                self.load(self.sample.replace("=5555", "=" + value))
        self.assertEqual(self.load(self.sample.replace("=5555", "=9555")).prisma_ui_url,
                         "https://localhost:9555/")

    def test_invalid_session_lifetime(self):
        for value in ("0", "-1", "NaN", "1.5", "99999999999999999", "9999999999"):
            with self.subTest(value=value), self.assertRaises(cfg.ConfigurationError):
                self.load(self.sample.replace("=168", "=" + value))

    def test_insecure_cookie_refused(self):
        with self.assertRaises(cfg.ConfigurationError):
            self.load(self.sample.replace("COOKIE_SECURE=true", "COOKIE_SECURE=false"))

    def test_unknown_key_not_logged(self):
        with self.assertRaises(cfg.ConfigurationError) as ctx:
            self.load(self.sample + "POSTGRES_PASSWORD=sensitive-marker\n")
        self.assertNotIn("sensitive-marker", str(ctx.exception))

    def test_duplicate_key_refused(self):
        with self.assertRaises(cfg.ConfigurationError):
            self.load(self.sample + "DEV_DOMAIN=other.test\n")

    def test_missing_key_refused(self):
        with self.assertRaises(cfg.ConfigurationError):
            self.load(self.sample.replace("COOKIE_SECURE=true\n", ""))

    def test_shell_syntax_not_evaluated(self):
        with self.assertRaises(cfg.ConfigurationError):
            self.load(self.sample.replace("transcendence.test", "$(touch should-not-exist)"))

    def test_missing_file(self):
        with self.assertRaises(cfg.ConfigurationError):
            cfg.load(self.path)

    def test_invalid_encoding(self):
        self.path.write_bytes(b"\xff")
        with self.assertRaises(cfg.ConfigurationError):
            cfg.load(self.path)

    def test_comment_and_blank_lines(self):
        self.assertEqual(self.load("\n  # comment\n" + self.sample), self.load())


if __name__ == "__main__":
    unittest.main()
