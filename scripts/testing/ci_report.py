"""Publish safe per-profile reports and validate a complete CI matrix."""

import argparse
from datetime import datetime, timedelta
import json
import math
from pathlib import Path
import re
import sys

from .ci_plan import PlanError, build_plan
from .suites import PLATFORM_EXCLUSION


COUNT_KEYS = ("total", "passed", "failed", "skipped")
MATRIX_RESULTS = ("success", "failure", "cancelled", "skipped")
MAX_REPORT_BYTES = 4 * 1024 * 1024


class CIReportError(ValueError):
    """The report cannot be trusted as a regression result."""


def require(condition, message):
    if not condition:
        raise CIReportError(message)


def identifier(value, length):
    return isinstance(value, str) and re.fullmatch(r"[a-f0-9]+", value) is not None and len(value) == length


def integer(value):
    return type(value) is int and value >= 0


def duration(value):
    return type(value) in (int, float) and 0 <= value <= sys.float_info.max and math.isfinite(value)


def timestamp(value):
    require(isinstance(value, str), "Missing or invalid timestamp")
    try:
        result = datetime.fromisoformat(value)
    except ValueError:
        raise CIReportError("Invalid timestamp") from None
    require(result.utcoffset() == timedelta(0), "Timestamp must use UTC")
    return result


def validate_counts(value, *, nonempty=False):
    require(isinstance(value, dict) and set(value) == set(COUNT_KEYS), "Invalid test count fields")
    require(all(integer(value[key]) for key in COUNT_KEYS), "Invalid test count values")
    require(value["total"] == sum(value[key] for key in COUNT_KEYS[1:]), "Inconsistent test counts")
    require(not nonempty or value["total"] > 0, "Empty test discovery")
    return {key: value[key] for key in COUNT_KEYS}


def sum_counts(results):
    return {key: sum(result["counts"][key] for result in results if result["counts"] is not None)
            for key in COUNT_KEYS}


def normalize_report(report, profile, expected_head, plan):
    """Validate the runner's report and allowlist artifact fields (never copy raw logs)."""
    require(profile in plan["profiles"], "Unknown component profile")
    require(identifier(expected_head, 40), "Invalid expected source HEAD")
    require(isinstance(report, dict) and type(report.get("schema")) is int
            and report["schema"] == 1, "Unsupported report schema")
    require(report.get("profile") == profile, "Report profile mismatch")
    require(identifier(report.get("run_id"), 32), "Invalid run ID")
    require(report.get("status") in ("passed", "failed", "interrupted"), "Run not finalized")
    provenance = report.get("provenance")
    require(isinstance(provenance, dict) and provenance.get("head") == expected_head,
            "Source HEAD mismatch or unavailable")
    require(identifier(provenance.get("source_sha256"), 64), "Missing or invalid source snapshot hash")
    require(report.get("live_deployed_revision_verified") is False, "Unexpected live revision claim")
    exclusions = [PLATFORM_EXCLUSION] if profile == "infra" else []
    require(report.get("platform_exclusions") == exclusions, "Unexpected platform exclusions")
    started = timestamp(report.get("started_at"))
    finished = timestamp(report.get("finished_at"))
    require(finished >= started, "Report finishes before it starts")
    cleanup = report.get("cleanup_errors")
    require(isinstance(cleanup, list) and all(isinstance(item, str) for item in cleanup),
            "Invalid cleanup status")
    rows = report.get("results")
    require(isinstance(rows, list) and all(isinstance(row, dict) for row in rows), "Invalid suite results")
    require([row.get("name") for row in rows] == plan["profiles"][profile],
            "Missing, duplicate, unexpected or out-of-order suites")
    results = []
    for row in rows:
        status = row.get("status")
        require(status in ("PASS", "FAIL", "NOT RUN"), "Invalid suite status")
        seconds = row.get("seconds")
        counts = row.get("counts")
        if status == "NOT RUN":
            require(seconds is None and counts is None, "Unexecuted suite contains execution metrics")
        else:
            require(duration(seconds), "Invalid suite duration")
        counted_suite = row["name"] in plan["counted_suites"]
        require(counts is None or counted_suite, "Unexpected counts for non-counted suite")
        if counts is not None:
            counts = validate_counts(counts, nonempty=True)
        if status == "PASS":
            require(not counted_suite or counts is not None, "Missing counts for counted suite")
            require(row.get("error") is None, "Passed suite contains an error")
            require(counts is None or not (counts["failed"] or counts["skipped"]),
                    "Passed suite contains failures or skips")
        results.append({"name": row["name"], "status": status, "seconds": seconds, "counts": counts})

    totals = validate_counts(report.get("counted_tests"))
    require(totals == sum_counts(results), "Aggregate test counts do not match suite counts")
    counted = report.get("suites_with_counts")
    require(integer(counted) and counted == sum(row["counts"] is not None for row in results),
            "Invalid number of counted suites")
    passed = all(row["status"] == "PASS" for row in results) and not cleanup
    require((report["status"] == "passed") == passed, "Inconsistent run status")
    return {
        "schema": 1,
        "profile": profile,
        "run_id": report["run_id"],
        "status": report["status"],
        "provenance": {"head": expected_head, "source_sha256": provenance["source_sha256"]},
        "started_at": started.isoformat(),
        "finished_at": finished.isoformat(),
        "live_deployed_revision_verified": False,
        "platform_exclusions": exclusions,
        "cleanup_errors": ["Cleanup error"] * len(cleanup),
        "results": results,
        "counted_tests": totals,
        "suites_with_counts": counted,
    }


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        require(key not in result, "Duplicate JSON object key")
        result[key] = value
    return result


