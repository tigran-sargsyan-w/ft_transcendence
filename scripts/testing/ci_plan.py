"""Derive the CI matrix and expected source suite inventory from the runner."""

import json
import re
import sys
from collections import Counter

from .suites import GROUPS, PROFILES, SUITES, select


_RESERVED = {"all", "quick", "live", "full"}
_IDENTIFIER = re.compile(r"[a-z][a-z0-9]*(?:-[a-z0-9]+)*")


class PlanError(ValueError):
    """The registered source suites cannot be partitioned safely for CI."""


def build_plan():
    """Return a deterministic JSON-compatible plan, or fail before scheduling CI."""
    if not SUITES or not GROUPS:
        raise PlanError("No source suites or component profiles registered")
    if len(set(GROUPS)) != len(GROUPS):
        raise PlanError("Duplicate component profiles")
    if any(not _IDENTIFIER.fullmatch(group) or group in _RESERVED
           for group in GROUPS):
        raise PlanError("Invalid or reserved component profile")
    if len(GROUPS) > 256:
        raise PlanError("CI matrix exceeds 256 jobs")
    if len(set(PROFILES)) != len(PROFILES) or set(PROFILES) != _RESERVED | set(GROUPS):
        raise PlanError("Profile registry does not match component groups")

    names = [suite.name for suite in SUITES]
    if any(not _IDENTIFIER.fullmatch(name) for name in names):
        raise PlanError("Invalid source suite name")
    if len(set(names)) != len(names):
        raise PlanError("Duplicate source suite names")
    if set(suite.group for suite in SUITES) != set(GROUPS):
        raise PlanError("Component groups do not match source suite registry")
    if tuple(select("all")) != tuple(SUITES):
        raise PlanError("Default source profile does not match suite registry")

    profiles = {}
    for group in GROUPS:
        expected = tuple(suite for suite in SUITES if suite.group == group)
        selected = tuple(select(group))
        if not selected or selected != expected:
            raise PlanError(f"Invalid source suite selection for {group}")
        profiles[group] = [suite.name for suite in selected]

    partition = Counter(name for suites in profiles.values() for name in suites)
    if partition != Counter(names):
        raise PlanError("CI profiles must execute every source suite exactly once")

    return {
        "schema": 1,
        "matrix": {"profile": list(GROUPS)},
        "profiles": profiles,
        "suite_count": len(names),
        "counted_suites": [suite.name for suite in SUITES if suite.counted],
    }


def main():
    try:
        plan = build_plan()
    except (PlanError, ValueError) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1
    print(json.dumps(plan, separators=(",", ":")))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
