"""Temporary negative acceptance probe for Unified CI."""

import unittest


class CIAcceptanceProbe(unittest.TestCase):
    def test_intentional_failure(self):
        self.fail("ISSUE-204-CI-NEGATIVE-ACCEPTANCE")
