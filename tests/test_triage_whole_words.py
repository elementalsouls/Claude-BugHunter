"""Triage signals match whole words, not fragments of unrelated ones."""
import argparse
import io
import re
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path

from cbh import cli

SIGNALS = {qid: signals for qid, _, signals in cli.TRIAGE_QUESTIONS}


def hit(qid, text):
    return any(cli._signal_hit(s, text.lower()) for s in SIGNALS[qid])


def triage(content):
    with tempfile.TemporaryDirectory() as d:
        p = Path(d) / "finding.md"
        p.write_text(content, encoding="utf-8")
        buf = io.StringIO()
        with redirect_stdout(buf):
            res = cli.cmd_triage(argparse.Namespace(finding=str(p)))
    return res, re.sub(r"\x1b\[[0-9;]*m", "", buf.getvalue())


class WholeWordSignals(unittest.TestCase):
    def test_prose_finding_without_severity_or_impact_is_killed(self):
        res, out = triage("""# Version string on the status page

Target: shop.test is in scope.
Follow the steps below. The page source shows a version, sent as `GET /status HTTP/1.1`.
Any attacker can read it. Not previously reported.
""")
        self.assertIn("✗ Q2", out)
        self.assertIn("✗ Q6", out)
        self.assertEqual(res, 2)

    def test_fragments_do_not_answer_q2(self):
        for text in ("follow the steps below", "the header allows it", "highlighted in red", "lowercase the name"):
            self.assertFalse(hit("Q2", text), text)

    def test_fragments_do_not_answer_q6(self):
        for text in ("view the page source", "the resource loads", "enforce the rule", "metadata: none"):
            self.assertFalse(hit("Q6", text), text)

    def test_telescope_is_not_scope(self):
        self.assertFalse(hit("Q3", "the telescope dashboard"))

    def test_real_severity_wording_still_counts(self):
        for text in ("Severity: low", "**High**", "rated P2.", "high-severity bug", "impact: account takeover"):
            self.assertTrue(hit("Q2", text), text)

    def test_real_impact_wording_still_counts(self):
        for text in ("RCE as root", "unauthenticated-RCE", "leaked credentials", "session-id returned",
                     "hit on abc.interactsh.com", "Set-Cookie: sid=1"):
            self.assertTrue(hit("Q6", text), text)

    def test_plurals_and_joined_words_still_count(self):
        self.assertTrue(hit("Q4", "attackers need nothing"))
        self.assertTrue(hit("Q4", "a stolen session_id"))
        self.assertTrue(hit("Q3", "in_scope host"))

    def test_never_submit_signals_still_kill(self):
        for text in ("self-XSS in the editor", "clickjacking on /help", "missing security headers"):
            self.assertTrue(hit("Q7", text), text)

    def test_previously_reported_is_not_novelty(self):
        for text in ("This was previously reported (#123) and closed as a duplicate.",
                     "previously disclosed on hacktivity", "a previously known issue"):
            self.assertFalse(hit("Q5", text), text)

    def test_negated_previously_still_counts_for_q5(self):
        for text in ("Not previously reported.", "previously unknown", "previously unreported"):
            self.assertTrue(hit("Q5", text), text)


if __name__ == "__main__":
    unittest.main()
