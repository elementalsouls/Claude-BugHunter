"""Tests for blind-XSS OOB callback persistence (engine point E).

Covers the memory-layer store + correlation (L1-L6) and the engine capture
hook (L7). The ISA invariant is that correlation is deterministic and
network-free: observed callbacks are injected data, never fetched here.
"""
import json
import os
import tempfile
import unittest
from types import SimpleNamespace

import memory


class PlantStoreTests(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.mkdtemp()
        os.environ["BUGHUNTER_MEMORY_DIR"] = self.d

    def tearDown(self):
        import shutil
        shutil.rmtree(self.d, ignore_errors=True)
        os.environ.pop("BUGHUNTER_MEMORY_DIR", None)

    def _plants(self):
        return memory._read(os.path.join(self.d, "plants.jsonl"))

    # L1 — record + dedup + reject empty
    def test_record_plant_appends_and_dedups(self):
        self.assertTrue(memory.record_plant("e1", "a.test", "cbh-aaa",
                                            vuln_class="xss", sink="q", url="https://a.test/x"))
        self.assertFalse(memory.record_plant("e1", "a.test", "cbh-aaa",
                                             vuln_class="xss", sink="q", url="https://a.test/x"))
        rows = self._plants()
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["canary"], "cbh-aaa")
        self.assertEqual(rows[0]["host"], "a.test")

    def test_record_plant_rejects_empty_canary(self):
        self.assertFalse(memory.record_plant("e1", "a.test", "", url="https://a.test/x"))
        self.assertFalse(memory.record_plant("e1", "a.test", "   ", url="https://a.test/x"))
        self.assertEqual(self._plants(), [])

    # L2 — correlate a known token -> finding-shaped dict + callback row
    def test_correlate_returns_finding_and_records_callback(self):
        memory.record_plant("e1", "a.test", "cbh-bbb", vuln_class="xss",
                            sink="ErrorMessage", url="https://a.test/err")
        out = memory.correlate_callbacks(["cbh-bbb"])
        self.assertEqual(len(out), 1)
        f = out[0]
        self.assertEqual(f["canary"], "cbh-bbb")
        self.assertEqual(f["host"], "a.test")
        self.assertEqual(f["url"], "https://a.test/err")
        self.assertEqual(f["vuln_class"], "xss")
        self.assertEqual(f["severity"], "high")
        self.assertEqual(f["engagement"], "e1")
        self.assertTrue(memory._read(os.path.join(self.d, "callbacks.jsonl")))

    # L2 — observed may be dicts carrying `canary`
    def test_correlate_accepts_dict_observations(self):
        memory.record_plant("e1", "a.test", "cbh-ccc", url="https://a.test/x")
        out = memory.correlate_callbacks([{"canary": "cbh-ccc", "source_ip": "1.2.3.4"}])
        self.assertEqual(len(out), 1)
        self.assertEqual(out[0]["canary"], "cbh-ccc")

    # L3 — idempotent, no double-report across runs
    def test_correlate_is_idempotent(self):
        memory.record_plant("e1", "a.test", "cbh-ddd", url="https://a.test/x")
        first = memory.correlate_callbacks(["cbh-ddd"])
        second = memory.correlate_callbacks(["cbh-ddd"])
        self.assertEqual(len(first), 1)
        self.assertEqual(second, [])

    def test_correlate_commit_false_does_not_mark_fired(self):
        memory.record_plant("e1", "a.test", "cbh-prev", url="https://a.test/x")
        preview = memory.correlate_callbacks(["cbh-prev"], commit=False)
        self.assertEqual(len(preview), 1)
        self.assertEqual(preview[0]["canary"], "cbh-prev")
        self.assertFalse(os.path.exists(os.path.join(self.d, "callbacks.jsonl")))
        self.assertEqual([p["canary"] for p in memory.pending_plants()], ["cbh-prev"])
        committed = memory.correlate_callbacks(["cbh-prev"], commit=True)
        self.assertEqual(len(committed), 1)
        self.assertEqual(memory.correlate_callbacks(["cbh-prev"], commit=True), [])

    # L4 — unknown token matches nothing
    def test_correlate_ignores_unknown_token(self):
        memory.record_plant("e1", "a.test", "cbh-eee", url="https://a.test/x")
        self.assertEqual(memory.correlate_callbacks(["not-a-canary"]), [])
        self.assertEqual(memory._read(os.path.join(self.d, "callbacks.jsonl")), [])

    # L5 — pending_plants: outstanding only, host filter
    def test_pending_plants(self):
        memory.record_plant("e1", "a.test", "cbh-f1", url="https://a.test/1")
        memory.record_plant("e1", "b.test", "cbh-f2", url="https://b.test/2")
        self.assertEqual(len(memory.pending_plants()), 2)
        self.assertEqual(len(memory.pending_plants("a.test")), 1)
        memory.correlate_callbacks(["cbh-f1"])
        self.assertEqual([p["canary"] for p in memory.pending_plants()], ["cbh-f2"])
        self.assertEqual(memory.pending_plants("a.test"), [])

    # L6 — cross-run persistence: a fresh read sees plants from a prior process
    def test_cross_run_persistence(self):
        memory.record_plant("e1", "a.test", "cbh-ggg", url="https://a.test/x")
        # simulate a later run: re-resolve paths from the env, nothing cached
        rows = memory._read(os.path.join(memory._root(), "plants.jsonl"))
        self.assertTrue(any(r["canary"] == "cbh-ggg" for r in rows))
        self.assertEqual(len(memory.correlate_callbacks(["cbh-ggg"])), 1)

    # L6 — missing store reads empty, never raises
    def test_missing_store_is_safe(self):
        self.assertEqual(memory.pending_plants(), [])
        self.assertEqual(memory.correlate_callbacks(["x"]), [])


