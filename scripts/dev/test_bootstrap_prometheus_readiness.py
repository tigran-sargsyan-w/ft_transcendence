"""Offline readiness protocol, deadline and failure classification tests."""
import contextlib
import io
import json
import shutil
import signal
import subprocess
import sys
import time
import unittest
from unittest.mock import patch

import bootstrap_prometheus as prometheus
import bootstrap_prometheus_policy as policy


class Clock:
    def __init__(self):
        self.now = 100.0
        self.sleeps = []

    def monotonic(self):
        return self.now

    def sleep(self, duration):
        self.sleeps.append(duration)
        self.now += duration


class ReadinessPolicyTests(unittest.TestCase):
    def exercise(self, outcomes, duration=0, *, allow_pending_collector=False):
        clock = Clock()
        results = iter(outcomes)
        deadlines = []

        def worker(deadline):
            deadlines.append(deadline)
            clock.now += duration
            return next(results)

        with patch.object(prometheus.time, "monotonic", clock.monotonic), \
             patch.object(prometheus.time, "sleep", clock.sleep), \
             patch.object(prometheus, "run_attempt", side_effect=worker), \
             contextlib.redirect_stdout(io.StringIO()) as output:
            try:
                prometheus.check_ready(
                    allow_pending_collector=allow_pending_collector
                )
                error = None
            except prometheus.PrometheusBootstrapError as exc:
                error = str(exc)
        return error, clock, deadlines, output.getvalue()

    def test_healthy_fast_path_no_sleep(self):
        error, clock, deadlines, output = self.exercise([0])
        self.assertIsNone(error)
        self.assertEqual(deadlines, [160.0])
        self.assertEqual(clock.sleeps, [])
        self.assertEqual(output, "")

    def test_transient_failure_recovers_without_resetting_budget(self):
        code = policy.REASON_CODES["COLLECTOR_SCRAPE_PENDING"]
        error, clock, deadlines, output = self.exercise([code, code, 0], 2)
        self.assertIsNone(error)
        self.assertEqual(deadlines, [160.0] * 3)
        self.assertEqual(clock.sleeps, [3, 3])
        self.assertIn("COLLECTOR_SCRAPE_PENDING", output)
        self.assertIn("PASS: Prometheus HTTP readiness retry", output)

    def test_initial_discovery_recovers(self):
        code = policy.REASON_CODES["COLLECTOR_TARGET_MISSING"]
        error, clock, deadlines, output = self.exercise(
            [code, 0], allow_pending_collector=True
        )
        self.assertIsNone(error)
        self.assertEqual(clock.sleeps, [3])
        self.assertEqual(deadlines, [160.0, 160.0])
        self.assertIn("COLLECTOR_TARGET_MISSING", output)

    def test_initial_discovery_exhausts_deadline(self):
        code = policy.REASON_CODES["COLLECTOR_TARGET_MISSING"]
        error, clock, _, _ = self.exercise(
            [code, code], 28, allow_pending_collector=True
        )
        self.assertEqual(error, "READINESS_DEADLINE_EXCEEDED")
        self.assertEqual(clock.now, 160)

    def test_duplicate_target_remains_hard_during_startup(self):
        code = policy.REASON_CODES["COLLECTOR_TARGET_DUPLICATED"]
        error, clock, _, _ = self.exercise(
            [code], allow_pending_collector=True
        )
        self.assertEqual(error, "COLLECTOR_TARGET_DUPLICATED")
        self.assertEqual(clock.sleeps, [])

    def test_deadline_includes_child_execution_and_bounds_sleep(self):
        code = policy.REASON_CODES["METRIC_NOT_AVAILABLE"]
        error, clock, deadlines, output = self.exercise([code, code], 28)
        self.assertEqual(error, "READINESS_DEADLINE_EXCEEDED")
        self.assertEqual(clock.now, 160)
        self.assertEqual(clock.sleeps, [3, 1])
        self.assertEqual(deadlines, [160] * 2)
        self.assertIn("METRIC_NOT_AVAILABLE", output)

    def test_success_after_deadline_is_refused(self):
        error, clock, deadlines, _ = self.exercise([0], 61)
        self.assertEqual(error, "READINESS_DEADLINE_EXCEEDED")
        self.assertEqual(clock.sleeps, [])
        self.assertEqual(len(deadlines), 1)

    def test_all_hard_codes_fail_immediately(self):
        for reason, code in policy.REASON_CODES.items():
            if reason in policy.TRANSIENT_REASONS:
                continue
            with self.subTest(reason=reason):
                error, clock, deadlines, _ = self.exercise([code])
                self.assertEqual(error, reason)
                self.assertEqual(clock.sleeps, [])
                self.assertEqual(len(deadlines), 1)

    def test_unknown_worker_exit_fails_immediately(self):
        error, clock, deadlines, _ = self.exercise([125])
        self.assertEqual(error, "WORKER_EXEC_FAILED")
        self.assertEqual(clock.sleeps, [])
        self.assertEqual(len(deadlines), 1)

    def test_stopped_or_missing_is_lifecycle_result_not_retry(self):
        error, clock, deadlines, _ = self.exercise([policy.NOT_STARTED_EXIT])
        self.assertEqual(error, "NOT_STARTED")
        self.assertEqual(clock.sleeps, [])
        self.assertEqual(len(deadlines), 1)

    def test_disappearance_during_wait_is_hard_failure(self):
        code = policy.REASON_CODES["COLLECTOR_SCRAPE_DOWN"]
        error, clock, deadlines, _ = self.exercise([code, policy.NOT_STARTED_EXIT])
        self.assertEqual(error, "CONTAINER_STATE_INVALID")
        self.assertEqual(clock.sleeps, [3])
        self.assertEqual(len(deadlines), 2)

    def test_both_public_checks_use_shared_policy(self):
        with patch.object(prometheus, "check_ready") as ready, \
             contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(prometheus.main(["check"]), 0)
            self.assertEqual(prometheus.main(["check-ready"]), 0)
        self.assertEqual(ready.call_count, 2)

    def test_lifecycle_exit_is_internal_and_standalone_is_nonzero(self):
        with patch.object(prometheus, "check_ready",
                          side_effect=prometheus.PrometheusNotStartedError("NOT_STARTED")), \
             contextlib.redirect_stderr(io.StringIO()):
            self.assertEqual(prometheus.main(["check"]), 1)
            self.assertEqual(prometheus.main(["check-ready"]), policy.NOT_STARTED_EXIT)

    def test_worker_guard_failure_is_sanitized(self):
        with patch.object(prometheus, "check",
                          side_effect=prometheus.PrometheusBootstrapError(
                              "Unexpected Prometheus privileges or network")):
            self.assertEqual(prometheus.worker_exit(),
                             policy.REASON_CODES["TRUST_PRIVILEGES_OR_NETWORK_INVALID"])
        with patch.object(prometheus, "check", side_effect=RuntimeError("private payload")):
            self.assertEqual(prometheus.worker_exit(),
                             policy.REASON_CODES["TRUST_OR_DEPENDENCY_FAILED"])

    def test_worker_rejects_unclassified_transient_exception(self):
        with patch.object(prometheus, "check",
                          side_effect=prometheus.PrometheusReadinessError("unreviewed")):
            self.assertEqual(prometheus.worker_exit(),
                             policy.REASON_CODES["TRUST_OR_DEPENDENCY_FAILED"])

    def test_worker_uses_full_check(self):
        with patch.object(prometheus, "check") as check:
            self.assertEqual(prometheus.worker_exit(), 0)
            check.assert_called_once_with()

    def test_real_child_timeout_kills_process_group(self):
        original = subprocess.Popen
        children = []

        def slow_worker(_argv, **kwargs):
            child = original([sys.executable, "-c", "import time; time.sleep(30)"], **kwargs)
            children.append(child)
            return child

        with patch.object(prometheus.subprocess, "Popen", side_effect=slow_worker):
            started = time.monotonic()
            with self.assertRaisesRegex(prometheus.PrometheusBootstrapError,
                                        "READINESS_DEADLINE_EXCEEDED"):
                prometheus.run_attempt(started + 0.25)
            self.assertLess(time.monotonic() - started, 5)
        self.assertEqual(len(children), 1)
        self.assertEqual(children[0].returncode, -signal.SIGKILL)

    def test_controlled_delayed_worker_recovers_within_deadline(self):
        original = subprocess.Popen
        code = policy.REASON_CODES["COLLECTOR_SCRAPE_PENDING"]
        results = iter([code, 0])
        children = []

        def delayed_worker(_argv, **kwargs):
            child = original([sys.executable, "-c",
                              "import time, sys; time.sleep(0.05); sys.exit(int(sys.argv[1]))",
                              str(next(results))], **kwargs)
            children.append(child)
            return child

        with patch.object(prometheus.subprocess, "Popen", side_effect=delayed_worker), \
             patch.object(policy, "READINESS_BUDGET", 5), \
             patch.object(policy, "POLL_INTERVAL", 0.02), \
             contextlib.redirect_stdout(io.StringIO()) as output:
            prometheus.check_ready()
        self.assertEqual([child.returncode for child in children], [code, 0])
        self.assertIn("PASS: Prometheus HTTP readiness retry", output.getvalue())

    def test_controlled_persistent_worker_exhausts_deadline(self):
        original = subprocess.Popen
        code = policy.REASON_CODES["COLLECTOR_SCRAPE_DOWN"]

        def failed_worker(_argv, **kwargs):
            return original([sys.executable, "-c", "import sys; sys.exit(int(sys.argv[1]))",
                             str(code)], **kwargs)

        with patch.object(prometheus.subprocess, "Popen", side_effect=failed_worker), \
             patch.object(policy, "READINESS_BUDGET", 0.4), \
             patch.object(policy, "POLL_INTERVAL", 0.02), \
             contextlib.redirect_stdout(io.StringIO()):
            with self.assertRaisesRegex(prometheus.PrometheusBootstrapError,
                                        "READINESS_DEADLINE_EXCEEDED"):
                prometheus.check_ready()


