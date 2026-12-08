"""The autopilot ledger may only record a negative for an item a hunt agent tested.

state["tested"] also holds items the hunt loop never sent to an agent: ones it
refused as out of scope (e.g. an exclusion added to scope.json before a resumed
run) and ones it skipped via the ledger itself. report() passed that whole list
to memory.record_run(), which wrote a (stack, class) negative for each. Five
such rows make the class "dead", and every later engagement on that stack then
skips the class without testing it.
"""
import json
import os
import tempfile
import unittest
from unittest import mock

import engine
import memory


def _write_scope(d, out_of_scope):
    p = os.path.join(d, "scope.json")
    with open(p, "w", encoding="utf-8") as f:
        json.dump({"name": "ledger-demo", "in_scope": ["*.t.test"], "out_of_scope": out_of_scope,
                   "seeds": ["http://www.t.test"]}, f)
    return p


class LedgerNegativesOnlyForHuntedItems(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self._env = mock.patch.dict(os.environ, {
            "BUGHUNTER_MEMORY_DIR": os.path.join(self.tmp.name, "memory")})
        self._env.start()

    def tearDown(self):
        self._env.stop()
        self.tmp.cleanup()

    def _engine(self, out_of_scope):
        e = engine.Engine(_write_scope(self.tmp.name, out_of_scope), self.tmp.name,
                          "m", 50, 1, 1, use_memory=True, parallel=1)
        e.eng.state["targets"] = [{"host": "www.t.test", "tech": ["nginx"]}]
        return e

    def test_out_of_scope_refusals_are_not_negatives(self):
        # Run 1 mapped five hosts; before the resumed run the program excluded them.
        hosts = [f"h{i}.t.test" for i in range(memory.DEAD_CLASS_THRESHOLD)]
        e = self._engine([])
        e.eng.add_surface([{"url": f"http://{h}/api?id=1", "param": "id", "vuln_class": "idor"}
                           for h in hosts])
        e = self._engine(hosts)
        with mock.patch.object(e, "_hunt_agent", side_effect=AssertionError("must not hunt")):
            e.hunt()
        e.report()

        negs = memory._read(os.path.join(os.environ["BUGHUNTER_MEMORY_DIR"], "negatives.jsonl"))
        self.assertEqual(negs, [], "a refused, never-sent item was recorded as a negative")
        d = memory.skip_decision("new.t.test", ["nginx"],
                                 {"url": "http://new.t.test/x", "param": "id", "vuln_class": "idor"})
        self.assertFalse(d["skip"], d)

    def test_hunted_clean_item_is_still_a_negative(self):
        e = self._engine([])
        e.eng.add_surface([{"url": "http://a.t.test/api?id=1", "param": "id", "vuln_class": "idor"}])
        with mock.patch.object(e, "_hunt_agent", return_value={"vulnerable": False}):
            e.hunt()
        e.report()
        negs = memory._read(os.path.join(os.environ["BUGHUNTER_MEMORY_DIR"], "negatives.jsonl"))
        self.assertEqual([(n["host"], n["vuln_class"]) for n in negs], [("a.t.test", "idor")])

    def test_ledger_skipped_item_is_not_a_new_negative(self):
        mem = os.environ["BUGHUNTER_MEMORY_DIR"]
        for i in range(memory.DEAD_CLASS_THRESHOLD):
            memory.record_run(f"old-{i}", ["nginx"], [f"http://o{i}.t.test/x|id|idor"], [])
        before = len(memory._read(os.path.join(mem, "negatives.jsonl")))
        e = self._engine([])
        e.eng.add_surface([{"url": "http://b.t.test/api?id=1", "param": "id", "vuln_class": "idor"}])
        with mock.patch.object(e, "_hunt_agent", side_effect=AssertionError("must not hunt")):
            e.hunt()                                # skipped as dead-class
        e.report()
        self.assertEqual(len(memory._read(os.path.join(mem, "negatives.jsonl"))), before)


if __name__ == "__main__":
    unittest.main()
