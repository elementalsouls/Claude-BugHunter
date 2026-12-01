#!/usr/bin/env python3
"""
test_identity_rescan.py — the identity dimension and the re-scan phase (Track B).

What these prove, rather than assume:

  1. identity is a real dimension  — the same endpoint under two identities is two
     work items, not a collapsed "already tested" (the state.py gap that made the
     engine unable to re-test a 403 under a freshly captured credential)
  2. a capture is recorded          — an explicit verdict `capability` appends an
     identity to the ledger; vuln_class alone never does (deterministic control flow)
  3. the gated surface is re-queued  — every anon 401/403 item comes back as a work
     item under the new identity, automatically
  4. multi-hop chains run            — a credential found DURING a re-scan drives its
     own re-scan: anon → admin → svc-token → crown-jewel export, unaided
  5. coverage still closes           — every item (every identity) reaches a verdict;
     the hard closure gate is unaffected by the new dimension

Run: python3 engine/test_identity_rescan.py   (or via pytest)
"""
import json
import os
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import closure                       # noqa: E402
from state import Engagement         # noqa: E402

CAP_SEED = "http://localhost:3778"   # the capability-chain fixture seed in engine.py
PHASES = "recon,rank,map,hunt,rescan,validate,report"


def _run_cap_chain(base):
    """Run the capability-chain mock fixture end-to-end; return (state, report)."""
    scope = os.path.join(base, "cap-scope.json")
    json.dump({"name": "cap-chain", "in_scope": ["localhost", "127.0.0.1"],
               "out_of_scope": [], "seeds": [CAP_SEED]},
              open(scope, "w", encoding="utf-8"))
    r = subprocess.run([sys.executable, os.path.join(HERE, "engine.py"), "--scope", scope,
                        "--base", base, "--mock", "--phases", PHASES],
                       capture_output=True, text=True, encoding="utf-8", errors="replace")
    assert r.returncode == 0, f"engine failed:\n{r.stdout}\n{r.stderr}"
    d = os.path.join(base, ".mock", "cap-chain")
    st = json.load(open(os.path.join(d, "state.json"), encoding="utf-8"))
    rep = open(os.path.join(d, "report.md"), encoding="utf-8").read()
    return st, rep


class IdentityDimensionTests(unittest.TestCase):
    def test_same_endpoint_two_identities_is_two_items(self):
        anon = {"url": "https://a.test/admin", "param": "", "vuln_class": "auth-bypass"}
        admin = {**anon, "identity": "admin"}
        with tempfile.TemporaryDirectory() as base:
            e = Engagement(base, "id-dim")
            self.assertEqual(e.add_surface([anon, admin]), 2, "identity must not collapse the dedup")
            self.assertNotEqual(Engagement._key(anon), Engagement._key(admin))
            # anon key is byte-for-byte the historical format (backward compat)
            self.assertEqual(Engagement._key(anon), "https://a.test/admin||auth-bypass")
            self.assertEqual(Engagement._key(admin), "https://a.test/admin||auth-bypass|admin")

    def test_capture_requires_explicit_capability_not_vuln_class(self):
        with tempfile.TemporaryDirectory() as base:
            e = Engagement(base, "cap")
            self.assertTrue(e.add_identity("admin", source="idor@/leak"))
            self.assertFalse(e.add_identity("admin"), "dedup by name")
            self.assertFalse(e.add_identity("anon"), "'anon' is the baseline, never a capture")
            self.assertEqual(e.identity_names(), ["admin"])

    def test_gated_items_requeue_under_identity(self):
        gated = {"url": "https://a.test/x", "param": "", "vuln_class": "idor", "priority": 5}
        with tempfile.TemporaryDirectory() as base:
            e = Engagement(base, "rq")
            e.add_surface([gated])
            e.mark_tested(gated, coverage="clean")
            e.mark_auth_gated(gated, 403)
            self.assertEqual([i["url"] for i in e.auth_gated_items()], ["https://a.test/x"])
            self.assertEqual(e.requeue_under_identity("admin"), 1)
            self.assertEqual(e.requeue_under_identity("admin"), 0, "idempotent")
            clone = next(s for s in e.state["surface"] if s.get("identity") == "admin")
            self.assertGreater(clone["priority"], gated["priority"], "re-scans are biased high")


class RescanChainTests(unittest.TestCase):
    def test_multi_hop_chain_runs_end_to_end(self):
        with tempfile.TemporaryDirectory() as base:
            st, rep = _run_cap_chain(base)

            # (2) both captured identities are in the ledger, in capture order
            self.assertEqual([i["name"] for i in st["identities"]], ["admin", "svc-token"])

            # (1)+(3) the two gated doors were re-queued under the captured identities
            keys = {Engagement._key(s) for s in st["surface"]}
            self.assertIn(f"{CAP_SEED}/admin/service-token||auth-bypass", keys)          # anon
            self.assertIn(f"{CAP_SEED}/admin/service-token||auth-bypass|admin", keys)    # re-scan
            self.assertIn(f"{CAP_SEED}/api/admin/export-all||shadow-api", keys)          # anon
            self.assertIn(f"{CAP_SEED}/api/admin/export-all||shadow-api|svc-token", keys)  # deep hop

            # (4) the crown-jewel export was reached — and only under the chained token,
            # not anonymously and not under admin alone
            export_finds = [f for f in st["confirmed"]
                            if f["url"].endswith("/api/admin/export-all")]
            self.assertTrue(export_finds, "the chained export must be a confirmed finding")
            self.assertEqual(export_finds[0]["identity"], "svc-token")
            self.assertEqual(export_finds[0]["severity"], "critical")

            # the full 3-finding chain confirmed: idor leak → admin token → svc-token export
            classes = {f["vuln_class"] for f in st["confirmed"]}
            self.assertEqual(classes, {"idor", "auth-bypass", "shadow-api"})

            # (5) every discovered pair still reaches a verdict — closure gate intact
            self.assertTrue(closure.coverage_complete(st),
                            f"gaps after chain run: {closure.coverage_gaps(st)}")
            self.assertIn("Coverage: **complete**", rep)

    def test_no_capability_means_no_rescan(self):
        """The existing (capability-free) mock fixture must behave exactly as before:
        rescan is a no-op, nothing is re-queued, coverage still closes."""
        scope = None
        with tempfile.TemporaryDirectory() as base:
            scope = os.path.join(base, "s.json")
            json.dump({"name": "plain", "in_scope": ["localhost", "127.0.0.1"],
                       "out_of_scope": ["admin.localhost"], "seeds": ["http://localhost:3002"]},
                      open(scope, "w", encoding="utf-8"))
            r = subprocess.run([sys.executable, os.path.join(HERE, "engine.py"), "--scope", scope,
                                "--base", base, "--mock", "--phases", PHASES],
                               capture_output=True, text=True, encoding="utf-8", errors="replace")
            self.assertEqual(r.returncode, 0, r.stderr)
            st = json.load(open(os.path.join(base, ".mock", "plain", "state.json"), encoding="utf-8"))
            self.assertEqual(st["identities"], [], "no explicit capability → no identity captured")
            self.assertFalse(any(s.get("identity") for s in st["surface"]), "nothing re-queued")
            self.assertTrue(closure.coverage_complete(st))


if __name__ == "__main__":
    unittest.main(verbosity=2)
