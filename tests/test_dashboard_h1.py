"""Tests for HackerOne node flattening in offensive-osint dashboard.run_h1()."""
import importlib.util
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


if __name__ == "__main__":
    unittest.main()