class ProbeProtocolTests(unittest.TestCase):
    def probe(self, output, returncode=0):
        result = subprocess.CompletedProcess([], returncode, stdout=output)
        with patch.object(prometheus.subprocess, "run", return_value=result) as run:
            try:
                prometheus.probe_http()
                return None
            except prometheus.PrometheusBootstrapError as exc:
                return exc
            finally:
                args = run.call_args.args[0]
                self.assertEqual(args[:5], ["docker", "exec",
                                 f"{prometheus.pg.PROJECT}-backend-1", "node", "-e"])
                self.assertEqual(run.call_args.kwargs["stderr"], subprocess.DEVNULL)

    def test_ready_protocol(self):
        self.assertIsNone(self.probe(b"PROMETHEUS_PROBE:READY\n"))

    def test_exact_transient_reason_only(self):
        for reason in policy.TRANSIENT_REASONS:
            error = self.probe(("PROMETHEUS_PROBE:" + reason + "\n").encode())
            self.assertIsInstance(error, prometheus.PrometheusReadinessError)
            self.assertEqual(str(error), reason)

    def test_exact_hard_reason_only(self):
        for reason in policy.HARD_REASONS:
            error = self.probe(("PROMETHEUS_PROBE:" + reason + "\n").encode())
            self.assertNotIsInstance(error, prometheus.PrometheusReadinessError)
            self.assertEqual(str(error), reason)

    def test_unreviewed_output_never_relayed(self):
        error = self.probe(b"PROMETHEUS_PROBE:READY\nprivate payload\n")
        self.assertEqual(str(error), "PROBE_PROTOCOL_INVALID")
        self.assertEqual(str(self.probe(b"PROMETHEUS_PROBE:READY\n", 125)),
                         "PROBE_EXEC_FAILED")

    def test_docker_exec_timeout_is_not_classified_as_http_timeout(self):
        with patch.object(prometheus.subprocess, "run",
                          side_effect=subprocess.TimeoutExpired("private", 20)):
            with self.assertRaisesRegex(prometheus.PrometheusBootstrapError,
                                        "PROBE_EXEC_TIMEOUT") as caught:
                prometheus.probe_http()
        self.assertNotIsInstance(caught.exception, prometheus.PrometheusReadinessError)


