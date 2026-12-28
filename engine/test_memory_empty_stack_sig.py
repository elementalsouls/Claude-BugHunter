"""An empty stack_sig must not pool un-fingerprinted hosts into one dead class.

Regression for the bug where, under --use-memory, DEAD_CLASS_THRESHOLD negatives
on blank-signature hosts marked a class dead for every later blank target,
whatever stack it actually ran, silently skipping real work.
"""
import json
import os
import tempfile
import unittest

import memory


def _item(host, cls="idor"):
    return {"url": f"https://{host}/x", "param": "id", "vuln_class": cls}


class EmptyStackSig(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self._prev = os.environ.get("BUGHUNTER_MEMORY_DIR")
        os.environ["BUGHUNTER_MEMORY_DIR"] = self._tmp.name

    def tearDown(self):
        if self._prev is None:
            os.environ.pop("BUGHUNTER_MEMORY_DIR", None)
        else:
            os.environ["BUGHUNTER_MEMORY_DIR"] = self._prev
        self._tmp.cleanup()

    def _fail_blank(self, n):
        for i in range(n):
            h = f"h{i}.test"
            memory.record_run("eng", [], {f"https://{h}/x|id|idor"}, [])

    def test_blank_sig_negatives_do_not_kill_a_class(self):
        self._fail_blank(memory.DEAD_CLASS_THRESHOLD + 2)
        d = memory.skip_decision("new.test", [], _item("new.test"))
        self.assertFalse(d["skip"], d)

    def test_old_blank_sig_rows_on_disk_are_ignored(self):
        neg = os.path.join(memory._paths(), "negatives.jsonl")
        with open(neg, "w", encoding="utf-8") as f:
            for i in range(memory.DEAD_CLASS_THRESHOLD + 1):
                f.write(json.dumps({"schema_version": 1, "ts": "2025-01-01T00:00:00Z",
                                    "host": f"old{i}.test", "stack_sig": "",
                                    "vuln_class": "idor", "engagement": "old"}) + "\n")
        d = memory.skip_decision("new.test", [], _item("new.test"))
        self.assertFalse(d["skip"], d)

    def test_real_stack_still_goes_dead(self):
        for i in range(memory.DEAD_CLASS_THRESHOLD + 1):
            h = f"h{i}.test"
            memory.record_run("eng", ["Django"], {f"https://{h}/x|id|idor"}, [])
        d = memory.skip_decision("new.test", ["Django"], _item("new.test"))
        self.assertTrue(d["skip"], d)
        self.assertIn("dead-class", d["reason"])

    def test_known_confirmed_still_skips_with_blank_sig(self):
        row = {"schema_version": 1, "ts": "2025-01-01T00:00:00Z", "engagement": "e",
               "host": "a.test", "url": "https://a.test/x", "param": "id",
               "vuln_class": "idor", "severity": "high", "verdict_reason": "confirmed"}
        with open(os.path.join(memory._paths(), "findings.jsonl"), "w", encoding="utf-8") as f:
            f.write(json.dumps(row) + "\n")
        d = memory.skip_decision("a.test", [], _item("a.test"))
        self.assertTrue(d["skip"], d)
        self.assertEqual(d["reason"], "known-confirmed")


if __name__ == "__main__":
    unittest.main()
