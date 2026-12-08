"""Run unittest normally and report outcomes once per started test method.

The native verbose log and exit status are retained. Fixture failures outside
of a started test cannot be assigned to a method; refuse numeric counts then.
"""
import unittest


class MethodResult(unittest.TextTestResult):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.outcomes = {"passed": 0, "failed": 0, "skipped": 0}
        self.active = None
        self.outcome = None
        self.invalid = False

    def startTest(self, test):
        super().startTest(test)
        if self.active is not None:
            self.invalid = True
        self.active = test
        self.outcome = None

    def _mark(self, test, outcome):
        if self.active is None or (test is not self.active and
                                   getattr(test, "test_case", None) is not self.active):
            self.invalid = True
            return
        # Any failure dominates skips; skips dominate successful subtests.
        rank = {None: 0, "passed": 1, "skipped": 2, "failed": 3}
        if rank[outcome] > rank[self.outcome]:
            self.outcome = outcome

    def stopTest(self, test):
        if test is not self.active or self.outcome is None:
            self.invalid = True
        else:
            self.outcomes[self.outcome] += 1
        self.active = self.outcome = None
        super().stopTest(test)

    def addSuccess(self, test):
        super().addSuccess(test)
        self._mark(test, "passed")

    def addFailure(self, test, err):
        super().addFailure(test, err)
        self._mark(test, "failed")

    def addError(self, test, err):
        super().addError(test, err)
        self._mark(test, "failed")

    def addSubTest(self, test, subtest, err):
        super().addSubTest(test, subtest, err)
        if err is not None:
            self._mark(test, "failed")

    def addSkip(self, test, reason):
        super().addSkip(test, reason)
        self._mark(test, "skipped")

    def addExpectedFailure(self, test, err):
        super().addExpectedFailure(test, err)
        self._mark(test, "failed")

    def addUnexpectedSuccess(self, test):
        super().addUnexpectedSuccess(test)
        self._mark(test, "failed")

    def method_counts(self):
        if (self.invalid or self.active is not None or not self.testsRun or
                sum(self.outcomes.values()) != self.testsRun):
            return None
        return {"total": self.testsRun, **self.outcomes}


class MethodRunner(unittest.TextTestRunner):
    resultclass = MethodResult

    def run(self, test):
        result = super().run(test)
        summary = result.method_counts()
        if summary is None:
            self.stream.writeln("FT_UNITTEST_COUNTS unavailable")
        else:
            self.stream.writeln("FT_UNITTEST_COUNTS " + " ".join(
                f"{key}={value}" for key, value in summary.items()))
        self.stream.flush()
        return result


def main():
    program = unittest.main(module=None, testRunner=MethodRunner, exit=False)
    result = program.result
    summary = result.method_counts()
    return 0 if (summary and result.wasSuccessful() and
                 not summary["failed"] and not summary["skipped"]) else 1


if __name__ == "__main__":
    raise SystemExit(main())
