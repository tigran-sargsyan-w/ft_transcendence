"""Small, strict parsers for the current test frameworks' summaries."""
import re


class ReportError(RuntimeError):
    pass


def counts(kind, output):
    if kind == "unittest":
        # Native unittest counts failure events, not distinct test methods.
        # Only the structured MethodRunner summary supplies exact counts.
        markers = re.findall(r"^FT_UNITTEST_COUNTS ([^\n]*)$", output, re.M)
        if len(markers) != 1:
            raise ReportError("Missing or ambiguous unittest method summary")
        match = re.fullmatch(r"total=(\d+) passed=(\d+) failed=(\d+) skipped=(\d+)",
                             markers[0])
        if not match or not output.rstrip().endswith("FT_UNITTEST_COUNTS " + markers[0]):
            raise ReportError("Unavailable or invalid unittest method counts")
        result = dict(zip(("total", "passed", "failed", "skipped"), map(int, match.groups())))
    elif kind == "node":
        fields = dict(re.findall(r"^# (tests|pass|fail|cancelled|skipped|todo) (\d+)\s*$", output, re.M))
        if fields.keys() != {"tests", "pass", "fail", "cancelled", "skipped", "todo"}:
            raise ReportError("Incomplete Node test summary")
        result = {"total": int(fields["tests"]), "passed": int(fields["pass"]),
                  "failed": int(fields["fail"]) + int(fields["cancelled"]),
                  "skipped": int(fields["skipped"]) + int(fields["todo"])}
    elif kind == "vitest":
        found = re.findall(r"^\s*Tests\s+([^\n]+)", output, re.M)
        if len(found) != 1:
            raise ReportError("Missing or ambiguous Vitest test count")
        line = found[0]
        total = re.search(r"\((\d+)\)\s*$", line)
        fields = {k: int(v) for v, k in re.findall(r"(\d+) (passed|failed|skipped|todo)", line)}
        if not total or not fields:
            raise ReportError("Unrecognized Vitest test summary")
        result = {"total": int(total[1]), "passed": fields.get("passed", 0),
                  "failed": fields.get("failed", 0), "skipped": fields.get("skipped", 0) + fields.get("todo", 0)}
    elif kind == "pytest":
        found = re.findall(r"^([^\n]+) in [\d.]+s(?: \([^\n]+\))?\s*$", output, re.M)
        candidates = [s for s in found if re.search(r"\d+ (?:passed|failed|error|skipped|xfailed|xpassed|deselected)", s)]
        if len(candidates) != 1:
            raise ReportError("Missing or ambiguous pytest summary")
        fields = {k: int(v) for v, k in re.findall(r"(\d+) (passed|failed|errors?|skipped|xfailed|xpassed|deselected)", candidates[0])}
        failed = fields.get("failed", 0) + fields.get("error", 0) + fields.get("errors", 0) + fields.get("xpassed", 0)
        skipped = fields.get("skipped", 0) + fields.get("xfailed", 0) + fields.get("deselected", 0)
        passed = fields.get("passed", 0)
        result = {"total": passed + failed + skipped, "passed": passed, "failed": failed, "skipped": skipped}
    else:
        raise ReportError("Unknown test framework")
    if result["total"] <= 0 or min(result.values()) < 0 or result["total"] != result["passed"] + result["failed"] + result["skipped"]:
        raise ReportError("Empty or inconsistent test results")
    return result
