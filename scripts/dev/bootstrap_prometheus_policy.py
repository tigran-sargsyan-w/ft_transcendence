"""Fixed Prometheus readiness protocol shared by trusted startup entry points."""

# Fixed protocol: only these reason codes may cross the Docker exec boundary.
TRANSIENT_REASONS = frozenset({
    "READY_HTTP_UNAVAILABLE", "TARGETS_HTTP_UNAVAILABLE",
    "METRICS_HTTP_UNAVAILABLE", "COLLECTOR_SCRAPE_PENDING",
    "COLLECTOR_SCRAPE_DOWN", "METRIC_NOT_AVAILABLE",
})
HARD_REASONS = frozenset({
    "READY_HTTP_INVALID", "TARGETS_HTTP_INVALID", "METRICS_HTTP_INVALID",
    "INVALID_TARGETS_RESPONSE", "COLLECTOR_TARGET_MISSING",
    "COLLECTOR_TARGET_DUPLICATED", "INVALID_TARGET_HEALTH",
    "INVALID_METRICS_RESPONSE", "INVALID_METRIC_VALUE",
    "PROBE_UNCLASSIFIED",
})

READINESS_BUDGET = 60
POLL_INTERVAL = 3
NOT_STARTED_EXIT = 3
DEPENDENCY_FAILED_EXIT = 4

# Internal worker exit codes cannot overlap with the public lifecycle codes.
WORKER_REASONS = {
    40 + index: reason
    for index, reason in enumerate(sorted(TRANSIENT_REASONS | HARD_REASONS | {
        "PROBE_EXEC_TIMEOUT", "PROBE_EXEC_UNAVAILABLE", "PROBE_EXEC_FAILED",
        "PROBE_PROTOCOL_INVALID", "TRUST_OR_DEPENDENCY_FAILED",
        "CONTAINER_STATE_INVALID",
    }))
}
REASON_CODES = {reason: code for code, reason in WORKER_REASONS.items()}
PUBLIC_ERRORS = frozenset(REASON_CODES) | {
    "READINESS_DEADLINE_EXCEEDED", "WORKER_EXEC_FAILED", "NOT_STARTED",
}
# Only exact reviewed messages may be forwarded from child output.
DIAGNOSTICS = {
    **{("WAIT: Prometheus readiness: " + reason).encode("ascii"):
       "WAIT: Prometheus readiness: " + reason for reason in TRANSIENT_REASONS},
    **{("ERROR: Prometheus readiness: " + reason).encode("ascii"):
       "ERROR: Prometheus readiness: " + reason for reason in PUBLIC_ERRORS},
    b"PASS: Prometheus HTTP readiness retry": "PASS: Prometheus HTTP readiness retry",
}
