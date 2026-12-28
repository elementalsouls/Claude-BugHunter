"""Pasted program text: a scope heading written as a full sentence still opens its list."""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from cbh import scope_import as si  # noqa: E402


def sides(text):
    """{identifier: side} for the entries that became rules."""
    p = si.program_from_text(text, "acme")
    return {e.raw: e.side for e in p.entries if e.status == "rule"}


class LongLabels(unittest.TestCase):
    def test_long_out_label_makes_deny_rules(self):
        for label in ("The following assets are out of scope:",
                      "**The following assets are out of scope:**",
                      "The following domains are considered out of scope",
                      "The following assets are out of scope for this program:",
                      "The following targets are explicitly not in scope:"):
            with self.subTest(label=label):
                got = sides(f"In scope\n*.example.test\n\n{label}\npartner.test\nadmin.example.test\n")
                self.assertEqual(got, {"*.example.test": "in", "partner.test": "out",
                                       "admin.example.test": "out"})

    def test_long_markdown_heading_keeps_the_deny_rules(self):
        got = sides("# In scope\n- *.example.test\n\n"
                    "# The following targets are out of scope\n- admin.example.test\n")
        self.assertEqual(got.get("admin.example.test"), "out")

    def test_long_in_label_closes_the_out_list(self):
        got = sides("Out of scope\nadmin.example.test\n\n"
                    "The following domains and subdomains are in scope:\napp.example.test\n")
        self.assertEqual(got, {"admin.example.test": "out", "app.example.test": "in"})

    def test_sentence_about_scope_does_not_switch_the_list(self):
        for line in ("- Reports from automated scanners are always out of scope",
                     "Anything we do not own is out of scope for us"):
            with self.subTest(line=line):
                got = sides(f"In scope\n{line}\napp.example.test\n")
                self.assertEqual(got, {"app.example.test": "in"})

    def test_heading_with_both_phrases_is_not_guessed(self):
        self.assertIsNone(si._text_label(
            "The following domains are in scope, everything else is out of scope:"))
        self.assertIsNone(si._text_label("Rate limits for all in scope assets are listed here:"))

    def test_short_labels_are_unchanged(self):
        for label, want in (("In scope (12)", "in"), ("Out of scope", "out"),
                            ("The following are out of scope:", "out"), ("Rewards", "other")):
            with self.subTest(label=label):
                self.assertEqual(si._text_label(label), want)


if __name__ == "__main__":
    unittest.main()
