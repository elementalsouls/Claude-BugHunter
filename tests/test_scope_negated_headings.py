"""A "Not in scope" heading opens the exclusion list, never the allow list."""
import os
import sys
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path[:0] = [ROOT, os.path.join(ROOT, "engine")]

import scope  # noqa: E402
from cbh import scope_import as si  # noqa: E402


def load_md(text):
    with tempfile.TemporaryDirectory() as d:
        path = os.path.join(d, "scope.md")
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(text)
        return scope._scope_from_md(path)


NEGATED = ("Not in scope", "Not-in-scope", "Not in scope:", "Assets not in scope",
           "Not in scope assets", "Hosts not currently in scope", "No longer in scope")


class NegatedHeadings(unittest.TestCase):
    def test_hosts_under_not_in_scope_are_denied(self):
        s = load_md("## In scope\n- example.test\n\n"
                    "## Not in scope\n- admin.example.test\n- partner.test\n")
        self.assertTrue(s.in_scope_host("app.example.test"))
        self.assertFalse(s.in_scope_host("admin.example.test"))
        self.assertFalse(s.in_scope_host("partner.test"))

    def test_every_negated_form_is_out(self):
        for label in NEGATED:
            with self.subTest(label=label):
                self.assertEqual(scope._section_of("## " + label), "out")
                self.assertEqual(si._section_kind("## " + label), "out")
                self.assertEqual(si._text_label(label), "out")

    def test_import_does_not_write_allow_rules_under_not_in_scope(self):
        p = si.program_from_text("In scope\napp.example.test\n\n"
                                 "Out of scope\nadmin.example.test\n", "acme")
        merged = si.merge("# Scope\n\n## Not in scope\n\n- old.example.test\n", p)
        s = load_md(merged)
        self.assertTrue(s.in_scope_host("app.example.test"))
        self.assertFalse(s.in_scope_host("admin.example.test"))
        self.assertFalse(s.in_scope_host("old.example.test"))

    def test_plain_labels_are_unchanged(self):
        for label, side in (("In scope", "in"), ("Targets in scope", "in"), ("In-scope (web)", "in"),
                            ("Out of scope", "out"), ("Assets out-of-scope", "out")):
            with self.subTest(label=label):
                self.assertEqual(scope._section_of("## " + label), side)
                self.assertEqual(si._section_kind("## " + label), side)

    def test_mention_mid_sentence_opens_no_section(self):
        self.assertIsNone(scope._section_of("## Recon hosts - VERIFY in-scope before testing"))
        self.assertIsNone(scope._section_of("## Hosts not in scope yet - ask first"))


if __name__ == "__main__":
    unittest.main()
