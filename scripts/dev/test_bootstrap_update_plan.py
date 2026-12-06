"""Offline global planner, runtime evidence and read-only lock tests."""
from contextlib import redirect_stdout, redirect_stderr
from dataclasses import replace
import fcntl
import io
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock, patch

import bootstrap_update_checks as checks
import bootstrap_update_fingerprint as fingerprints
import bootstrap_update_identity as identity
import bootstrap_update_inventory as inventory
import bootstrap_update_plan as update
from test_bootstrap_update_baseline import evidence


APP = identity.PROJECT
BASE = "sha256:" + "a" * 64
OLD = "sha256:" + "c" * 64
NEW = "sha256:" + "b" * 64
DESIRED = "d" * 64
PLATFORM = "linux/amd64"


def state(running=True):
    return {"Running": running, "Status": "running" if running else "exited",
            "Paused": False, "Restarting": False, "Dead": False, "OOMKilled": False,
            "StartedAt": "2026-01-01T00:00:00Z"}


def container(number=0, running=True):
    return {"Id": f"{number:064x}", "Image": OLD, "State": state(running)}


class RuntimeChecksTests(unittest.TestCase):
    def setUp(self):
        self.model = {"name": APP, "services": {"frontend": {
            "environment": {"DEV_DOMAIN": "local.test"}, "read_only": True,
            "command": ["sh", "-c", "echo $$PORT"], "cap_drop": ["ALL"],
            "security_opt": ["no-new-privileges:true"], "tmpfs": ["/tmp:rw,noexec"],
            "volumes": [{"type": "bind", "source": "/public", "target": "/app/config", "read_only": True}],
        }}, "networks": {"default": {"name": APP + "_default"}}}
        self.image = {"Id": OLD, "Config": {"Env": ["PORT=5173"], "User": "1000", "WorkingDir": "/app",
                                               "Entrypoint": ["entry"], "Cmd": ["start"]}}
        self.item = container() | {
            "Created": "2026-01-01T00:00:00Z", "RestartCount": 0,
            "Config": {"Image": identity.canonical_image("frontend"), "Env": ["PORT=5173", "DEV_DOMAIN=local.test"],
                       "User": "1000", "WorkingDir": "/app", "Entrypoint": ["entry"],
                       "Cmd": ["sh", "-c", "echo $PORT"]},
            "HostConfig": {"Privileged": False, "ReadonlyRootfs": True, "CapAdd": None, "CapDrop": ["ALL"],
                           "SecurityOpt": ["no-new-privileges:true"], "PortBindings": {},
                           "Tmpfs": {"/tmp": "noexec,rw"}},
            "Mounts": [{"Type": "bind", "Source": "/public", "Destination": "/app/config", "RW": False}],
            "NetworkSettings": {"Networks": {APP + "_default": {"NetworkID": "network"}}},
        }

    def verify(self):
        checks.verify_process(self.model, "frontend", self.item, self.image)

    def test_exact_runtime_model_and_image_defaults(self):
        self.verify()
        self.item["Config"]["Image"] = identity.canonical_image("frontend").removesuffix(":latest")
        self.verify()

    def test_environment_and_command_mismatch_are_secret_safe(self):
        for field, value in (("Env", ["PORT=5173", "DEV_DOMAIN=local.test", "SECRET=hidden"]),
                             ("Cmd", ["unexpected secret command"]), ("User", "root"),
                             ("Entrypoint", ["other"])):
            with patch.dict(self.item["Config"], {field: value}):
                with self.assertRaises(checks.CheckError) as failure:
                    self.verify()
                self.assertNotIn("hidden", str(failure.exception))
                self.assertNotIn("secret command", str(failure.exception))

    def test_privilege_ports_tmpfs_and_mount_drift(self):
        for field, value in (("Privileged", True), ("CapDrop", []), ("ReadonlyRootfs", False),
                             ("SecurityOpt", []), ("Tmpfs", {"/tmp": "exec"}),
                             ("PortBindings", {"5173/tcp": [{"HostIp": "0.0.0.0", "HostPort": "5173"}]})):
            with patch.dict(self.item["HostConfig"], {field: value}):
                with self.assertRaises(checks.CheckError):
                    self.verify()
        self.item["Mounts"][0]["RW"] = True
        with self.assertRaises(checks.CheckError):
            self.verify()

    def test_healthcheck_command_drift(self):
        self.model["services"]["frontend"]["healthcheck"] = {"test": ["CMD-SHELL", "test $$READY"]}
        self.item["Config"]["Healthcheck"] = {"Test": ["CMD-SHELL", "test $READY"]}
        self.verify()
        self.item["Config"]["Healthcheck"]["Test"] = ["CMD", "true"]
        with self.assertRaises(checks.CheckError):
            self.verify()

    def test_inherited_anonymous_volume_only(self):
        self.image["Config"]["Volumes"] = {"/cache": {}}
        self.item["Mounts"].append({"Type": "volume", "Name": "a" * 64, "Destination": "/cache", "RW": True})
        self.verify()
        self.item["Mounts"][-1]["Name"] = "foreign"
        with self.assertRaises(checks.CheckError):
            self.verify()

    def test_lifecycle_and_health_evidence(self):
        before = checks.container_evidence(APP, "frontend", self.item)
        self.item["RestartCount"] = 1
        after = checks.container_evidence(APP, "frontend", self.item)
        self.assertNotEqual(before.lifecycle, after.lifecycle)
        with self.assertRaises(checks.CheckError):
            checks.container_evidence(APP, "backend", self.item)
        self.item["State"]["Health"] = {"Status": "unhealthy"}
        with self.assertRaises(checks.CheckError):
            checks.container_evidence(APP, "frontend", self.item)
        self.item["State"] = state(False)
        with self.assertRaises(checks.CheckError):
            checks.container_evidence(APP, "frontend", self.item)

    def test_optional_ui_intent_and_complete_pair(self):
        missing = {"gateway": None, "studio": None}
        stopped = {"gateway": container(1, False), "studio": container(2, False)}
        active = {"gateway": container(1), "studio": container(2)}
        self.assertEqual(checks.optional_state(missing, None, False).prisma, "absent")
        self.assertEqual(checks.optional_state(stopped, container(3, False), False).prisma, "stopped")
        self.assertEqual(checks.optional_state(active, container(3), True).vault, "running")
        for pair, gateway, enabled in ((missing, None, True), (missing, container(3), False),
                                       (missing | {"studio": container(2)}, None, False),
                                       (active | {"studio": container(2, False)}, None, False)):
            with self.assertRaises(checks.CheckError):
                checks.optional_state(pair, gateway, enabled)

    def test_database_pending_or_invalid_never_ready(self):
        probe = Mock(return_value="ready")
        self.assertTrue(checks.migration_ready(probe))
        probe.assert_called_once_with()
        self.assertFalse(checks.migration_ready(lambda: "pending"))
        with self.assertRaises(checks.CheckError):
            checks.migration_ready(lambda: "unknown")

    def test_protected_public_file_and_unsafe_symlink(self):
        with tempfile.TemporaryDirectory() as work:
            root = Path(work)
            source = checks.PROTECTED_FILES[APP][0]
            path = root / source
            path.parent.mkdir(parents=True)
            path.write_text("FROM postgres:18-bookworm\n")
            before = checks.public_file(root, source)
            path.write_text("FROM postgres:19-bookworm\n")
            self.assertNotEqual(before, checks.public_file(root, source))
            path.unlink()
            path.symlink_to("/etc/passwd")
            with self.assertRaises(checks.CheckError):
                checks.public_file(root, source)
            with self.assertRaises(checks.CheckError):
                checks.public_file(root, ".env")


