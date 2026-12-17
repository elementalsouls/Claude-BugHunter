"""The per-host rollup that /pickup reads must keep earlier sessions.

_write_rollup counted sessions and kept first_seen across runs, but replaced
`tested` and `confirmed` with the latest run's. A second run on the same host
that tested something else wiped the first run's confirmed finding, so /pickup
showed no findings for a host that had one.
"""
import os
import tempfile
import unittest
from unittest.mock import patch

import memory

IDOR = {"url": "https://shop.acme.test/api/orders/7", "param": "id",
        "vuln_class": "idor", "severity": "high"}


class LedgerRollupHistoryTests(unittest.TestCase):
    def setUp(self):
        self._dir = tempfile.TemporaryDirectory()
        self._env = patch.dict(os.environ, {"BUGHUNTER_MEMORY_DIR": self._dir.name})
        self._env.start()

    def tearDown(self):
        self._env.stop()
        self._dir.cleanup()

    def _two_runs(self):
        memory.record_run("eng-1", ["nginx"], ["https://shop.acme.test/api/orders/7|id|idor"], [IDOR])
        memory.record_run("eng-2", ["nginx"], ["https://shop.acme.test/search|q|xss"], [])
        return memory.rollup("shop.acme.test")

    def test_later_run_keeps_earlier_finding(self):
        doc = self._two_runs()
        self.assertEqual(doc["sessions"], 2)
        self.assertEqual([f["vuln_class"] for f in doc["confirmed"]], ["idor"])

    def test_later_run_keeps_earlier_tested_items(self):
        self.assertEqual(self._two_runs()["tested"],
                         ["https://shop.acme.test/api/orders/7|id|idor",
                          "https://shop.acme.test/search|q|xss"])

    def test_resumed_run_does_not_duplicate(self):
        tested = ["https://shop.acme.test/api/orders/7|id|idor"]
        memory.record_run("eng-1", ["nginx"], tested, [IDOR])
        memory.record_run("eng-1", ["nginx"], tested, [IDOR])
        doc = memory.rollup("shop.acme.test")
        self.assertEqual(doc["tested"], tested)
        self.assertEqual(len(doc["confirmed"]), 1)

    def test_reconfirmed_finding_takes_the_new_severity(self):
        memory.record_run("eng-1", ["nginx"], [], [IDOR])
        memory.record_run("eng-2", ["nginx"], [], [dict(IDOR, severity="critical")])
        doc = memory.rollup("shop.acme.test")
        self.assertEqual([f["severity"] for f in doc["confirmed"]], ["critical"])

    def test_other_hosts_stay_separate(self):
        memory.record_run("eng-1", ["nginx"], [], [IDOR])
        memory.record_run("eng-2", ["nginx"], ["https://api.acme.test/v1/me||auth-bypass"], [])
        self.assertEqual(memory.rollup("api.acme.test")["confirmed"], [])
        self.assertEqual(len(memory.rollup("shop.acme.test")["confirmed"]), 1)


if __name__ == "__main__":
    unittest.main()
