"""Tests for HackerOne node flattening in offensive-osint dashboard.run_h1()."""
import importlib.util
import io
import json
import os
import subprocess
import unittest
from unittest.mock import patch

_DASH = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
    "skills",
    "offensive-osint",
    "scripts",
    "dashboard.py",
)
_spec = importlib.util.spec_from_file_location("osint_dashboard_h1", _DASH)
dashboard = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(dashboard)


class RunH1FlatteningTests(unittest.TestCase):
    def test_flattens_graphql_nodes_and_guards_null_report(self):
        nodes = [
            {
                "severity_rating": "high",
                "total_awarded_amount": 2500,
                "cwe": "CWE-918",
                "votes": 42,
                "team": {"handle": "acme"},
                "reporter": {"username": "alice"},
                "report": {
                    "title": "SSRF in webhook tester",
                    "url": "https://hackerone.com/reports/123456",
                },
            },
            {
                "severity_rating": "low",
                "total_awarded_amount": None,
                "cwe": None,
                "votes": None,
                "team": None,
                "reporter": None,
                "report": None,
            },
        ]
        completed = subprocess.CompletedProcess(
            args=[], returncode=0, stdout=json.dumps(nodes), stderr=""
        )
        with patch.object(dashboard.subprocess, "run", return_value=completed):
            res = dashboard.run_h1({"query": "ssrf"})

        self.assertTrue(res["ok"])
        self.assertEqual(res["count"], 2)

        first = res["results"][0]
        self.assertEqual(first["title"], "SSRF in webhook tester")
        self.assertEqual(first["url"], "https://hackerone.com/reports/123456")
        self.assertEqual(first["severity"], "high")
        self.assertEqual(first["bounty"], 2500)
        self.assertEqual(first["program"], "acme")
        self.assertEqual(first["cwe"], "CWE-918")
        self.assertEqual(first["votes"], 42)
        self.assertEqual(first["reporter"], "alice")

        second = res["results"][1]
        self.assertIsNone(second["title"])
        self.assertIsNone(second["url"])
        self.assertEqual(second["severity"], "low")
        self.assertIsNone(second["bounty"])
        self.assertIsNone(second["program"])
        self.assertEqual(second["votes"], 0)

    def test_preserves_zero_bounty_and_rejects_non_list_json(self):
        nodes = [
            {
                "severity_rating": "medium",
                "total_awarded_amount": 0,
                "cwe": "CWE-79",
                "votes": 0,
                "team": {"handle": "corp"},
                "reporter": {"username": "bob"},
                "report": {"title": "Stored XSS", "url": "https://hackerone.com/reports/99"},
            }
        ]
        completed = subprocess.CompletedProcess(
            args=[], returncode=0, stdout=json.dumps(nodes), stderr=""
        )
        with patch.object(dashboard.subprocess, "run", return_value=completed):
            res = dashboard.run_h1({"query": "xss"})
        self.assertEqual(res["results"][0]["bounty"], 0)
        self.assertEqual(res["results"][0]["votes"], 0)

        bad = subprocess.CompletedProcess(
            args=[], returncode=0, stdout='{"unexpected": true}', stderr=""
        )
        with patch.object(dashboard.subprocess, "run", return_value=bad):
            err_res = dashboard.run_h1({"query": "xss"})
        self.assertFalse(err_res["ok"])


class RunH1ArgvInjectionTests(unittest.TestCase):
    """A value that starts with '-' must stay the value of its option."""

    def _argv(self, params):
        completed = subprocess.CompletedProcess(args=[], returncode=0, stdout="[]", stderr="")
        with patch.object(dashboard.subprocess, "run", return_value=completed) as run:
            dashboard.run_h1(params)
        return run.call_args[0][0]

    def test_dash_prefixed_query_and_program_are_not_separate_argv_items(self):
        argv = self._argv({"query": "--json", "program": "-h"})
        self.assertIn("--query=--json", argv)
        self.assertIn("--program=-h", argv)
        self.assertNotIn("--query", argv)
        self.assertNotIn("--program", argv)
        # no bare user value is left where the child could read it as an option
        self.assertNotIn("-h", argv)

    def test_normal_values_use_the_same_form(self):
        argv = self._argv({"query": " ssrf ", "program": "acme"})
        self.assertIn("--query=ssrf", argv)
        self.assertIn("--program=acme", argv)

    def test_severities_outside_the_known_levels_are_dropped(self):
        argv = self._argv({"severities": ["high", "--top-bounty", "-h", "critical"]})
        i = argv.index("--severity")
        self.assertEqual(argv[i + 1:i + 3], ["high", "critical"])
        self.assertNotIn("--top-bounty", argv)
        self.assertNotIn("-h", argv)
        self.assertNotIn("--severity", self._argv({"severities": ["--json"]}))

    def test_severity_case_and_whitespace_are_normalized(self):
        argv = self._argv({"severities": ["High", " CRITICAL "]})
        i = argv.index("--severity")
        self.assertEqual(argv[i + 1:i + 3], ["high", "critical"])

    def test_child_parser_reads_the_joined_form_as_values(self):
        h1_path = os.path.join(os.path.dirname(_DASH), "h1_reference.py")
        spec = importlib.util.spec_from_file_location("h1_reference_argv", h1_path)
        h1 = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(h1)
        argv = self._argv({"query": "--top-bounty", "program": "-x"})
        seen = {}

        def fake_fetch(args):
            seen["query"], seen["program"] = args.query, args.program
            seen["top_bounty"] = args.top_bounty
            return []

        # network entry points are mocked; only the argparse step is real
        with patch.object(h1, "lookup_program", return_value={"handle": "-x", "_id": "1"}), \
                patch.object(h1, "fetch_all_pages", side_effect=fake_fetch), \
                patch.object(h1.sys, "argv", ["h1_reference.py", *argv[2:]]), \
                patch("sys.stdout", new=io.StringIO()):
            h1.main()
        self.assertEqual(seen["query"], "--top-bounty")
        self.assertEqual(seen["program"], "-x")
        self.assertFalse(seen["top_bounty"])


if __name__ == "__main__":
    unittest.main()