class GlobalPlannerTests(unittest.TestCase):
    def setUp(self):
        self.current = evidence()
        self.inventories = {}
        self.builds = {}
        self.readiness = {s: True for s in identity.SERVICES}
        for record in self.current.containers:
            if record.service not in identity.SERVICES:
                continue
            item = identity.Container(record.container_id, OLD, True, "healthy")
            image = identity.Image(OLD, PLATFORM, DESIRED)
            self.inventories[record.service] = inventory.ServiceInventory(record.service, BASE, PLATFORM, item, image, image)
            self.builds[record.service] = fingerprints.BuildFingerprint(record.service, BASE, PLATFORM, DESIRED, 3)
        self.optional = checks.OptionalUI("absent", "absent", "a" * 64)

    def plan(self, **overrides):
        options = dict(current=self.current, reviewed=self.current, inventories=self.inventories,
                       builds=self.builds, readiness=self.readiness, database_ready=True, optional=self.optional)
        return update.plan(**(options | overrides))

    def test_empty_plan_is_never_allowed(self):
        self.assertFalse(update.Plan((), (), ()).allowed)

    def test_no_change_keeps_all_services(self):
        result = self.plan()
        self.assertTrue(result.allowed)
        self.assertEqual([d.action for d in result.decisions], [identity.Action.KEEP] * 4)

    def test_only_affected_service_builds_or_reuses_candidate(self):
        self.builds["frontend"] = replace(self.builds["frontend"], digest="e" * 64)
        result = self.plan()
        self.assertTrue(result.allowed)
        self.assertEqual([d.action for d in result.decisions], [identity.Action.KEEP] * 3 + [identity.Action.BUILD_RECREATE])
        self.inventories["frontend"] = replace(self.inventories["frontend"],
                                               tagged_image=identity.Image(NEW, PLATFORM, "e" * 64))
        self.assertEqual(self.plan().decisions[-1].action, identity.Action.RECREATE)

    def test_initial_legacy_images_require_all_builds_after_review(self):
        for service, inv in self.inventories.items():
            legacy = replace(inv.running_image, fingerprint=None)
            self.inventories[service] = replace(inv, running_image=legacy, tagged_image=legacy)
        self.assertEqual([d.action for d in self.plan().decisions], [identity.Action.BUILD_RECREATE] * 4)

    def test_unknown_changed_baseline_database_or_readiness_blocks_entire_plan(self):
        for overrides in ({"reviewed": None}, {"reviewed": replace(self.current, daemon="0" * 64)},
                          {"database_ready": False}, {"readiness": self.readiness | {"frontend": False}}):
            with self.subTest(overrides=overrides):
                result = self.plan(**overrides)
                self.assertFalse(result.allowed)
                self.assertTrue(result.blockers)
                self.assertTrue(all(d.action is identity.Action.BLOCK for d in result.decisions))

    def test_prisma_running_blocks_backend_update_but_stopped_warns(self):
        self.builds["backend"] = replace(self.builds["backend"], digest="e" * 64)
        active = replace(self.optional, prisma="running")
        self.assertFalse(self.plan(optional=active).allowed)
        stopped = self.plan(optional=replace(active, prisma="stopped"))
        self.assertTrue(stopped.allowed)
        self.assertEqual(len(stopped.notices), 1)

    def test_mismatched_build_inventory_or_incomplete_evidence_rejected(self):
        with self.assertRaises(update.PlanError):
            self.plan(inventories={})
        self.builds["backend"] = replace(self.builds["backend"], base_image_id=NEW)
        with self.assertRaises(update.PlanError):
            self.plan()
        self.builds["backend"] = replace(self.builds["backend"], base_image_id=BASE)
        inv = self.inventories["backend"]
        self.inventories["backend"] = replace(inv, container=replace(inv.container, id="f" * 64))
        with self.assertRaises(update.PlanError):
            self.plan()


    def review(self, **overrides):
        options = dict(current=self.current, reviewed=None, inventories=self.inventories,
                       builds=self.builds, readiness=self.readiness, database_ready=True, optional=self.optional)
        return update.initial_review(**(options | overrides))

    def test_initial_review_is_read_only_and_binds_build_inputs(self):
        with patch.object(update.baseline, "record_initial") as record:
            review = self.review()
            self.assertTrue(review.plan.allowed)
            self.assertFalse(review.recorded)
            self.assertEqual(review, self.review())
            self.builds["frontend"] = replace(self.builds["frontend"], digest="e" * 64)
            self.assertNotEqual(review.digest, self.review().digest)
            record.assert_not_called()

    def test_initial_review_rejects_existing_baseline_or_unsafe_runtime(self):
        for changes in ({"reviewed": self.current}, {"database_ready": False},
                        {"readiness": self.readiness | {"backend": False}}):
            with self.assertRaises(update.PlanError):
                self.review(**changes)

    def test_record_requires_exact_digest_and_never_overwrites(self):
        review = self.review()
        with tempfile.TemporaryDirectory() as work:
            state = Path(work)
            with self.assertRaises(update.PlanError):
                update.record_review(state, self.current, review, "0" * 64)
            self.assertEqual(list(state.iterdir()), [])
            self.assertTrue(update.record_review(state, self.current, review, review.digest).recorded)
            self.assertEqual(update.baseline.load(state), self.current)
            with self.assertRaises(update.baseline.BaselineError):
                update.record_review(state, self.current, review, review.digest)

    def test_record_cli_refuses_noninteractive_enrollment(self):
        with patch.object(update.sys.stdin, "isatty", return_value=False), \
                patch.object(update, "local_plan") as local, \
                redirect_stdout(io.StringIO()), redirect_stderr(io.StringIO()):
            self.assertEqual(update.main(["record-baseline", "--expect", "a" * 64]), 1)
            local.assert_not_called()

    def test_review_cli_does_not_record_and_prints_hypothetical_plan(self):
        review = self.review()
        with patch.object(update, "local_plan", return_value=review) as local, \
                redirect_stdout(io.StringIO()) as output:
            self.assertEqual(update.main(["review-baseline"]), 0)
        local.assert_called_once_with("review-baseline", None)
        self.assertIn(review.digest, output.getvalue())
        self.assertIn("Hypothetical plan only", output.getvalue())