def invalid_constant(_value):
    raise CIReportError("Non-finite JSON number")


def read_report(path):
    require(not path.is_symlink() and path.is_file(), "Missing or unsafe report file")
    require(path.stat().st_size <= MAX_REPORT_BYTES, "Report exceeds size limit")
    try:
        return json.loads(path.read_text(encoding="utf-8"), object_pairs_hook=unique_object,
                          parse_constant=invalid_constant)
    except (ValueError, RecursionError) as exc:
        if isinstance(exc, CIReportError):
            raise
        raise CIReportError("Invalid report JSON") from None


def collect(reports, profile, head, plan):
    """Each hosted matrix job starts with an empty report root; ambiguity is a failure."""
    require(reports.is_dir() and not reports.is_symlink(), "Missing or unsafe local report directory")
    runs = [path for path in reports.iterdir() if path.name.startswith("run-")]
    require(len(runs) == 1 and runs[0].is_dir() and not runs[0].is_symlink(),
            "Expected exactly one local run directory")
    return normalize_report(read_report(runs[0] / "report.json"), profile, head, plan)


def aggregate(reports, head, matrix_result, plan):
    """Require every profile exactly once, the same source, and a successful matrix job."""
    require(identifier(head, 40), "Invalid expected source HEAD")
    require(matrix_result in MATRIX_RESULTS, "Invalid matrix job result")
    errors = []
    expected = {f"ci-report-{profile}" for profile in plan["profiles"]}
    if matrix_result != "success":
        errors.append("Matrix job did not succeed")
    if reports.is_symlink() or not reports.is_dir():
        errors.append("Missing or unsafe artifact directory")
    elif {path.name for path in reports.iterdir()} - expected:
        errors.append("Unexpected artifact entries")
    valid = {}
    hashes = set()
    run_ids = set()
    for profile in plan["profiles"]:
        folder = reports / f"ci-report-{profile}"
        try:
            require(not reports.is_symlink() and folder.is_dir() and not folder.is_symlink(),
                    "Missing or unsafe profile artifact")
            require({path.name for path in folder.iterdir()} == {"report.json"},
                    "Expected exactly one report in profile artifact")
            raw = read_report(folder / "report.json")
            report = normalize_report(raw, profile, head, plan)
            require(raw == report, "Artifact is not a normalized CI report")
            require(report["run_id"] not in run_ids, "Duplicate run ID")
            run_ids.add(report["run_id"])
            hashes.add(report["provenance"]["source_sha256"])
            valid[profile] = report
            if report["status"] != "passed":
                errors.append(f"{profile}: regression did not pass")
        except CIReportError as exc:
            errors.append(f"{profile}: {exc}")
        except OSError:
            errors.append(f"{profile}: could not read report")
    if len(hashes) != 1:
        errors.append("Profile source snapshot hashes do not agree")
    rows = [row for report in valid.values() for row in report["results"]]
    require(len(rows) <= plan["suite_count"], "Unexpected aggregate suite count")
    return {
        "schema": 1,
        "status": "failed" if errors else "passed",
        "head": head,
        "matrix_result": matrix_result,
        "source_sha256": next(iter(hashes)) if len(hashes) == 1 else None,
        "expected_profiles": len(plan["profiles"]),
        "received_profiles": len(valid),
        "expected_suites": plan["suite_count"],
        "received_suites": len(rows),
        "passed_suites": sum(row["status"] == "PASS" for row in rows),
        "counted_tests": sum_counts(rows),
        "suites_with_counts": sum(row["counts"] is not None for row in rows),
        "profiles": valid,
        "errors": errors,
    }


