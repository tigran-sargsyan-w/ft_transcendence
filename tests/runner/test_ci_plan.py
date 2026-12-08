"""CI matrix contract tests; no Docker, network or CI credentials required."""

import json
import subprocess
import sys
import unittest
from collections import Counter
from unittest.mock import patch

from scripts.testing import ci_plan
from scripts.testing.suites import GROUPS, PROFILES, SUITES, Suite, select


class CIPlanTests(unittest.TestCase):
    def test_matrix_partitions_all_source_suites(self):
        plan = ci_plan.build_plan()
        self.assertEqual(plan["schema"], 1)
        self.assertEqual(plan["matrix"], {"profile": list(GROUPS)})
        self.assertEqual(tuple(plan["profiles"]), GROUPS)
        self.assertEqual(plan["suite_count"], len(SUITES))
        self.assertEqual(plan["counted_suites"], [suite.name for suite in SUITES if suite.counted])
        expected = Counter(suite.name for suite in select("all"))
        actual = Counter(name for names in plan["profiles"].values() for name in names)
        self.assertEqual(actual, expected)
        self.assertTrue(all(count == 1 for count in actual.values()))
        self.assertTrue(set(GROUPS).isdisjoint({"all", "quick", "live", "full"}))
        for group, names in plan["profiles"].items():
            with self.subTest(group=group):
                self.assertEqual(names, [suite.name for suite in select(group)])

    def test_cli_emits_deterministic_machine_readable_plan(self):
        command = [sys.executable, "-m", "scripts.testing.ci_plan"]
        first = subprocess.check_output(command, text=True)
        second = subprocess.check_output(command, text=True)
        self.assertEqual(first, second)
        self.assertEqual(json.loads(first), ci_plan.build_plan())

    def test_empty_registry_fails(self):
        with patch.object(ci_plan, "SUITES", ()), self.assertRaises(ci_plan.PlanError):
            ci_plan.build_plan()

    def test_duplicate_suite_name_fails(self):
        with patch.object(ci_plan, "SUITES", (*SUITES, SUITES[0])):
            with self.assertRaisesRegex(ci_plan.PlanError, "Duplicate source suite"):
                ci_plan.build_plan()

    def test_duplicate_group_fails(self):
        with patch.object(ci_plan, "GROUPS", (*GROUPS, GROUPS[0])):
            with self.assertRaisesRegex(ci_plan.PlanError, "Duplicate component"):
                ci_plan.build_plan()

    def test_reserved_and_unsafe_groups_fail(self):
        for group in ("all", "quick", "live", "full", "bad group", "../bad", "-flag"):
            with self.subTest(group=group), patch.object(ci_plan, "GROUPS", (*GROUPS, group)):
                with self.assertRaisesRegex(ci_plan.PlanError, "Invalid or reserved"):
                    ci_plan.build_plan()

    def test_missing_group_fails(self):
        with patch.object(ci_plan, "GROUPS", GROUPS[:-1]), patch.object(
            ci_plan, "PROFILES", PROFILES[:-1]
        ):
            with self.assertRaisesRegex(ci_plan.PlanError, "groups do not match"):
                ci_plan.build_plan()

    def test_default_profile_drift_fails(self):
        def wrong_select(profile):
            return SUITES[:-1] if profile == "all" else select(profile)

        with patch.object(ci_plan, "select", side_effect=wrong_select):
            with self.assertRaisesRegex(ci_plan.PlanError, "Default source profile"):
                ci_plan.build_plan()

    def test_component_selection_drift_fails(self):
        def wrong_select(profile):
            return () if profile == GROUPS[0] else select(profile)

        with patch.object(ci_plan, "select", side_effect=wrong_select):
            with self.assertRaisesRegex(ci_plan.PlanError, "Invalid source suite selection"):
                ci_plan.build_plan()

    def test_new_component_enters_matrix_automatically(self):
        extra = Suite("new-suite", "new-component", "Synthetic test", counted=True)
        suites = (*SUITES, extra)
        groups = (*GROUPS, extra.group)

        def extended_select(profile):
            if profile == "all":
                return suites
            return tuple(suite for suite in suites if suite.group == profile)

        with patch.object(ci_plan, "SUITES", suites), patch.object(ci_plan, "GROUPS", groups), patch.object(
            ci_plan, "PROFILES", (*PROFILES, extra.group)
        ), patch.object(ci_plan, "select", side_effect=extended_select):
            plan = ci_plan.build_plan()
        self.assertEqual(plan["matrix"]["profile"], list(groups))
        self.assertEqual(plan["profiles"][extra.group], [extra.name])
        self.assertEqual(plan["suite_count"], len(suites))
        self.assertIn(extra.name, plan["counted_suites"])
