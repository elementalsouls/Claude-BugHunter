"""An empty stack signature must not count as a shared stack in skip_decision.

When recon fingerprints nothing, memory._stack_sig returns "". Negatives from
every such target were then pooled under stack_sig "", so DEAD_CLASS_THRESHOLD
un-fingerprinted hosts marked a class dead for every later un-fingerprinted
target, whatever it actually ran. No signature means no basis to share a verdict.
"""
import json
import os
import tempfile
import unittest
from unittest import mock

import memory


class EmptyStackSig(unittest.TestCase):
    def setUp(self):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.dir = d.name
        env = mock.patch.dict(os.environ, {"BUGHUNTER_MEMORY_DIR": d.name})
        env.start()
        self.addCleanup(env.stop)

    def item(self, host):
        return {"url": f"https://{host}/x", "param": "id", "vuln_class": "idor"}

    def record_negatives(self, tech_stack):
        for i in range(memory.DEAD_CLASS_THRESHOLD):
            memory.record_run(f"eng-{i}", tech_stack, [f"https://h{i}.test/x|id|idor"], [])

    def test_unfingerprinted_negatives_do_not_kill_class(self):
        self.record_negatives([])
        for stack in ([], None):
            d = memory.skip_decision("new.test", stack, self.item("new.test"))
            self.assertFalse(d["skip"], d)

    def test_blank_only_fingerprints_count_as_empty(self):
        self.record_negatives(["", None])
        d = memory.skip_decision("new.test", [""], self.item("new.test"))
        self.assertFalse(d["skip"], d)

    def test_old_rows_with_empty_sig_are_ignored(self):
        path = os.path.join(self.dir, "negatives.jsonl")
        with open(path, "w", encoding="utf-8") as f:
            for i in range(memory.DEAD_CLASS_THRESHOLD):
                f.write(json.dumps({"schema_version": 1, "ts": "2026-01-01T00:00:00Z",
                                    "host": f"h{i}.test", "stack_sig": "",
                                    "vuln_class": "idor", "engagement": f"old-{i}"}) + "\n")
        d = memory.skip_decision("new.test", [], self.item("new.test"))
        self.assertFalse(d["skip"], d)

    def test_known_confirmed_still_skips_without_stack(self):
        memory.record_finding("eng-x", "found.test", [],
                              {"url": "https://found.test/x", "param": "id", "vuln_class": "idor",
                               "severity": "high"}, {"reason": "other user's record readable"})
        d = memory.skip_decision("found.test", [], self.item("found.test"))
        self.assertTrue(d["skip"], d)
        self.assertEqual(d["reason"], "known-confirmed")

    def test_real_stack_still_goes_dead(self):
        self.record_negatives(["Django"])
        d = memory.skip_decision("new.test", ["Django"], self.item("new.test"))
        self.assertTrue(d["skip"], d)
        self.assertIn("dead-class", d["reason"])


if __name__ == "__main__":
    unittest.main()
