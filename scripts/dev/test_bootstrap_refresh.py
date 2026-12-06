"""Offline Full Refresh contract tests; no Docker, Vault or host mutation."""
from contextlib import contextmanager, nullcontext
import fcntl
import hashlib
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

import bootstrap_refresh as update


OLD = "sha256:" + "a" * 64
NEW = "sha256:" + "b" * 64
ROOT = Path(__file__).resolve().parents[2]


def container(number=1, image=OLD, status="running"):
    return {"Id": f"{number:064x}", "Image": image, "RestartCount": 0,
            "State": {"Status": status, "Running": status == "running", "StartedAt": "time"},
            "Config": {"Image": "reviewed:latest"}}


class SourceAndLockTests(unittest.TestCase):
    def setUp(self):
        work = tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.root = Path(work.name)
        self.source = self.root / "compose.yml"
        self.source.write_text("reviewed\n")
        self.context = self.root / "backend"
        self.context.mkdir()
        self.ignore = self.context / ".dockerignore"
        self.ignore.write_text("dist\n**/.env\n**/*.pem\n")
        self.addCleanup(patch.stopall)
        patch.object(update, "REVIEWED", {"compose.yml": hashlib.sha256(self.source.read_bytes()).hexdigest()}).start()
        patch.object(update, "CONTEXTS", ("backend",)).start()

    def test_reviewed_contract(self):
        update.reviewed_sources(self.root)
        self.source.write_text("changed\n")
        with self.assertRaisesRegex(update.RefreshError, "Unreviewed security"):
            update.reviewed_sources(self.root)

    def test_dockerignore_rules_are_not_a_refresh_contract(self):
        for rules in ("dist\n**/.env\n**/*.pem\ncoverage\n",
                      "**/*.pem\n**/.env\ndist\n",
                      "dist\n**/.env.*\n!**/.env.example\n",
                      "dist\n"):
            with self.subTest(rules=rules):
                self.ignore.write_text(rules)
                update.reviewed_sources(self.root)

    def test_missing_dockerignore_is_not_accepted(self):
        self.ignore.unlink()
        with self.assertRaisesRegex(update.RefreshError, "Unsafe or unreviewed"):
            update.reviewed_sources(self.root)

    def test_symlink_dockerignore_is_not_accepted(self):
        target = self.root / "other.ignore"
        self.ignore.rename(target)
        self.ignore.symlink_to(target)
        with self.assertRaisesRegex(update.RefreshError, "Unsafe or unreviewed"):
            update.reviewed_sources(self.root)

    def test_symlink_context_is_not_accepted(self):
        target = self.root / "other-context"
        self.context.rename(target)
        self.context.symlink_to(target, target_is_directory=True)
        with self.assertRaisesRegex(update.RefreshError, "Unsafe or unreviewed"):
            update.reviewed_sources(self.root)

    def test_dockerfile_specific_ignore_is_not_accepted(self):
        (self.context / "Dockerfile.dockerignore").touch()
        with self.assertRaisesRegex(update.RefreshError, "Unsafe or unreviewed"):
            update.reviewed_sources(self.root)

    def test_lock_is_existing_exclusive_and_released(self):
        path = self.root / "migration.sh"
        path.write_text("#!/bin/sh\n")
        before = path.stat()
        with update.migration_lock(path) as verify:
            verify()
            with self.assertRaisesRegex(update.RefreshError, "Another provisioning"):
                with update.migration_lock(path):
                    self.fail("second lock accepted")
        with update.migration_lock(path):
            pass
        self.assertEqual((before.st_ino, before.st_mtime_ns), (path.stat().st_ino, path.stat().st_mtime_ns))

    def test_missing_and_replaced_lock_fail_closed(self):
        path = self.root / "migration.sh"
        with self.assertRaises(FileNotFoundError):
            with update.migration_lock(path):
                pass
        self.assertFalse(path.exists())
        path.touch()
        with self.assertRaisesRegex(update.RefreshError, "identity changed"):
            with update.migration_lock(path) as verify:
                path.rename(self.root / "old.sh")
                path.touch()
                verify()

    def test_symlink_and_hardlink_lock_refused(self):
        path = self.root / "migration.sh"
        target = self.root / "other.sh"
        target.touch()
        path.symlink_to(target)
        with self.assertRaises(OSError):
            with update.migration_lock(path):
                pass
        path.unlink()
        path.hardlink_to(target)
        with self.assertRaisesRegex(update.RefreshError, "Unsafe existing"):
            with update.migration_lock(path):
                pass


