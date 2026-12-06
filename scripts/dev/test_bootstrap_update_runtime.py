"""Offline effective model, public bind and runtime security evidence tests."""
from copy import deepcopy
import hashlib
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import bootstrap_update_identity as identity
import bootstrap_update_runtime as update


class RuntimeConfigurationTests(unittest.TestCase):
    def setUp(self):
        work = tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.root = Path(work.name)
        self.tls = self.root / "external-tls"
        self.models = {}
        for project, (_, services) in update.PROJECTS.items():
            model = {"name": project, "services": {}, "networks": {"default": {"driver": "bridge"}}}
            for service in services:
                public = update.PUBLIC.get((project, service), {})
                opaque = update.opaque_sources(self.root, self.tls, project, service)
                for source in public.values():
                    path = self.root / source
                    if source in update.DIRECTORIES:
                        path.mkdir(parents=True, exist_ok=True)
                    else:
                        path.parent.mkdir(parents=True, exist_ok=True)
                        path.write_text("public configuration\n")
                binds = {target: str(self.root / source) for target, source in public.items()} | opaque
                model["services"][service] = {"volumes": [
                    {"type": "bind", "source": source, "target": target, "read_only": True}
                    for target, source in binds.items()]}
            self.models[project] = model
        self.schema = self.root / "backend/prisma/schema.prisma"
        self.schema.write_text("model User {}\n")
        self.rules = self.root / "infra/monitoring/prometheus/rules"
        self.rules.mkdir()
        (self.rules / "demo.yml").write_text("groups: []\n")

    def capture(self, project=update.APP):
        return update.desired_project(self.root, self.models[project], tls=self.tls)

    def service(self, evidence, name):
        return next(item for item in evidence.services if item.service == name)

    def test_core_projects_are_deterministic_without_reading_opaque_mounts(self):
        for project in update.PROJECTS:
            evidence = self.capture(project)
            self.assertEqual(evidence, self.capture(project))
            self.assertEqual(len(evidence.services), len(update.PROJECTS[project][1]))
        self.assertFalse(self.tls.exists())
        self.assertFalse((self.root / "infra/nginx/certs").exists())
        self.assertEqual(self.service(self.capture(), "nginx").opaque_mounts, ("/etc/nginx/certs",))

    def test_effective_compose_and_topology_changes(self):
        before = self.capture()
        self.models[update.APP]["services"]["backend"]["read_only"] = False
        after = self.capture()
        self.assertNotEqual(before.model_digest, after.model_digest)
        self.assertNotEqual(self.service(before, "backend").model_digest, self.service(after, "backend").model_digest)
        self.models[update.APP]["networks"]["default"]["internal"] = True
        self.assertNotEqual(after.model_digest, self.capture().model_digest)

    def test_schema_change_addition_deletion_and_mode_are_detected(self):
        before = self.capture()
        self.schema.write_text("model User { id Int }\n")
        self.assertNotEqual(self.service(before, "backend").public_bind_digest,
                            self.service(self.capture(), "backend").public_bind_digest)
        self.schema.write_text("model User {}\n")
        self.assertEqual(before, self.capture())
        self.schema.chmod(0o600)
        self.assertNotEqual(before, self.capture())
        self.schema.chmod(0o644)
        before = self.capture()
        added = self.rules / "new.yml"
        added.write_text("groups: []\n")
        self.assertNotEqual(before, self.capture())
        added.unlink()
        self.assertEqual(before, self.capture())
        (self.rules / "demo.yml").unlink()
        self.assertNotEqual(before, self.capture())

    def test_unknown_bind_source_and_writable_bind_block(self):
        mount = self.models[update.APP]["services"]["backend"]["volumes"][0]
        for change in ({"source": str(self.root / "private")}, {"read_only": False}):
            original = deepcopy(mount)
            mount.update(change)
            with self.assertRaises(update.RuntimeConfigurationError):
                self.capture()
            mount.clear()
            mount.update(original)

    def test_symlink_hardlink_and_hidden_files_block(self):
        link = self.schema.with_name("migrations")
        link.symlink_to(self.rules, target_is_directory=True)
        with self.assertRaises(update.RuntimeConfigurationError):
            self.capture()
        link.unlink()
        duplicate = self.rules / "duplicate.yml"
        duplicate.hardlink_to(self.schema)
        with self.assertRaises(update.RuntimeConfigurationError):
            self.capture()
        duplicate.unlink()
        hidden = self.rules / ".env.yml"
        hidden.write_text("not a public configuration")
        with self.assertRaises(update.RuntimeConfigurationError):
            self.capture()

    def test_missing_and_unknown_configuration_files_block(self):
        self.schema.unlink()
        # A missing leaf changes the digest; a missing mount root is unsafe.
        self.assertIsNotNone(self.capture())
        (self.root / "backend/prisma").rmdir()
        with self.assertRaises(update.RuntimeConfigurationError):
            self.capture()
        (self.root / "backend/prisma").mkdir()
        (self.root / "backend/prisma/private.txt").write_text("not reviewed")
        with self.assertRaises(update.RuntimeConfigurationError):
            self.capture()

    def test_unreviewed_environment_and_secret_inputs_block(self):
        service = self.models[update.APP]["services"]["backend"]
        for change in ({"environment": {"DATABASE_URL": "private"}}, {"env_file": [".env"]},
                       {"secrets": ["private"]}, {"configs": ["unknown"]}):
            with patch.dict(service, change):
                with self.assertRaises(update.RuntimeConfigurationError):
                    self.capture()

    def test_unreviewed_compose_source_is_rejected_before_resolution(self):
        manifest = self.root / "compose.yml"
        reviewed = b"services: {}\n"
        manifest.write_bytes(reviewed)
        with patch.dict(update.REVIEWED_MANIFESTS, {update.APP: hashlib.sha256(reviewed).hexdigest()}):
            update.verify_manifest(self.root, update.APP)
            manifest.write_bytes(reviewed + b"# changed\n")
            with self.assertRaisesRegex(update.RuntimeConfigurationError, "reviewed contract"):
                update.verify_manifest(self.root, update.APP)
            manifest.unlink()
            manifest.symlink_to(self.schema)
            with self.assertRaises(update.RuntimeConfigurationError):
                update.verify_manifest(self.root, update.APP)

    def test_no_automatic_legacy_baseline_adoption(self):
        evidence = self.capture()
        self.assertIs(update.compare_desired(evidence, None), identity.Drift.UNKNOWN)
        self.assertIs(update.compare_desired(evidence, evidence), identity.Drift.MATCH)
        self.schema.write_text("changed\n")
        self.assertIs(update.compare_desired(self.capture(), evidence), identity.Drift.CHANGED)


