"""Finding death-condition: a carried finding ages out or dies on contradiction.

A memory-confirmed finding must be re-verified before it rides into a new
report once it is older than the TTL or a later re-verification contradicts it.
All doubt (malformed ts, tie) fails safe to re-verify, never to blind-carry.
"""
import json
import os
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import memory


def _iso(dt):
    return dt.strftime("%Y-%m-%dT%H:%M:%SZ")


def _now():
    return datetime.now(timezone.utc)


class FindingLifecycle(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.d = self._tmp.name
        self._prev = {k: os.environ.get(k) for k in ("BUGHUNTER_MEMORY_DIR", "BUGHUNTER_FINDING_TTL_DAYS")}
        os.environ["BUGHUNTER_MEMORY_DIR"] = self.d
        os.environ.pop("BUGHUNTER_FINDING_TTL_DAYS", None)

    def tearDown(self):
        for k, v in self._prev.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
        self._tmp.cleanup()

    def _finding(self, ts, host="a.test", url="https://a.test/x", param="id", cls="idor", sev="high"):
        row = {"schema_version": 1, "ts": ts, "engagement": "e", "host": host, "url": url,
               "param": param, "vuln_class": cls, "severity": sev, "verdict_reason": "confirmed",
               "tech_stack": []}
        with open(os.path.join(self.d, "findings.jsonl"), "a", encoding="utf-8") as f:
            f.write(json.dumps(row) + "\n")

    def _verify(self, ts, real, host="a.test", url="https://a.test/x", param="id", cls="idor"):
        row = {"schema_version": 1, "ts": ts, "host": host, "url": url, "param": param,
               "vuln_class": cls, "real": real, "reason": ""}
        with open(os.path.join(self.d, "verifications.jsonl"), "a", encoding="utf-8") as f:
            f.write(json.dumps(row) + "\n")

    def _item(self, url="https://a.test/x", param="id", cls="idor"):
        return {"url": url, "param": param, "vuln_class": cls}

    def _status(self):
        return memory._finding_status(self.d, "a.test", "https://a.test/x", "id", "idor")

    # --- status reconciliation ---
    def test_fresh_confirmed_carries(self):
        self._finding(_iso(_now()))
        d = memory.skip_decision("a.test", [], self._item())
        self.assertTrue(d["skip"])
        self.assertEqual(d["reason"], "known-confirmed")

    def test_stale_confirmed_reverifies(self):
        self._finding(_iso(_now() - timedelta(days=memory.FINDING_TTL_DAYS + 1)))
        d = memory.skip_decision("a.test", [], self._item())
        self.assertFalse(d["skip"])
        self.assertTrue(d.get("reverify"))
        self.assertIsNone(d["carry"])
        self.assertTrue(d["reason"].startswith("re-verify"))

    def test_reverify_true_refreshes(self):
        self._finding(_iso(_now() - timedelta(days=memory.FINDING_TTL_DAYS + 5)))
        self._verify(_iso(_now()), True)
        self.assertEqual(self._status(), "live-fresh")

    def test_reverify_false_invalidates(self):
        self._finding(_iso(_now() - timedelta(days=1)))
        self._verify(_iso(_now()), False)
        self.assertEqual(self._status(), "invalidated")
        d = memory.skip_decision("a.test", [], self._item())
        self.assertFalse(d["skip"])
        self.assertTrue(d.get("reverify"))
        self.assertIsNone(d["carry"])

    def test_resurrection_newer_confirm_wins(self):
        self._finding(_iso(_now() - timedelta(days=2)))
        self._verify(_iso(_now() - timedelta(hours=2)), False)
        self._verify(_iso(_now()), True)
        self.assertEqual(self._status(), "live-fresh")

    def test_tie_fails_safe_invalidated(self):
        ts = _iso(_now())
        self._finding(ts)
        self._verify(ts, False)
        self.assertEqual(self._status(), "invalidated")

    def test_malformed_ts_is_stale(self):
        self._finding("not-a-date")
        self.assertEqual(self._status(), "live-stale")
        d = memory.skip_decision("a.test", [], self._item())
        self.assertFalse(d["skip"])
        self.assertTrue(d.get("reverify"))

    def test_bad_ttl_env_falls_back(self):
        for bad in ("abc", "", "-3", "1.5"):
            os.environ["BUGHUNTER_FINDING_TTL_DAYS"] = bad
            self.assertEqual(memory._finding_ttl_days(), memory.FINDING_TTL_DAYS)

    def test_good_ttl_env_is_used(self):
        os.environ["BUGHUNTER_FINDING_TTL_DAYS"] = "3"
        self.assertEqual(memory._finding_ttl_days(), 3)

    def test_absent_key_falls_through_to_dead_class(self):
        # no finding row -> status absent -> skip_decision reaches dead-class logic
        self.assertEqual(self._status(), "absent")
        d = memory.skip_decision("new.test", ["Django"], self._item(url="https://new.test/x"))
        self.assertFalse(d["skip"])

    # --- record_verification writes a row ---
    def test_record_verification_appends(self):
        self.assertTrue(memory.record_verification("a.test", "https://a.test/x", "id", "idor", False, "patched"))
        rows = memory._read(os.path.join(self.d, "verifications.jsonl"))
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["real"], False)
        self.assertEqual(rows[0]["vuln_class"], "idor")


class EngineReverifyCapture(unittest.TestCase):
    """The engine writes each re-verified finding's real outcome at end-of-run."""
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.d = self._tmp.name
        self._prev = os.environ.get("BUGHUNTER_MEMORY_DIR")
        os.environ["BUGHUNTER_MEMORY_DIR"] = self.d

    def tearDown(self):
        if self._prev is None:
            os.environ.pop("BUGHUNTER_MEMORY_DIR", None)
        else:
            os.environ["BUGHUNTER_MEMORY_DIR"] = self._prev
        self._tmp.cleanup()

    def _runner(self, confirmed, mock=False, use_memory=True):
        import engine
        r = engine.Engine.__new__(engine.Engine)
        r.mock = mock
        r.use_memory = use_memory
        r._reverify_keys = {("a.test", "https://a.test/x", "id", "idor")}
        r.eng = SimpleNamespace(
            log=lambda *a, **k: None,
            state={"confirmed": confirmed},
            _key=lambda f: f"{f['url']}|{f.get('param','')}|{f.get('vuln_class','')}",
        )
        return r

    def _rows(self):
        return memory._read(os.path.join(self.d, "verifications.jsonl"))

    def test_reconfirmed_writes_real_true(self):
        r = self._runner([{"url": "https://a.test/x", "param": "id", "vuln_class": "idor"}])
        r._capture_reverifications()
        rows = self._rows()
        self.assertEqual(len(rows), 1)
        self.assertTrue(rows[0]["real"])

    def test_not_reconfirmed_writes_real_false(self):
        r = self._runner([])  # nothing confirmed this run -> the carried bug is gone
        r._capture_reverifications()
        rows = self._rows()
        self.assertEqual(len(rows), 1)
        self.assertFalse(rows[0]["real"])

    def test_noop_without_use_memory(self):
        r = self._runner([], use_memory=False)
        r._capture_reverifications()
        self.assertEqual(self._rows(), [])


if __name__ == "__main__":
    unittest.main()
