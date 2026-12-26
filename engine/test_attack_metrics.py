"""attack_metrics: leak-proof-by-construction per-operator metrics.

Hard guarantees under test:
  - Stores ONLY generic counters keyed by (stack_sig, vuln_class, technique).
  - A host / url / payload-shaped value is rejected fail-closed — nothing written.
  - Nothing in the store file is ever a host, url, path, or body.
  - rank() returns advisory hit-rate ordering; it computes, it does not fire.
"""
import json
import os
import tempfile
import unittest
from unittest.mock import patch

import attack_metrics as AM


class _Store(unittest.TestCase):
    def setUp(self):
        self._d = tempfile.TemporaryDirectory()
        self.addCleanup(self._d.cleanup)
        self._env = patch.dict(os.environ, {"BUGHUNTER_METRICS_DIR": self._d.name})
        self._env.start()
        self.addCleanup(self._env.stop)

    def _file(self):
        p = os.path.join(self._d.name, "metrics.json")
        return open(p, encoding="utf-8").read() if os.path.exists(p) else ""


class UpdateRankTests(_Store):
    def test_update_then_rank_by_hit_rate(self):
        AM.update("django|nginx", "idor", attempts=10, successes=4)
        AM.update("django|nginx", "sqli", attempts=10, successes=1)
        AM.update("django|nginx", "xss", attempts=4, successes=3)
        ranked = AM.rank("django|nginx")
        order = [(r["vuln_class"], r["hit_rate"]) for r in ranked]
        # xss .75 > idor .4 > sqli .1
        self.assertEqual([c for c, _ in order], ["xss", "idor", "sqli"])
        self.assertAlmostEqual(order[0][1], 0.75)

    def test_update_accumulates(self):
        AM.update("rails", "idor", attempts=2, successes=1)
        AM.update("rails", "idor", attempts=3, successes=2)
        r = AM.rank("rails")[0]
        self.assertEqual((r["attempts"], r["successes"]), (5, 3))

    def test_rank_unknown_stack_is_empty(self):
        AM.update("django", "idor", attempts=1, successes=1)
        self.assertEqual(AM.rank("laravel"), [])


