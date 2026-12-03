"""Test-specific presentation using the shared bootstrap terminal renderer.

Only reviewed suite names and structured result counters enter the live view.
Child process output remains in the existing private suite logs.
"""
import os
import threading

from scripts.dev.bootstrap_progress import Progress, Status


class SuiteProgress(Progress):
    """Keep the BuildKit-like bounded preview, but do not stop after FAIL."""

    def __init__(self, names, profile, *, env=None, **options):
        env = os.environ if env is None else env
        self.results = {}
        self._stop = threading.Event()
        self._ticker = None
        if env.get("FT_TEST_PROGRESS") == "plain":
            options["interactive"] = False
        super().__init__(names, header=f"Testing ft_transcendence - {profile}",
                         env=env, **options)

    def _line(self, index, width=None, now=None):
        stage = self.stages[index]
        now = self.clock() if now is None else now
        result = self.results.get(index)
        status = {Status.DONE: "PASS", Status.FAILED: "FAIL"}.get(
            stage.status, stage.status.value)
        elapsed = (now - stage.started if stage.status is Status.RUNNING
                   else (result or {}).get("seconds", stage.elapsed))
        timing = (f"{max(0.0, elapsed):.1f}s"
                  if stage.status is not Status.PENDING else "")
        detail = ""
        if result and result.get("counts"):
            counts = result["counts"]
            detail = f"{counts['passed']}/{counts['total']} tests"
        prefix = f" => [{index + 1:02d}/{len(self.stages):02d}] "
        if not self.live:
            return " ".join(part for part in
                            (prefix + stage.label, status, detail, timing) if part)
        width = max(1, self.width() - 1) if width is None else width
        colored = self._color(status, stage.status)
        # Align the suite/status/count/timing columns when space permits.
        suffix = " ".join(part for part in (detail, timing) if part)
        tail_width = max(24, len(suffix))
        label_width = width - len(prefix) - 2 - 8 - 1 - tail_width
        if label_width >= 8:
            return (prefix + stage.label[:label_width].ljust(label_width) + "  "
                    + colored + " " * (8 - len(status)) + " "
                    + suffix.rjust(tail_width))
        for suffix in (suffix, timing, ""):
            tail = (" " + suffix) if suffix else ""
            room = width - len(prefix) - len(status) - len(tail) - 1
            if room >= 1:
                return (prefix + stage.label[:room].ljust(room) + " "
                        + colored + tail)
        return self._color(status[:width], stage.status)

    def _bar(self, width, now):
        passed = sum(s.status is Status.DONE for s in self.stages)
        failed = sum(s.status is Status.FAILED for s in self.stages)
        total = len(self.stages)
        tail = (f" {passed + failed}/{total} | {passed} passed | {failed} failed"
                f" | elapsed {max(0.0, now - self.started):.1f}s")
        if width < len(tail) + 2:
            return tail.strip()[:width]
        size = width - len(tail) - 2
        good = size * passed // total
        completed = size * (passed + failed) // total
        return ("[" + self._color("=" * good, Status.DONE)
                + self._color("=" * (completed - good), Status.FAILED)
                + "-" * (size - completed) + "]" + tail)

    def _heartbeat(self):
        # The runner waits synchronously for its child process. Refresh only
        # presentation here; all result/state transitions remain on main thread.
        while not self._stop.wait(0.2):
            try:
                self.refresh()
            except OSError:
                return

    def begin(self, index):
        self._stop.clear()
        super().begin(index)
        if self.live:
            self._ticker = threading.Thread(target=self._heartbeat,
                                            name="test-progress", daemon=True)
            self._ticker.start()
        else:
            self._write(self._line(index) + "\n")

    def close(self):
        self._stop.set()
        ticker, self._ticker = self._ticker, None
        if ticker is not None and ticker.ident is not None:
            ticker.join()

    def finish_result(self, result):
        self.close()
        self.results[self.active] = result
        super().finish(Status.DONE if result["status"] == "PASS" else Status.FAILED)
        # Bootstrap stops on failure. Independent test suites must continue.
        self.stopped = False
