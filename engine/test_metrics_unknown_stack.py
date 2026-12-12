"""--use-metrics must record a target recon could not fingerprint.

A target with no tech (or only target-shaped tokens, which are dropped) gave the
stack_sig "". update() refuses that as non-generic, so the run wrote nothing,
printed "refused non-generic key" on every report, and the map phase ranked
nothing. Such targets now share the generic stack_sig "unknown".
"""
import contextlib
import io
import json
import os
import tempfile
import unittest
from types import SimpleNamespace
from unittest.mock import patch

import attack_metrics as AM
import engine
import state


class UnknownStackTests(unittest.TestCase):
    def setUp(self):
        self._dir = tempfile.TemporaryDirectory()
        self.addCleanup(self._dir.cleanup)
        env = patch.dict(os.environ, {"BUGHUNTER_METRICS_DIR": self._dir.name})
        env.start()
        self.addCleanup(env.stop)

    def _file(self):
        with open(os.path.join(self._dir.name, "metrics.json"), encoding="utf-8") as fh:
            return fh.read()

    def test_no_fingerprint_is_the_unknown_stack(self):
        self.assertEqual(AM._stack_sig([]), AM.UNKNOWN_STACK)
        self.assertEqual(AM._stack_sig(None), AM.UNKNOWN_STACK)
        self.assertEqual(AM._stack_sig(["", None]), AM.UNKNOWN_STACK)
        self.assertTrue(AM._generic(AM.UNKNOWN_STACK, "stack"))

    def test_only_target_shaped_tokens_is_the_unknown_stack(self):
        self.assertEqual(AM._stack_sig(["api.shop.test.example", "203.0.113.7"]), AM.UNKNOWN_STACK)

    def test_fingerprinted_stacks_are_unchanged(self):
        self.assertEqual(AM._stack_sig(["nginx/1.18.0", "PHP/8.1.2"]), "nginx|php")

    def test_unfingerprinted_run_is_recorded_and_ranked(self):
        err = io.StringIO()
        with contextlib.redirect_stderr(err):
            ok = AM.update_from_run(AM._stack_sig([]), ["https://shop.test/a?id=1|id|idor"],
                                    [{"vuln_class": "idor"}])
        self.assertTrue(ok)
        self.assertNotIn("refused", err.getvalue())
        ranked = AM.rank(AM._stack_sig([]))
        self.assertEqual([(r["vuln_class"], r["attempts"], r["successes"]) for r in ranked],
                         [("idor", 1, 1)])
        self.assertNotIn("shop.test", self._file())

    def test_engine_marks_an_unfingerprinted_run_as_counted(self):
        base = tempfile.TemporaryDirectory()
        self.addCleanup(base.cleanup)
        e = engine.Engine.__new__(engine.Engine)
        e.eng = state.Engagement(base.name, "t")
        e.eng.state["targets"] = [{"host": "shop.test", "tech": []}]
        item = {"url": "https://shop.test/a?id=1", "param": "id", "vuln_class": "idor"}
        e.eng.state["surface"] = [item]
        e.eng.mark_tested(item, coverage="clean")
        with contextlib.redirect_stderr(io.StringIO()):
            e._update_metrics()
        self.assertEqual(e.eng.state["metrics_counted"]["tested"], [state.Engagement._key(item)])
        data = json.loads(self._file())
        self.assertIn(AM.SEP.join((AM.UNKNOWN_STACK, "idor", "none")), data)


if __name__ == "__main__":
    unittest.main()