class EngineHookTests(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.mkdtemp()
        os.environ["BUGHUNTER_MEMORY_DIR"] = self.d

    def tearDown(self):
        import shutil
        shutil.rmtree(self.d, ignore_errors=True)
        os.environ.pop("BUGHUNTER_MEMORY_DIR", None)

    def _runner(self, mock, use_memory):
        import engine
        r = engine.Engine.__new__(engine.Engine)
        r.mock = mock
        r.use_memory = use_memory
        r.scope = SimpleNamespace(name="eng-1")
        r.eng = SimpleNamespace(log=lambda *a, **k: None)
        return r

    def _plants(self):
        return memory._read(os.path.join(self.d, "plants.jsonl"))

    # L7 — gated on + token present -> recorded
    def test_hook_records_when_gated_on(self):
        r = self._runner(mock=False, use_memory=True)
        it = {"url": "https://a.test/x", "param": "q", "vuln_class": "xss"}
        r._record_plants(it, {"vulnerable": False, "oob_token": "cbh-hook1"})
        rows = self._plants()
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["canary"], "cbh-hook1")

    # L7 — mock mode is a no-op
    def test_hook_noop_in_mock(self):
        r = self._runner(mock=True, use_memory=True)
        r._record_plants({"url": "https://a.test/x", "vuln_class": "xss"},
                         {"oob_token": "cbh-hook2"})
        self.assertEqual(self._plants(), [])

    # L7 — use_memory off is a no-op
    def test_hook_noop_without_use_memory(self):
        r = self._runner(mock=False, use_memory=False)
        r._record_plants({"url": "https://a.test/x", "vuln_class": "xss"},
                         {"oob_token": "cbh-hook3"})
        self.assertEqual(self._plants(), [])

    # L7 — no token -> no-op
    def test_hook_noop_without_token(self):
        r = self._runner(mock=False, use_memory=True)
        r._record_plants({"url": "https://a.test/x", "vuln_class": "xss"},
                         {"vulnerable": False})
        self.assertEqual(self._plants(), [])


if __name__ == "__main__":
    unittest.main()
