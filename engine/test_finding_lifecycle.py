"""Regression tests for the lifetime of confirmed findings in --use-memory."""
import os
import shutil
import tempfile
import unittest
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import engine
import memory
import state


HOST = "app.example.test"
ITEM = {"url": "https://app.example.test/x", "param": "id", "vuln_class": "idor"}
KEY = (HOST, ITEM["url"], ITEM["param"], ITEM["vuln_class"])


class MemoryTestCase(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.gettempdir()) / ("memory-" + uuid.uuid4().hex)
        self.root.mkdir()
        self.addCleanup(shutil.rmtree, self.root)
        env = patch.dict(os.environ, {"BUGHUNTER_MEMORY_DIR": str(self.root)})
        env.start()
        self.addCleanup(env.stop)
        os.environ.pop("BUGHUNTER_FINDING_TTL_DAYS", None)
        self.now = datetime.now(timezone.utc).replace(microsecond=0)

    def seed(self, days=15):
        ts = (self.now - timedelta(days=days)).isoformat()
        with patch.object(memory, "_now", return_value=ts):
            self.assertTrue(memory.record_finding("old", HOST, [], ITEM,
                                                  {"severity": "high", "reason": "confirmed"}))

    def status(self, now=None):
        return memory._finding_status(self.root, *KEY, now=now)

    def decision(self):
        return memory.skip_decision(HOST, [], ITEM)

    def verifications(self):
        return memory._read(self.root / "verifications.jsonl")


class FindingLifecycleTests(MemoryTestCase):
    def test_fresh_confirmed_carries(self):
        self.seed(0)
        d = self.decision()
        self.assertTrue(d["skip"])
        self.assertEqual(d["reason"], "known-confirmed")
        self.assertTrue(d["carry"]["verdict"]["from_memory"])
        self.assertFalse((self.root / "verifications.jsonl").exists())

    def test_stale_confirmed_reverifies(self):
        self.seed()
        self.assertEqual(self.decision(), {"skip": False, "reason": "re-verify:live-stale",
                                           "carry": None, "reverify": True})

    def test_reverify_true_refreshes(self):
        self.seed()
        self.assertTrue(memory.record_verification(*KEY, True, "still present"))
        self.assertEqual(self.status(), "live-fresh")
        self.assertEqual(self.decision()["carry"]["severity"], "high")
        self.assertNotIn("severity", self.verifications()[0])

    def test_reverify_false_invalidates(self):
        self.seed(1)
        memory.record_verification(*KEY, False, "patched")
        self.assertEqual(self.status(), "invalidated")
        self.assertEqual(self.decision(), {"skip": False, "reason": "re-verify:invalidated",
                                           "carry": None, "reverify": True})

    def test_resurrection_newer_confirm_wins(self):
        self.seed()
        with patch.object(memory, "_now", return_value=(self.now - timedelta(days=1)).isoformat()):
            memory.record_verification(*KEY, False)
        memory.record_verification(*KEY, True)
        self.assertEqual(self.status(), "live-fresh")
        self.assertTrue(self.decision()["skip"])

    def test_tie_fails_safe_invalidated(self):
        self.seed()
        with patch.object(memory, "_now", return_value=self.now.isoformat()):
            memory.record_verification(*KEY, False)
            # report() merges the run's confirmations before appending its verdict.
            memory.record_run("new", [], [], [ITEM])
            memory.record_verification(*KEY, True)
        self.assertEqual(self.status(), "invalidated")
        self.assertEqual(memory.rollup(HOST)["confirmed"], [])

    def test_malformed_ts_is_stale(self):
        memory._append(self.root / "findings.jsonl", dict(ITEM, host=HOST, ts="bad date"))
        self.assertEqual(self.status(), "live-stale")
        self.assertTrue(self.decision()["reverify"])

    def test_missing_timestamp_cannot_be_carried(self):
        memory._append(self.root / "findings.jsonl", dict(ITEM, host=HOST))
        self.assertEqual(self.decision()["reason"], "re-verify:live-stale")

    def test_bad_ttl_env_falls_back(self):
        self.assertEqual(memory.FINDING_TTL_DAYS, 14)
        self.assertEqual(memory._finding_ttl_days(), 14)
        for value in ("n/a", "", "-1"):
            with self.subTest(value=value):
                os.environ["BUGHUNTER_FINDING_TTL_DAYS"] = value
                self.assertEqual(memory._finding_ttl_days(), 14)

    def test_ttl_boundary_and_zero(self):
        self.seed(2)
        os.environ["BUGHUNTER_FINDING_TTL_DAYS"] = "2"
        self.assertEqual(self.status(self.now), "live-fresh")
        self.assertEqual(self.status(self.now + timedelta(seconds=1)), "live-stale")
        os.environ["BUGHUNTER_FINDING_TTL_DAYS"] = "0"
        self.assertEqual(self.status(self.now - timedelta(days=2)), "live-stale")

    def test_absent_key_falls_through_to_dead_class(self):
        for i in range(memory.DEAD_CLASS_THRESHOLD):
            memory.record_run(str(i), [], [state.Engagement._key(ITEM)], [])
        self.assertTrue(self.decision()["reason"].startswith("dead-class"))
        self.assertEqual(self.status(), "absent")

    def test_latest_severity_carried_without_rewriting_finding(self):
        self.seed()
        original = (self.root / "findings.jsonl").read_bytes()
        memory.record_verification(*KEY, True, severity="low")
        with patch.object(memory, "_now", return_value=(self.now - timedelta(days=1)).isoformat()):
            memory.record_verification(*KEY, True, severity="medium")
        self.assertEqual([v["severity"] for v in self.verifications()], ["low", "medium"])
        carry = self.decision()["carry"]
        self.assertEqual(carry["severity"], "low")
        self.assertEqual(carry["verdict"]["severity"], "low")
        self.assertEqual((self.root / "findings.jsonl").read_bytes(), original)

    def test_verifications_are_scoped_to_the_exact_key(self):
        self.seed(1)
        for index, value in enumerate(("elsewhere.test", ITEM["url"] + "/2", "other", "xss")):
            other = list(KEY)
            other[index] = value
            memory.record_verification(*other, False)
        self.assertTrue(self.decision()["skip"])

    def test_invalidation_removes_only_matching_rollup_entry(self):
        self.seed(1)
        others = [dict(ITEM, severity="low", **change) for change in
                  ({"param": "other"}, {"url": ITEM["url"] + "/2"}, {"vuln_class": "xss"})]
        memory.record_run("old", ["django"], [state.Engagement._key(ITEM)], [ITEM] + others)
        before = memory.rollup(HOST)
        memory.record_verification(*KEY, False)
        self.assertEqual(memory.rollup(HOST), dict(before, confirmed=others))
        memory.record_run("next", [], [state.Engagement._key(ITEM)], [])
        self.assertEqual(memory.rollup(HOST)["confirmed"], others)


