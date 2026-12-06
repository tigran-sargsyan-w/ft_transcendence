"""Offline identity and decision matrix tests."""
import unittest
from dataclasses import replace

import bootstrap_update_identity as update


SERVICE = "frontend"
OLD = "sha256:" + "a" * 64
NEW = "sha256:" + "b" * 64
DESIRED = "c" * 64
STALE = "d" * 64
PLATFORM = "linux/amd64"


def image(id=OLD, fingerprint=STALE):
    return update.Image(id, PLATFORM, fingerprint)


def image_inspect(labels=None):
    return {"Id": OLD, "Os": "linux", "Architecture": "amd64", "Config": {"Labels": labels}}


class ImageIdentityTests(unittest.TestCase):
    def test_legacy_and_complete_metadata(self):
        self.assertEqual(update.inspect_image(image_inspect(), SERVICE), image(fingerprint=None))
        labels = {update.PREFIX + "schema": "1", update.PREFIX + "service": SERVICE,
                  update.PREFIX + "fingerprint": DESIRED, "unrelated": "value"}
        self.assertEqual(update.inspect_image(image_inspect(labels), SERVICE), image(fingerprint=DESIRED))

    def test_invalid_metadata_is_not_legacy(self):
        valid = {update.PREFIX + "schema": "1", update.PREFIX + "service": SERVICE,
                 update.PREFIX + "fingerprint": DESIRED}
        for labels in ({update.PREFIX + "schema": "1"},
                       valid | {update.PREFIX + "schema": "2"},
                       valid | {update.PREFIX + "service": "backend"},
                       valid | {update.PREFIX + "fingerprint": "invalid"},
                       valid | {update.PREFIX + "unexpected": "value"}):
            with self.subTest(labels=labels), self.assertRaises(update.IdentityError):
                update.inspect_image(image_inspect(labels), SERVICE)

    def test_image_id_and_platform_are_validated(self):
        for changes in ({"Id": "latest"}, {"Os": "windows"}, {"Architecture": "386"}, {"Config": None}):
            with self.subTest(changes=changes), self.assertRaises(update.IdentityError):
                update.inspect_image(image_inspect() | changes, SERVICE)
        with self.assertRaises(update.IdentityError):
            update.inspect_image(image_inspect(), "postgres")

    def test_container_inspection_checks_immutable_id_and_state(self):
        state = {"Running": True, "Status": "running", "Paused": False, "Restarting": False,
                 "Dead": False, "OOMKilled": False}
        item = {"Id": "e" * 64, "Image": OLD, "Name": "/transcendence-app-dev-frontend-1",
                "Config": {"Image": update.canonical_image(SERVICE)}, "State": state}
        self.assertEqual(update.inspect_container(item, SERVICE), update.Container("e" * 64, OLD, True, "none"))
        for changes in ({"Image": "latest"}, {"Name": "/foreign"},
                        {"State": state | {"Paused": True}}, {"State": state | {"Status": "exited"}},
                        {"State": state | {"Health": {"Status": "unknown"}}}):
            with self.subTest(changes=changes), self.assertRaises(update.IdentityError):
                update.inspect_container(item | changes, SERVICE)


class UpdateDecisionTests(unittest.TestCase):
    def setUp(self):
        self.container = update.Container("e" * 64, OLD, True, "healthy")

    def decide(self, **overrides):
        options = dict(desired=DESIRED, platform=PLATFORM, container=self.container,
                       running_image=image(), tagged_image=image(), drift=update.Drift.MATCH, ready=True)
        return update.decide(SERVICE, **(options | overrides))

    def test_keep_only_if_immutable_ids_agree(self):
        desired = image(fingerprint=DESIRED)
        self.assertEqual(self.decide(running_image=desired, tagged_image=desired).action, update.Action.KEEP)
        for tagged in (None, image(NEW, DESIRED), image(NEW, STALE)):
            self.assertEqual(self.decide(running_image=desired, tagged_image=tagged).action, update.Action.BLOCK)

    def test_already_built_desired_image_recreates_without_build(self):
        result = self.decide(tagged_image=image(NEW, DESIRED))
        self.assertEqual((result.action, result.old_image, result.desired_image),
                         (update.Action.RECREATE, OLD, NEW))

    def test_changed_and_legacy_images_require_build(self):
        self.assertEqual(self.decide().action, update.Action.BUILD_RECREATE)
        self.assertEqual(self.decide(running_image=image(fingerprint=None), tagged_image=None).action,
                         update.Action.BUILD_RECREATE)

    def test_drift_and_missing_runtime_block(self):
        for overrides in ({"drift": update.Drift.UNKNOWN}, {"drift": update.Drift.CHANGED},
                          {"container": None}, {"running_image": None}, {"running_image": image(NEW)}):
            with self.subTest(overrides=overrides):
                self.assertEqual(self.decide(**overrides).action, update.Action.BLOCK)

    def test_recovery_and_unhealthy_runtime_block(self):
        for overrides in ({"ready": False}, {"ready": None},
                          {"container": replace(self.container, running=False)},
                          {"container": replace(self.container, health="starting")},
                          {"container": replace(self.container, health="unhealthy")}):
            with self.subTest(overrides=overrides):
                self.assertEqual(self.decide(**overrides).action, update.Action.BLOCK)

    def test_platform_and_inconsistent_inventory_block(self):
        for overrides in ({"tagged_image": replace(image(), platform="linux/arm64")},
                          {"tagged_image": image(OLD, DESIRED)}):
            self.assertEqual(self.decide(**overrides).action, update.Action.BLOCK)


if __name__ == "__main__":
    unittest.main()
