"""Engine._scope_audit must read the agent's `hosts_contacted` as host names.

The value is model output. A bare string was iterated character by character,
so "evil.com" was audited as 'e', 'v', 'i', ... and the real host never
reached the scope check. A null or object entry made " ".join raise TypeError
in the hunt loop (outside the worker's try), which aborted the whole hunt
phase and dropped the candidate."""
import types
import unittest

import engine as E
from engine import Engine
from scope import Scope


def _audit(scope, hosts_contacted, request=""):
    stub = types.SimpleNamespace(scope=scope)
    return Engine._scope_audit(stub, {"request": request, "evidence": "",
                                      "hosts_contacted": hosts_contacted})


class ScopeAuditHostsContacted(unittest.TestCase):
    def setUp(self):
        self.scope = Scope(["inscope.example.com"])

    def test_list_of_hosts_unchanged(self):
        self.assertEqual(_audit(self.scope, ["inscope.example.com", "evil.com"]), ["evil.com"])
        self.assertEqual(_audit(self.scope, ["inscope.example.com"]), [])

    def test_bare_string_is_a_host_not_characters(self):
        self.assertEqual(_audit(self.scope, "evil.com"), ["evil.com"])
        self.assertEqual(_audit(self.scope, "inscope.example.com"), [])

    def test_comma_or_space_separated_string(self):
        self.assertEqual(_audit(self.scope, "inscope.example.com, evil.com attacker.org"),
                         ["attacker.org", "evil.com"])

    def test_null_entries_do_not_crash(self):
        self.assertEqual(_audit(self.scope, ["inscope.example.com", None, ""]), [])
        self.assertEqual(_audit(self.scope, None), [])

    def test_non_string_entry_fails_closed(self):
        flagged = _audit(self.scope, [{"host": "evil.com"}])
        self.assertEqual(len(flagged), 1)
        self.assertIn("evil.com", flagged[0])
        self.assertEqual(len(_audit(self.scope, [42])), 1)

    def test_url_in_request_still_audited(self):
        self.assertEqual(_audit(self.scope, None, "curl https://evil.com/x"), ["evil.com"])

    def test_contacted_hosts_helper(self):
        self.assertEqual(E._contacted_hosts("a.test"), ["a.test"])
        self.assertEqual(E._contacted_hosts(["a.test", None, " b.test "]), ["a.test", "b.test"])
        self.assertEqual(E._contacted_hosts(()), [])


class HuntLoopSurvivesMalformedHosts(unittest.TestCase):
    """A vulnerable verdict with a malformed hosts_contacted must become a
    flagged candidate, not abort the hunt phase."""

    def test_hunt_records_candidate(self):
        import os
        import tempfile
        from state import Engagement

        import shutil
        d = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, d, ignore_errors=True)
        eng = Engagement(d, "t")
        item = {"url": "https://inscope.example.com/a?id=1", "param": "id", "vuln_class": "idor"}
        eng.add_surface([item])
        logs = []
        eng.log = logs.append
        stub = types.SimpleNamespace(
            scope=Scope(["inscope.example.com"]), eng=eng, max_hunts=5, parallel=1,
            use_memory=False, mock=True, _tech=lambda: [])
        stub._scope_audit = lambda f: Engine._scope_audit(stub, f)
        stub._run_parallel = lambda fn, items: Engine._run_parallel(stub, fn, items)
        stub._record_plants = lambda it, f: Engine._record_plants(stub, it, f)
        stub._hunt_agent = lambda it: {"vulnerable": True, "severity": "high", "evidence": "x",
                                       "request": "GET /a?id=2", "hosts_contacted": ["evil.com", None]}
        Engine.hunt(stub)
        self.assertEqual(len(eng.state["candidates"]), 1)
        self.assertEqual(eng.state["candidates"][0]["scope_warning"], ["evil.com"])
        self.assertEqual(len(eng.state["tested"]), 1)
        self.assertTrue(os.path.isfile(eng.state_path))


if __name__ == "__main__":
    unittest.main()