class ReviewedRepositoryTests(unittest.TestCase):
    def test_reviewed_repository_contract(self):
        update.reviewed_sources(ROOT)


class ImageTests(unittest.TestCase):
    def test_manifest_based_image_id_is_not_reinterpreted(self):
        self.assertEqual(update.image_id(NEW), NEW)
        for value in (None, "latest", "b" * 64, "sha256:abcd"):
            with self.assertRaises(update.RefreshError):
                update.image_id(value)


class AdapterTests(unittest.TestCase):
    def runtime(self):
        runtime = object.__new__(update.Refresh)
        runtime.pg = Mock(PROJECT="transcendence-app-dev", ROOT=Path("/checkout"))
        runtime.env = {"PATH": "/bin"}
        runtime.pg.compose_env.return_value = runtime.env
        runtime.prisma = Mock()
        runtime.compose = Mock()
        runtime.inspect_image = Mock(return_value={"Id": NEW})
        runtime.item = Mock(side_effect=[container(), container(2, NEW)])
        runtime.waits = {"frontend": Mock()}
        return runtime

    def test_build_uses_only_four_application_images(self):
        runtime = self.runtime()
        runtime.image_for = Mock(return_value=NEW)
        expected = ("backend", "collector", "graph-engine", "frontend")
        result = runtime.build()
        runtime.compose.assert_called_once_with("build", *expected, timeout=1800)
        self.assertEqual(result, dict.fromkeys(expected, NEW))
        self.assertEqual([x.args[0] for x in runtime.image_for.call_args_list], list(expected))
        runtime.inspect_image.assert_not_called()

    def core_runtime(self, postgres_status="running"):
        runtime = self.runtime()
        items = {name: container(i + 1) for i, name in enumerate(("postgres", *update.ORDER))}
        items["postgres"] = container(1, status=postgres_status)
        items["postgres"]["Config"]["Image"] = "transcendence-app-dev-postgres"
        runtime.item = Mock(side_effect=items.__getitem__)
        runtime.vault = Mock(PROJECT="transcendence-vault-dev")
        runtime.agent = Mock(VAULT_IMAGE="reviewed:latest")
        runtime.vault.inspect_container.return_value = container(99)
        runtime.unified = Mock()
        runtime.unified.verify_stopped_container.return_value = "running"
        runtime.verify_replica = Mock()
        runtime.verify_running_inventory = Mock()
        runtime.check_external_image = Mock()
        return runtime, items

    def test_core_preserves_postgres_without_inspecting_old_image_or_tag(self):
        runtime, items = self.core_runtime()
        result = runtime.core()
        self.assertEqual(result["postgres"], items["postgres"])
        checked = [x.args[0] for x in runtime.check_external_image.call_args_list]
        self.assertNotIn(items["postgres"], checked)
        self.assertIn(result["vault"], checked)
        self.assertEqual(checked, [result[name] for name in (*update.ORDER, "vault") if name not in update.BUILD])
        runtime.inspect_image.assert_not_called()

    def test_core_blocks_stopped_or_unexpected_postgres(self):
        runtime, _ = self.core_runtime("exited")
        with self.assertRaisesRegex(update.RefreshError, "PostgreSQL is stopped"):
            runtime.core()
        runtime, items = self.core_runtime()
        items["postgres"]["Config"]["Image"] = "foreign:latest"
        with self.assertRaisesRegex(update.RefreshError, "Unexpected PostgreSQL image reference"):
            runtime.core()

    def test_verify_postgres_checks_health_database_and_exact_runtime(self):
        runtime = self.runtime()
        expected = container()
        runtime.item = Mock(return_value=expected)
        runtime.verify_postgres(expected)
        runtime.pg.wait_for_runtime.assert_called_once_with()
        runtime.pg.verify_database.assert_called_once_with(runtime.pg.NAME)
        self.assertEqual([x.args for x in runtime.item.call_args_list], [("postgres",), ("postgres",)])
        runtime.inspect_image.assert_not_called()
        runtime.compose.assert_not_called()

    def test_verify_postgres_blocks_replacement_or_database_failure(self):
        runtime = self.runtime()
        runtime.item = Mock(side_effect=[container(), container(2)])
        with self.assertRaisesRegex(update.RefreshError, "PostgreSQL runtime changed"):
            runtime.verify_postgres(container())
        runtime.item = Mock(return_value=container())
        runtime.pg.verify_database.side_effect = RuntimeError("PRIVATE")
        with self.assertRaisesRegex(update.RefreshError, "^PostgreSQL database verification failed$"):
            runtime.verify_postgres(container())
        runtime.compose.assert_not_called()

    def test_stateful_services_cannot_be_recreated(self):
        runtime = self.runtime()
        for name in ("postgres", "vault"):
            with self.subTest(name=name), self.assertRaisesRegex(update.RefreshError, "not a refresh recreation target"):
                runtime.recreate(name, container(), NEW, Mock())
        runtime.compose.assert_not_called()

    def test_schema_check_uses_restricted_one_off_diff_never_migrate_deploy(self):
        runtime = self.runtime()
        runtime.check_schema()
        args = runtime.compose.call_args.args
        self.assertEqual(args[:7], ("run", "--rm", "--no-deps", "--pull", "never", "-T", "--entrypoint"))
        self.assertEqual(args[7:], ("/app/node_modules/.bin/prisma", "backend", "migrate", "diff",
                                    "--from-config-datasource", "--to-schema", "/app/prisma/schema.prisma", "--exit-code"))
        runtime.compose.side_effect = RuntimeError("PRIVATE DSN")
        with self.assertRaises(update.RefreshError) as error:
            runtime.check_schema()
        self.assertNotIn("PRIVATE", str(error.exception))

    @patch.object(update, "reviewed_sources")
    def test_recreate_targets_one_service_and_checks_new_id(self, sources):
        runtime = self.runtime()
        lock = Mock()
        self.assertEqual(runtime.recreate("frontend", container(), NEW, lock)["Id"], container(2)["Id"])
        runtime.compose.assert_called_once_with("up", "-d", "--no-deps", "--force-recreate", "--no-build",
                                                "--pull", "never", "frontend")
        runtime.waits["frontend"].assert_called_once_with()
        lock.assert_called_once_with()
        sources.assert_called_once_with(runtime.pg.ROOT)

    @patch.object(update, "reviewed_sources")
    def test_tag_move_or_container_replacement_blocks_before_recreate(self, _):
        runtime = self.runtime()
        runtime.inspect_image.return_value = {"Id": OLD}
        with self.assertRaisesRegex(update.RefreshError, "Expected local image changed"):
            runtime.recreate("frontend", container(), NEW, Mock())
        runtime.compose.assert_not_called()
        runtime.item = Mock(return_value=container(3))
        with self.assertRaisesRegex(update.RefreshError, "Existing runtime"):
            runtime.recreate("frontend", container(), NEW, Mock())
        runtime.compose.assert_not_called()

    @patch.object(update, "reviewed_sources")
    def test_stale_container_after_recreation_not_success(self, _):
        runtime = self.runtime()
        runtime.item = Mock(return_value=container())
        with self.assertRaisesRegex(update.RefreshError, "identity not verified"):
            runtime.recreate("frontend", container(), NEW, Mock())

    @patch.object(update, "reviewed_sources")
    def test_nginx_requires_rendered_config_and_waf_source(self, _):
        runtime = self.runtime()
        runtime.waits["nginx"] = Mock()
        runtime.nginx = Mock(NAME="nginx", PROMQL_RULES_RUNTIME="/rules")
        runtime.nginx.rendered_config.return_value = b"expected config\n"
        runtime.nginx.PROMQL_RULES.read_bytes.return_value = b"rules\n"
        runtime.pg.call.side_effect = [b"stale config", b"rules\n"]
        with self.assertRaisesRegex(update.RefreshError, "template or WAF rules"):
            runtime.recreate("nginx", container(), NEW, Mock())

    @patch.object(update, "reviewed_sources")
    def test_resource_change_during_build_blocks_apply(self, _):
        runtime = self.runtime()
        runtime.core = Mock(return_value={"frontend": container()})
        runtime.persistent_resources = Mock(return_value={"volume": "different"})
        runtime.optional = Mock()
        with self.assertRaisesRegex(update.RefreshError, "Runtime changed during build"):
            runtime.verify_before_apply({"frontend": container()}, {"volume": "old"}, None)
        runtime.compose.assert_not_called()

    def test_final_health_or_resource_failure_is_not_success(self):
        runtime = self.runtime()
        runtime.unified = Mock()
        runtime.core = Mock(return_value={"frontend": container()})
        runtime.persistent_resources = Mock(return_value={"volume": "changed"})
        with self.assertRaisesRegex(update.RefreshError, "resource identity changed"):
            runtime.verify_final({"frontend": container()}, {"volume": "old"})

    def test_disabled_stale_studio_removed_by_exact_ids_without_volume_removal(self):
        runtime = self.runtime()
        runtime.prisma.SERVICES = ("gateway", "studio")
        runtime.vault_ui = Mock()
        runtime.port = 5556
        runtime.image_for = Mock(return_value=NEW)
        old = ("stopped", {"gateway": container(3, status="exited"), "studio": container(4, status="exited")}, False, None)
        after = ("absent", {"gateway": None, "studio": None}, False, None)
        runtime.optional = Mock(side_effect=[old, after])
        runtime.refresh_optional(old, Mock())
        self.assertEqual([x.args for x in runtime.prisma.run.call_args_list],
                         [("docker", "rm", old[1][name]["Id"]) for name in ("studio", "gateway")])
        runtime.prisma.compose_up.assert_not_called()
        runtime.vault_ui.command.assert_not_called()

    def test_enabled_prisma_recreates_pair_and_checks_backend_image(self):
        runtime = self.runtime()
        runtime.port = 5556
        runtime.vault_ui = Mock()
        old = ("running", {"gateway": container(3), "studio": container(4)}, False, None)
        after = ("running", {"gateway": container(5), "studio": container(6, NEW)}, False, None)
        runtime.optional = Mock(side_effect=[old, after])
        runtime.prisma.backend_image.return_value = ("backend:latest", NEW)
        runtime.prisma.inventory.return_value = after[1]
        runtime.prisma.running.return_value = True
        runtime.refresh_optional(old, Mock())
        runtime.prisma.compose_up.assert_called_once_with(5556, "backend:latest", recreate=True)
        runtime.prisma.probe.assert_called_once_with(5556, attempts=15)
        runtime.prisma.run.assert_not_called()

    def test_enabled_vault_ui_recreates_only_gateway_and_keeps_intent(self):
        runtime = self.runtime()
        runtime.port = 5556
        runtime.vault_ui = Mock(SERVICE="gateway")
        runtime.vault_ui.compose.return_value = (["docker", "compose", "-p", "ui"], {})
        absent = {"gateway": None, "studio": None}
        old, after = ("absent", absent, True, container(7)), ("absent", absent, True, container(8))
        runtime.optional = Mock(side_effect=[old, after])
        runtime.refresh_optional(old, Mock())
        runtime.vault_ui.command.assert_called_once_with(["docker", "compose", "-p", "ui", "up", "-d", "--no-deps",
                                                          "--force-recreate", "--no-build", "--pull", "never", "gateway"],
                                                         env={}, timeout=180)
        runtime.vault_ui.check.assert_called_once_with()