class ReadOnlyLockTests(unittest.TestCase):
    def test_existing_locks_only_and_concurrency(self):
        with tempfile.TemporaryDirectory() as work:
            root = Path(work)
            startup, migration = root / "unified-startup.lock", root / "migration.sh"
            with self.assertRaises(update.PlanError):
                with update.planning_locks(root, migration):
                    self.fail("missing locks accepted")
            self.assertEqual(list(root.iterdir()), [])
            startup.touch(mode=0o600)
            startup.chmod(0o600)
            migration.write_text("#!/bin/sh\n")
            migration.chmod(0o644)
            before = [(p.stat().st_ino, p.read_bytes(), p.stat().st_mtime_ns) for p in (startup, migration)]
            with update.planning_locks(root, migration):
                with startup.open("rb") as lock:
                    with self.assertRaises(BlockingIOError):
                        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
                with self.assertRaises(update.PlanError):
                    with update.planning_locks(root, migration):
                        self.fail("concurrent planner accepted")
            self.assertEqual(before, [(p.stat().st_ino, p.read_bytes(), p.stat().st_mtime_ns) for p in (startup, migration)])

    def test_lock_fixtures_are_independent_of_umask(self):
        for mask in (0o002, 0o022, 0o077):
            with self.subTest(mask=oct(mask)):
                previous = os.umask(mask)
                try:
                    self.test_existing_locks_only_and_concurrency()
                finally:
                    os.umask(previous)

    def test_migration_permissions_and_specific_diagnostic(self):
        with tempfile.TemporaryDirectory() as work:
            root = Path(work)
            startup, migration = root / "unified-startup.lock", root / "migration.sh"
            startup.touch()
            startup.chmod(0o600)
            migration.touch()
            for mode in (0o600, 0o644, 0o755):
                with self.subTest(mode=oct(mode)):
                    migration.chmod(mode)
                    with update.planning_locks(root, migration):
                        pass
                    self.assertEqual(migration.stat().st_mode & 0o777, mode)
            for mode in (0o664, 0o775, 0o646, 0o757):
                with self.subTest(mode=oct(mode)):
                    migration.chmod(mode)
                    with self.assertRaisesRegex(update.PlanError, r"Migration lock .*" + f"{mode:04o}"):
                        with update.planning_locks(root, migration):
                            self.fail("writable migration lock accepted")
                    self.assertEqual(migration.stat().st_mode & 0o777, mode)

    def test_startup_permissions_remain_private(self):
        with tempfile.TemporaryDirectory() as work:
            root = Path(work)
            startup, migration = root / "unified-startup.lock", root / "migration.sh"
            startup.touch()
            migration.touch()
            migration.chmod(0o644)
            for mode in (0o640, 0o644, 0o660, 0o606):
                with self.subTest(mode=oct(mode)):
                    startup.chmod(mode)
                    with self.assertRaisesRegex(update.PlanError, "Unified startup lock:.*no group/other access"):
                        with update.planning_locks(root, migration):
                            self.fail("non-private startup lock accepted")

    def test_lock_rejects_symlink_and_hardlink(self):
        with tempfile.TemporaryDirectory() as work:
            root = Path(work)
            startup, migration = root / "unified-startup.lock", root / "migration.sh"
            startup.touch()
            startup.chmod(0o600)
            target = root / "other.sh"
            target.touch()
            target.chmod(0o644)
            migration.symlink_to(target)
            with self.assertRaisesRegex(update.PlanError, "Migration lock .*cannot safely open"):
                with update.planning_locks(root, migration):
                    self.fail("symlink accepted")
            migration.unlink()
            migration.hardlink_to(target)
            with self.assertRaisesRegex(update.PlanError, "Migration lock .*exactly one hardlink"):
                with update.planning_locks(root, migration):
                    self.fail("hardlink accepted")

    def test_lock_permission_drift_during_planning_blocks(self):
        with tempfile.TemporaryDirectory() as work:
            root = Path(work)
            startup, migration = root / "unified-startup.lock", root / "migration.sh"
            startup.touch()
            startup.chmod(0o600)
            migration.touch()
            migration.chmod(0o644)
            with self.assertRaisesRegex(update.PlanError, "Migration lock .*0664"):
                with update.planning_locks(root, migration):
                    migration.chmod(0o664)
            migration.chmod(0o644)
            with update.planning_locks(root, migration):
                pass

    def test_diagnostics_withhold_unexpected_error_output(self):
        def fail():
            print("PRIVATE OUTPUT")
            raise ValueError("SECRET DETAIL")

        with self.assertRaises(update.PlanError) as failure:
            update.step("Probe", fail)
        self.assertNotIn("SECRET", str(failure.exception))
        self.assertNotIn("PRIVATE", str(failure.exception))


if __name__ == "__main__":
    unittest.main()
