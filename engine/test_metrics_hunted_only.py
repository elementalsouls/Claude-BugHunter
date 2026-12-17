"""--use-metrics must count only the attempts a hunt agent actually made.

_update_metrics fed every key in state["tested"] to the store as an attempt.
That list also holds items the hunt loop closed without sending a request:
refused as out of scope, or skipped via the ledger. And a finding carried
forward from the ledger (known-confirmed) was counted as a fresh success. So
a dead-class skip wrote another failed attempt for that class on every run, and
the advisory hit-rate counted work nobody did. The ledger's negatives already
exclude these (_hunted_keys); the metrics store now does the same.
"""
import json
import os
import tempfile
import unittest
from unittest import mock

import attack_metrics as AM
import engine


class MetricsCountHuntedOnly(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self._env = mock.patch.dict(os.environ, {
            "BUGHUNTER_METRICS_DIR": os.path.join(self.tmp.name, "metrics")})
        self._env.start()
        self.scope = os.path.join(self.tmp.name, "scope.json")
        with open(self.scope, "w", encoding="utf-8") as f:
            json.dump({"name": "hunted-only", "in_scope": ["t.test"], "out_of_scope": [],
                       "seeds": ["http://t.test"]}, f)

    def tearDown(self):
        self._env.stop()
        self.tmp.cleanup()

    def _engine(self):
        e = engine.Engine(self.scope, self.tmp.name, "m", 10, 1, 1, use_metrics=True)
        e.eng.state["targets"] = [{"host": "t.test", "tech": ["nginx"]}]
        return e

    def _cells(self):
        return {r["vuln_class"]: (r["attempts"], r["successes"]) for r in AM.rank("nginx")}

    def test_out_of_scope_refusal_is_not_an_attempt(self):
        e = self._engine()
        e.eng.mark_tested({"url": "http://t.test/a", "param": "id", "vuln_class": "idor"},
                          coverage="clean")
        e.eng.mark_tested({"url": "http://evil.test/a", "param": "id", "vuln_class": "idor"},
                          coverage="out_of_scope", note="not in scope")
        e.report()
        self.assertEqual(self._cells(), {"idor": (1, 0)})

    def test_ledger_skip_is_not_an_attempt(self):
        e = self._engine()
        for i in range(3):
            e.eng.mark_tested({"url": f"http://t.test/c{i}", "param": "q", "vuln_class": "xss"},
                              coverage="clean", note=f"{engine.LEDGER_SKIP_NOTE} (dead-class)")
        e.eng.mark_tested({"url": "http://t.test/d", "param": "q", "vuln_class": "xss"},
                          coverage="clean")
        e.report()
        self.assertEqual(self._cells(), {"xss": (1, 0)})

    def test_ledger_carried_finding_is_not_a_new_success(self):
        e = self._engine()
        carry = {"url": "http://t.test/k", "param": "id", "vuln_class": "sqli"}
        e.eng.confirm(carry, {"real": True, "from_memory": True})
        e.eng.mark_tested(carry, coverage="finding",
                          note=f"{engine.LEDGER_SKIP_NOTE} (known-confirmed)")
        e.report()
        self.assertEqual(self._cells(), {}, "nothing was attempted or won in this run")

    def test_real_attempts_and_wins_still_count(self):
        e = self._engine()
        e.eng.mark_tested({"url": "http://t.test/a", "param": "id", "vuln_class": "idor"},
                          coverage="finding")
        e.eng.mark_tested({"url": "http://t.test/b", "param": "id", "vuln_class": "idor"},
                          coverage="clean")
        e.eng.confirm({"url": "http://t.test/a", "param": "id", "vuln_class": "idor"},
                      {"real": True})
        e.report()
        self.assertEqual(self._cells(), {"idor": (2, 1)})

    def test_resumed_run_still_counts_each_attempt_once(self):
        e = self._engine()
        e.eng.mark_tested({"url": "http://t.test/a", "param": "id", "vuln_class": "idor"},
                          coverage="clean")
        e.eng.mark_tested({"url": "http://evil.test/a", "param": "id", "vuln_class": "idor"},
                          coverage="out_of_scope", note="not in scope")
        e.report()
        self._engine().report()                # report-only rerun
        self.assertEqual(self._cells(), {"idor": (1, 0)})

    def test_pre_ledger_state_without_coverage_records_still_counts(self):
        e = self._engine()
        e.eng.state["tested"].append("http://t.test/old|id|idor")
        e.report()
        self.assertEqual(self._cells(), {"idor": (1, 0)})


if __name__ == "__main__":
    unittest.main()