def markdown_summary(summary):
    lines = ["## Unified CI regression", "", f"**{summary['status'].upper()}** — "
             f"{summary['passed_suites']}/{summary['expected_suites']} suites; "
             f"{summary['received_profiles']}/{summary['expected_profiles']} valid profile reports.", "",
             "| Profile | Status | Suites passed | Counted tests passed | Duration (s) |",
             "| --- | --- | ---: | ---: | ---: |"]
    for profile in build_plan()["profiles"]:
        report = summary["profiles"].get(profile)
        if report is None:
            lines.append(f"| {profile} | MISSING/INVALID | — | — | — |")
            continue
        rows = report["results"]
        totals = report["counted_tests"]
        counts = f"{totals['passed']}/{totals['total']}" if report["suites_with_counts"] else "—"
        elapsed = (timestamp(report["finished_at"]) - timestamp(report["started_at"])).total_seconds()
        lines.append(f"| {profile} | {report['status'].upper()} | "
                     f"{sum(row['status'] == 'PASS' for row in rows)}/{len(rows)} | {counts} | {elapsed:.1f} |")
    totals = summary["counted_tests"]
    if summary["suites_with_counts"]:
        lines.extend(["", f"Counted tests in valid reports: **{totals['passed']}/{totals['total']} passed**; "
                      f"{totals['failed']} failed, {totals['skipped']} skipped."])
    if summary["errors"]:
        lines.extend(["", "### Gate failures", "", *(f"- {error}" for error in summary["errors"])])
    return "\n".join(lines) + "\n"


def write_json(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=2, allow_nan=False) + "\n", encoding="utf-8")


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    for name in ("collect", "aggregate"):
        command = commands.add_parser(name)
        command.add_argument("--reports", type=Path, required=True)
        command.add_argument("--head", required=True)
        command.add_argument("--output", type=Path, required=True)
        if name == "collect":
            command.add_argument("--profile", required=True)
        else:
            command.add_argument("--matrix-result", choices=MATRIX_RESULTS, required=True)
            command.add_argument("--summary", type=Path)
    args = parser.parse_args(argv)
    try:
        plan = build_plan()
        if args.command == "collect":
            report = collect(args.reports, args.profile, args.head, plan)
            write_json(args.output, report)
            print(f"Collected CI report: {report['profile']} ({report['status']})")
            # Collection success does not override the test step's exit status.
            return 0
        summary = aggregate(args.reports, args.head, args.matrix_result, plan)
        write_json(args.output, summary)
        markdown = markdown_summary(summary)
        if args.summary:
            with args.summary.open("a", encoding="utf-8") as stream:
                stream.write(markdown)
        print(markdown, end="")
        return 0 if summary["status"] == "passed" else 1
    except (CIReportError, PlanError) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
    except (OSError, ValueError, RecursionError):
        print("ERROR: Cannot read or write CI report", file=sys.stderr)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