# The actual JavaScript is executed against local fixture responses, never a
# network endpoint. CI has Node; minimal Docker-only hosts may skip this class.
@unittest.skipUnless(shutil.which("node"), "Node is unavailable on this host")
class HttpProbeTests(unittest.TestCase):
    def run_probe(self, target="up", sample="1", *, mode="normal"):
        fixtures = {
            "target": target, "sample": sample, "mode": mode,
        }
        prefix = "const fixture = " + json.dumps(fixtures) + ";\n" + r"""
const signals = new Set();
globalThis.fetch = async (url, options) => {
  if (signals.has(options.signal) || options.redirect !== 'error') {
    throw new Error('Invalid HTTP options');
  }
  signals.add(options.signal);
  const target = {
    labels: {job: 'collector'}, scrapeUrl: 'http://collector:3001/metrics',
    health: fixture.target,
  };
  let status = 200;
  let data;
  if (url.endsWith('/-/ready')) {
    if (fixture.mode === 'ready503') status = 503;
    if (fixture.mode === 'ready401') status = 401;
    if (fixture.mode === 'timeout') throw new DOMException('hidden', 'TimeoutError');
  } else if (url.endsWith('/api/v1/targets')) {
    let targets = [target];
    if (fixture.mode === 'missing') targets = [];
    if (fixture.mode === 'duplicate') targets.push(target);
    if (fixture.mode === 'malformed-targets') targets = null;
    if (fixture.mode === 'targets502') status = 502;
    data = {status: 'success', data: {activeTargets: targets}};
  } else {
    let samples = [{value: [12345, fixture.sample]}];
    if (fixture.mode === 'no-metric') samples = [];
    if (fixture.mode === 'duplicate-metric') samples.push(samples[0]);
    if (fixture.mode === 'metrics504') status = 504;
    data = {status: 'success', data: {resultType: 'vector', result: samples}};
  }
  return {status, ok: status === 200, body: null, json: async () => {
    if (fixture.mode === 'invalid-json') throw new SyntaxError('private payload');
    return data;
  }};
};
"""
        result = subprocess.run(["node", "-e", prefix + prometheus.HTTP_PROBE],
                                capture_output=True, timeout=5, check=True)
        return result.stdout.decode("ascii").strip().removeprefix("PROMETHEUS_PROBE:")

    def test_healthy_real_probe_uses_independent_signals(self):
        self.assertEqual(self.run_probe(sample="0"), "READY")
        self.assertEqual(self.run_probe(sample="1"), "READY")

    def test_http_classification(self):
        for mode, expected in [
            ("ready503", "READY_HTTP_UNAVAILABLE"), ("ready401", "READY_HTTP_INVALID"),
            ("targets502", "TARGETS_HTTP_UNAVAILABLE"), ("metrics504", "METRICS_HTTP_UNAVAILABLE"),
            ("timeout", "READY_HTTP_UNAVAILABLE"), ("invalid-json", "INVALID_TARGETS_RESPONSE"),
        ]:
            with self.subTest(mode=mode):
                self.assertEqual(self.run_probe(mode=mode), expected)

    def test_target_classification(self):
        for mode, expected in [
            ("missing", "COLLECTOR_TARGET_MISSING"),
            ("duplicate", "COLLECTOR_TARGET_DUPLICATED"),
            ("malformed-targets", "INVALID_TARGETS_RESPONSE"),
        ]:
            with self.subTest(mode=mode):
                self.assertEqual(self.run_probe(mode=mode), expected)
        self.assertEqual(self.run_probe(target="unknown"), "COLLECTOR_SCRAPE_PENDING")
        self.assertEqual(self.run_probe(target="down"), "COLLECTOR_SCRAPE_DOWN")
        self.assertEqual(self.run_probe(target="invalid"), "INVALID_TARGET_HEALTH")

    def test_metric_classification(self):
        self.assertEqual(self.run_probe(mode="no-metric"), "METRIC_NOT_AVAILABLE")
        self.assertEqual(self.run_probe(mode="duplicate-metric"), "INVALID_METRICS_RESPONSE")
        for sample in (None, False, 0, "", "NaN", "2", " 0 "):
            with self.subTest(sample=sample):
                self.assertEqual(self.run_probe(sample=sample), "INVALID_METRIC_VALUE")


if __name__ == "__main__":
    unittest.main()
