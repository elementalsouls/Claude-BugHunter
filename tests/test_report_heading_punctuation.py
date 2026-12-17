"""cbh report must read a section whose heading ends in punctuation.

The heading pattern allowed only a space or the end of the line after the
section keyword, so "## Summary:", "## Impact:" and "## Remediation:" (a common
way to write notes) and "## Proof-of-Concept" were not recognised. Those
sections were dropped and the draft said "(fill in)" in their place.
"""
import unittest

from cbh import cli

NOTES = """# IDOR on invoice download

## Summary:
Any signed-in user can read any invoice.

## Proof-of-Concept
curl -s https://billing.acme.test/api/invoices/1002

## Impact:
Billing data of every customer.

## Remediation:
Check that the invoice belongs to the caller.
"""


class ReportHeadingPunctuationTests(unittest.TestCase):
    def setUp(self):
        self.md = cli.parse_finding_metadata(NOTES)

    def test_colon_after_the_keyword(self):
        self.assertEqual(self.md["summary"], "Any signed-in user can read any invoice.")
        self.assertEqual(self.md["impact"], "Billing data of every customer.")
        self.assertEqual(self.md["remediation"], "Check that the invoice belongs to the caller.")

    def test_hyphen_after_the_keyword(self):
        self.assertEqual(self.md["steps"], "curl -s https://billing.acme.test/api/invoices/1002")

    def test_draft_carries_the_sections(self):
        draft = cli.render_report(self.md, "h1")
        self.assertIn("## Impact\nBilling data of every customer.", draft)
        self.assertNotIn("(fill in", draft.split("## Summary", 1)[1])

    def test_keyword_inside_a_longer_word_still_does_not_match(self):
        for heading in ("## Stepsister", "## Impacted users", "## Fixed in 2.1", "## Summary_old"):
            md = cli.parse_finding_metadata(f"# T\n\n{heading}\nbody\n")
            self.assertEqual((md["steps"], md["impact"], md["remediation"], md["summary"]),
                             ("", "", "", ""), heading)

    def test_plural_and_spaced_headings_still_match(self):
        md = cli.parse_finding_metadata("# T\n\n## Recommendations\nRotate it.\n\n"
                                        "## Steps to reproduce\n1. Open it.\n")
        self.assertEqual(md["remediation"], "Rotate it.")
        self.assertEqual(md["steps"], "1. Open it.")


if __name__ == "__main__":
    unittest.main()