class SecurityEvidenceTests(unittest.TestCase):
    def setUp(self):
        self.item = {"HostConfig": {"Privileged": False, "ReadonlyRootfs": True, "CapAdd": None,
                                    "CapDrop": ["ALL"], "SecurityOpt": ["no-new-privileges:true"],
                                    "PortBindings": {}},
                     "Config": {"User": "10001:20000", "WorkingDir": "/app"}, "Mounts": [],
                     "NetworkSettings": {"Networks": {"default": {"NetworkID": "network", "IPAddress": "1"}}}}

    def test_security_and_network_identity_changes(self):
        before = update.security_digest(self.item)
        for field, value in (("Privileged", True), ("CapDrop", []), ("ReadonlyRootfs", False),
                             ("PortBindings", {"80/tcp": [{"HostPort": "80"}]})):
            with patch.dict(self.item["HostConfig"], {field: value}):
                self.assertNotEqual(before, update.security_digest(self.item))
        self.item["NetworkSettings"]["Networks"]["default"]["NetworkID"] = "other"
        self.assertNotEqual(before, update.security_digest(self.item))

    def test_volatile_ip_and_raw_environment_are_not_in_evidence(self):
        before = update.security_digest(self.item)
        self.item["NetworkSettings"]["Networks"]["default"]["IPAddress"] = "2"
        self.item["Config"]["Env"] = ["SECRET=never hashed"]
        self.assertEqual(before, update.security_digest(self.item))

    def test_missing_security_metadata_is_not_valid(self):
        del self.item["HostConfig"]["Privileged"]
        with self.assertRaises(update.RuntimeConfigurationError):
            update.security_digest(self.item)


if __name__ == "__main__":
    unittest.main()
