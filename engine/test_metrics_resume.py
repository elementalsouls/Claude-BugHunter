"""--use-metrics must count each tested item and each confirmed finding once.

state.json is cumulative: a resumed engagement (the next `--hunt` run picking up
the rest of the worklist) still holds every item tested by earlier runs. report()
fed that whole list to attack_metrics.update_from_run() on every run, so the
persistent per-operator store re-added all earlier attempts and successes each
time and the advisory hit-rate drifted toward whatever was tested first.
"""
import json
import os
import tempfile
import unittest
from unittest import mock

import attack_metrics as AM
import engine


def _scope_file(d):
    p = os.path.join(d, "scope.json")
    with open(p, "w", encoding="utf-8") as f:
        json.dump({"name": "resume-demo", "in_scope": ["t.test"], "out_of_scope": [],
                   "seeds": ["http://t.test"]}, f)
    return p


class MetricsCountedOncePerItem(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.metrics = os.path.join(self.tmp.name, "metrics")
        self._env = mock.patch.dict(os.environ, {"BUGHUNTER_METRICS_DIR": self.metrics})
        self._env.start()
        self.scope = _scope_file(self.tmp.name)

    def tearDown(self):
        self._env.stop()
        self.tmp.cleanup()

    def _run(self, tested, confirmed):
        """One engine invocation on the same engagement: test some items, report."""
        e = engine.Engine(self.scope, self.tmp.name, "m", 10, 1, 1, use_metrics=True)
        e.eng.state["targets"] = [{"host": "t.test", "tech": ["nginx"]}]
        for key in tested:
            url, param, cls = key.split("|")
            e.eng.mark_tested({"url": url, "param": param, "vuln_class": cls}, coverage="clean")
        for f in confirmed:
            e.eng.confirm(f, {"real": True})
        e.report()

    def _cell(self, cls):
        rows = {r["vuln_class"]: r for r in AM.rank("nginx")}
        return rows.get(cls)

    def test_resumed_runs_do_not_recount_earlier_items(self):
        self._run(["http://t.test/a|id|idor", "http://t.test/b|q|xss"],
                  [{"url": "http://t.test/a", "param": "id", "vuln_class": "idor"}])
        self._run(["http://t.test/c|id|idor"], [])
        self._run([], [])                      # a report-only rerun adds nothing
        idor, xss = self._cell("idor"), self._cell("xss")
        self.assertEqual((idor["attempts"], idor["successes"]), (2, 1))
        self.assertEqual((xss["attempts"], xss["successes"]), (1, 0))

    def test_success_confirmed_in_a_later_run_still_counts(self):
        # tested in run 1, validation only succeeded on the resumed run 2
        self._run(["http://t.test/a|id|idor"], [])
        self._run([], [{"url": "http://t.test/a", "param": "id", "vuln_class": "idor"}])
        idor = self._cell("idor")
        self.assertEqual((idor["attempts"], idor["successes"]), (1, 1))


if __name__ == "__main__":
    unittest.main()