class StrictPresentation:
    """Detect nested/incorrect stage dispatch rather than accepting arbitrary mocks."""
    def __init__(self):
        self.labels = []
        self.active = False
        self.results = []

    @contextmanager
    def stage(self, label, phase=None):
        if self.active or label != update.LABELS[len(self.labels)]:
            raise AssertionError("Unexpected refresh stage")
        self.labels.append(label)
        self.active = True
        try:
            yield SimpleNamespace(status=None)
        finally:
            self.active = False

    def step(self, label):
        if not self.active:
            raise AssertionError("Refresh step outside a stage")
        return nullcontext()

    def result(self, value):
        if self.active:
            raise AssertionError("Result before stage completion")
        self.results.append(value)


class WorkflowTests(unittest.TestCase):
    def setUp(self):
        work = tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.path = Path(work.name) / "migration.sh"
        self.path.touch()
        self.current = {name: container(i + 1) for i, name in enumerate(("postgres", *update.ORDER, "vault"))}
        self.runtime = Mock()
        self.runtime.pg.LOCK = self.path
        self.runtime.unified.exclusive_orchestrator_lock.side_effect = nullcontext
        self.runtime.preflight.return_value = (self.current, {"volume": "kept"}, "optional")
        self.runtime.build.return_value = dict.fromkeys(update.BUILD, NEW)
        self.runtime.recreate.side_effect = self.recreate
        self.cli = StrictPresentation()
        self.phase = SimpleNamespace(PREPARE="prepare", VERIFY="verify")

    def recreate(self, name, old, target, verify):
        verify()
        with self.path.open("rb") as handle:
            with self.assertRaises(BlockingIOError):
                fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
        return container(100 + update.ORDER.index(name) if name in update.ORDER else 99, target)

    def run_refresh(self):
        update.refresh(self.runtime, self.cli, self.phase)

    def test_full_refresh_order_and_stateful_keep(self):
        self.run_refresh()
        self.assertEqual(self.cli.labels, list(update.LABELS))
        self.assertEqual(self.cli.results, ["DEVELOPMENT REFRESHED"])
        self.assertEqual([x.args[0] for x in self.runtime.recreate.call_args_list], list(update.ORDER))
        calls = [x[0] for x in self.runtime.method_calls]
        self.assertLess(calls.index("build"), calls.index("check_schema"))
        self.assertLess(calls.index("verify_before_apply"), calls.index("verify_postgres"))
        self.assertLess(calls.index("verify_postgres"), calls.index("recreate"))
        self.runtime.verify_postgres.assert_called_once_with(container())
        self.assertLess(calls.index("refresh_optional"), calls.index("verify_final"))
        self.assertEqual(self.current["vault"]["Id"], container(len(update.ORDER) + 2)["Id"])
        self.assertEqual(self.current["postgres"]["Id"], container()["Id"])

    def test_postgres_verification_failure_never_recreates(self):
        self.runtime.verify_postgres.side_effect = update.RefreshError("PostgreSQL not healthy")
        with self.assertRaises(update.RefreshError):
            self.run_refresh()
        self.runtime.recreate.assert_not_called()
        self.runtime.refresh_optional.assert_not_called()
        self.assertEqual(self.cli.results, [])

    def test_failed_build_never_recreates_any_service(self):
        self.runtime.build.side_effect = update.RefreshError("failed build")
        with self.assertRaises(update.RefreshError):
            self.run_refresh()
        self.runtime.check_schema.assert_not_called()
        self.runtime.recreate.assert_not_called()
        self.assertEqual(self.cli.results, [])

    def test_schema_or_preapply_failure_never_recreates(self):
        self.runtime.check_schema.side_effect = update.RefreshError("schema differs")
        with self.assertRaises(update.RefreshError):
            self.run_refresh()
        self.runtime.recreate.assert_not_called()
        self.assertEqual(self.cli.results, [])

    def test_partial_refresh_stops_without_success_or_rollback(self):
        self.runtime.recreate.side_effect = [container(99), update.RefreshError("failed backend")]
        with self.assertRaises(update.RefreshError):
            self.run_refresh()
        self.assertEqual([x.args[0] for x in self.runtime.recreate.call_args_list], ["vault-backend-agent", "backend"])
        self.runtime.refresh_optional.assert_not_called()
        self.runtime.verify_final.assert_not_called()
        self.assertEqual(self.cli.results, [])
        with update.migration_lock(self.path):
            pass


if __name__ == "__main__":
    unittest.main()
