"""`report_count` must equal the distinct report URLs its library file cites.

`docs/disclosed-reports/README.md` states the count is grep-auditable: the
number always equals what a reader can count in the file. Without this check a
count can describe a corpus the file does not carry (`hunt-auth-bypass` said 12
while its library cited 5), which is exactly the drift the convention exists to
make impossible.
"""
import importlib.util
import os
import unittest

_REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
_LS = os.path.join(_REPO, "scripts", "lint_skills.py")
_spec = importlib.util.spec_from_file_location("lint_skills", _LS)
lint_skills = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(lint_skills)


class ReportCountTests(unittest.TestCase):
    def test_matching_count_passes(self):
        self.assertEqual(
            lint_skills.citation_count_errors("hunt-auth-bypass", {"report_count": "5"}),
            [],
        )

    def test_mismatch_is_reported(self):
        errors = lint_skills.citation_count_errors(
            "hunt-auth-bypass", {"report_count": "12"}
        )
        self.assertEqual(len(errors), 1, errors)
        self.assertIn("cites 5 distinct report URLs", errors[0])

    def test_skill_without_a_library_file_is_ignored(self):
        self.assertEqual(
            lint_skills.citation_count_errors("hunt-dispatch", {"report_count": "0"}),
            [],
        )

    def test_missing_count_is_ignored(self):
        self.assertEqual(
            lint_skills.citation_count_errors("hunt-auth-bypass", {}),
            [],
        )


if __name__ == "__main__":
    unittest.main()