class EngineHookTests(MemoryTestCase):
    def runner(self, mock=False, use_memory=True):
        r = engine.Engine.__new__(engine.Engine)
        r.mock, r.use_memory, r.use_metrics = mock, use_memory, False
        r.scope = SimpleNamespace(name="mock" if mock else "new", in_scope=[HOST],
                                  in_scope_host=lambda _: True, reject_reason=lambda _: None)
        r.eng = state.Engagement(str(self.root), r.scope.name)
        r.eng.add_surface([dict(ITEM)])
        r.parallel = r.max_hunts = 1
        r._hunt_agent = lambda _: {"vulnerable": False}
        return r

    def test_unconfirmed_recorded_once_at_report(self):
        self.seed()
        r = self.runner()
        r.hunt()
        self.assertEqual(r.eng.state["confirmed"], [])
        self.assertEqual(self.verifications(), [])
        r.report()
        r.report()
        self.assertEqual([v["real"] for v in self.verifications()], [False])
        self.assertEqual(self.status(), "invalidated")

    def test_confirmed_records_calibrated_severity(self):
        self.seed()
        r = self.runner()
        r._hunt_agent = lambda _: {"vulnerable": True, "severity": "medium"}
        r._validate_agent = lambda _: {"real": True, "severity": "low", "reason": "confirmed"}
        with patch.object(engine.verifier, "capture_exchange"):
            r.hunt()
        r.validate()
        r.report()
        self.assertEqual([(v["real"], v["severity"]) for v in self.verifications()], [(True, "low")])
        self.assertEqual(self.decision()["carry"]["severity"], "low")

    def test_bad_prior_url_does_not_block_an_unrelated_recheck(self):
        self.seed()
        r = self.runner()
        r.hunt()
        r.eng.confirm(dict(ITEM, url="https://[malformed"), {"real": True})
        r.report()
        self.assertEqual([v["real"] for v in self.verifications()], [False])

    def test_recheck_write_error_does_not_break_report(self):
        self.seed()
        r = self.runner()
        r.hunt()
        with patch.object(memory, "record_verification", side_effect=OSError("disk full")) as write:
            self.assertTrue(Path(r.report()).is_file())
        write.assert_called_once()
        self.assertEqual(self.verifications(), [])

    def test_reverify_without_severity_keeps_calibrated_severity(self):
        self.seed(30)
        mid = (self.now - timedelta(days=15)).isoformat()
        with patch.object(memory, "_now", return_value=mid):
            memory.record_verification(*KEY, real=True, severity="low")
        with patch.object(memory, "_now", return_value=self.now.isoformat()):
            memory.record_verification(*KEY, real=True)
        self.assertEqual(self.decision()["carry"]["severity"], "low")

    def test_errored_hunt_does_not_invalidate_stale_finding(self):
        self.seed()
        r = self.runner()
        r._hunt_agent = lambda _: {"vulnerable": False, "errored": True, "error": "rate-limited", "rate_limited": True}
        r.hunt()
        r.report()
        self.assertEqual(self.verifications(), [])
        self.assertEqual(self.status(), "live-stale")

    def test_inconclusive_validate_does_not_invalidate_stale_finding(self):
        self.seed()
        r = self.runner()
        r._hunt_agent = lambda _: {"vulnerable": True, "severity": "high"}
        r._validate_agent = lambda _: {"real": False, "errored": True, "reason": "timeout"}
        with patch.object(engine.verifier, "capture_exchange"):
            r.hunt()
        r.validate()
        r.report()
        self.assertEqual(self.verifications(), [])
        self.assertEqual(self.status(), "live-stale")

    def test_rejected_candidate_invalidates_stale_finding(self):
        self.seed()
        r = self.runner()
        r._hunt_agent = lambda _: {"vulnerable": True, "severity": "high"}
        r._validate_agent = lambda _: {"real": False, "reason": "patched"}
        with patch.object(engine.verifier, "capture_exchange"):
            r.hunt()
        r.validate()
        r.report()
        self.assertEqual([v["real"] for v in self.verifications()], [False])
        self.assertEqual(self.status(), "invalidated")

    def test_mock_and_memory_off_do_not_record(self):
        self.seed()
        for mock, use_memory in ((True, True), (False, False)):
            with self.subTest(mock=mock, use_memory=use_memory):
                r = self.runner(mock, use_memory)
                with patch.object(memory, "skip_decision") as decision:
                    r.hunt()
                decision.assert_not_called()
                r._reverify_keys = {KEY}
                r.report()
                self.assertEqual(self.verifications(), [])


if __name__ == "__main__":
    unittest.main()