class LeakProofTests(_Store):
    def test_host_shaped_values_rejected_failclosed(self):
        # a url / host / path must never be accepted — write nothing, return False
        self.assertFalse(AM.update("django", "idor", attempts=1, technique="http://victim.example/x"))
        self.assertFalse(AM.update("victim.example.com", "idor", attempts=1))
        self.assertFalse(AM.update("django", "GET /etc/passwd", attempts=1))
        self.assertFalse(AM.update("10.0.0.5", "idor", attempts=1))
        self.assertFalse(AM.update("django", "idor", attempts=1, technique="id=../../x"))
        self.assertEqual(self._file(), "")   # nothing written at all

    def test_valid_write_contains_no_target_data(self):
        AM.update("django|nginx", "idor", attempts=3, successes=1, technique="sequential-id")
        blob = self._file()
        for bad in ("http", "://", "/", "victim", ".com", "passwd", "id="):
            self.assertNotIn(bad, blob, f"target-shaped token {bad!r} leaked into store")

    def test_update_from_run_aggregates_by_class_no_host(self):
        tested = ["http://a.example/x?id=1|id|idor",
                  "http://a.example/s?q=1|q|xss",
                  "http://a.example/p?id=2|id|idor"]
        confirmed = [{"vuln_class": "idor", "url": "http://a.example/x?id=1"}]
        AM.update_from_run("django", tested, confirmed)
        blob = self._file()
        self.assertNotIn("a.example", blob)
        self.assertNotIn("http", blob)
        ranked = {r["vuln_class"]: r for r in AM.rank("django")}
        self.assertEqual(ranked["idor"]["attempts"], 2)
        self.assertEqual(ranked["idor"]["successes"], 1)
        self.assertEqual(ranked["xss"]["attempts"], 1)
        self.assertEqual(ranked["xss"]["successes"], 0)

    def test_stack_sig_with_single_dot_tech_token_is_allowed(self):
        # legitimate tech fingerprints (asp.net, node.js) must still work
        self.assertTrue(AM.update("asp.net|iis", "deserialization", attempts=1, successes=1))

    def test_multi_label_host_in_stack_sig_rejected(self):
        self.assertFalse(AM.update("api.victim.co.uk", "idor", attempts=1))

    def test_long_stack_sig_of_valid_tech_tokens_is_allowed(self):
        # Six common techs join to >60 chars; every token is generic on its own.
        sig = AM._stack_sig(["Amazon Web Services", "Cloudflare", "Django",
                             "Google Analytics", "Nginx:1.25.3", "React:18.2"])
        self.assertGreater(len(sig), 60)
        self.assertTrue(AM.update(sig, "idor", attempts=2, successes=1))
        self.assertEqual([(r["vuln_class"], r["attempts"], r["successes"])
                          for r in AM.rank(sig)], [("idor", 2, 1)])

    def test_long_stack_sig_is_bounded(self):
        sig = "|".join("tech%03d" % i for i in range(100))
        self.assertGreater(len(sig), AM._MAX_STACK_SIG_LEN)
        self.assertFalse(AM.update(sig, "idor", attempts=1))
        self.assertEqual(self._file(), "")

    def test_long_stack_sig_with_host_token_still_rejected(self):
        sig = "amazon-web-services|cloudflare|django|google-analytics|api.victim.co.uk"
        self.assertGreater(len(sig), 60)
        self.assertFalse(AM.update(sig, "idor", attempts=1))
        self.assertEqual(self._file(), "")

    def test_long_class_and_technique_still_capped_at_60(self):
        self.assertFalse(AM.update("nginx", "a" * 41, attempts=1))
        self.assertFalse(AM.update("nginx", "idor", technique="a" * 61, attempts=1))

    def test_run_with_long_stack_sig_is_recorded(self):
        sig = AM._stack_sig(["Amazon Web Services", "Cloudflare", "Django",
                             "Google Analytics", "Nginx:1.25.3", "React:18.2"])
        self.assertTrue(AM.update_from_run(sig, ["http://a.example/x?id=1|id|idor"],
                                           [{"vuln_class": "idor"}]))
        self.assertEqual(len(AM.rank(sig)), 1)
        self.assertNotIn("a.example", self._file())


class StackSigTests(_Store):
    """_stack_sig turns the raw fingerprints recon stores into generic tech names."""

    def test_header_and_httpx_values_reduce_to_tech_names(self):
        cases = {
            ("nginx/1.18.0",): "nginx",
            ("Microsoft-IIS/10.0", "ASP.NET"): "asp.net|microsoft-iis",
            ("Apache/2.4.41 (Ubuntu)", "PHP/8.1.2"): "apache|php",
            ("Nginx:1.18.0", "PHP:8.1"): "nginx|php",
            ("Amazon Web Services", "HSTS"): "amazon-web-services|hsts",
            ("PHP 8.1",): "php",
            ("cloudflare", "Next.js"): "cloudflare|next.js",
        }
        for tech, sig in cases.items():
            with self.subTest(tech=tech):
                self.assertEqual(AM._stack_sig(list(tech)), sig)
                self.assertTrue(AM._generic(sig, "stack"))

    def test_same_tech_different_versions_share_a_signature(self):
        self.assertEqual(AM._stack_sig(["nginx/1.18.0"]), AM._stack_sig(["nginx/1.25.3"]))

    def test_target_shaped_tokens_are_dropped_not_stored(self):
        sig = AM._stack_sig(["nginx/1.18.0", "api.victim.co.uk", "10.0.0.5", "a b@c"])
        self.assertEqual(sig, "nginx")

    def test_run_with_versioned_server_header_is_recorded(self):
        # A real recon stack used to be refused whole, so --use-metrics never recorded.
        sig = AM._stack_sig(["nginx/1.18.0", "PHP/8.1.2"])
        AM.update_from_run(sig, ["http://a.example/x?id=1|id|idor"], [{"vuln_class": "idor"}])
        ranked = AM.rank(AM._stack_sig(["nginx/1.25.3", "PHP/8.2.0"]))
        self.assertEqual([(r["vuln_class"], r["attempts"], r["successes"]) for r in ranked],
                         [("idor", 1, 1)])
        self.assertNotIn("a.example", self._file())


if __name__ == "__main__":
    unittest.main()
