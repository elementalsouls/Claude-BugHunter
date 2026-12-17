"""An unclosed code fence swallows the rest of a skill file into one code block
(`skills/offensive-osint/references/specialized-osint.md` lost its "Cryptocurrency
OSINT" section that way). The linter reports it.
"""
import glob
import importlib.util
import os
import unittest

_REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
_LS = os.path.join(_REPO, "scripts", "lint_skills.py")
_spec = importlib.util.spec_from_file_location("lint_skills", _LS)
lint_skills = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(lint_skills)


class FenceErrorTests(unittest.TestCase):
    def test_balanced_fences_pass(self):
        self.assertEqual(lint_skills.fence_errors("s", "a\n```bash\nls\n```\nb\n"), [])

    def test_unclosed_fence_is_reported_at_its_opening_line(self):
        errors = lint_skills.fence_errors("s", "intro\n```bash\nls\n\n## Next section\n")
        self.assertEqual(len(errors), 1, errors)
        self.assertIn("s:2:", errors[0])

    def test_other_fence_kind_inside_a_block_is_text(self):
        self.assertEqual(lint_skills.fence_errors("s", "````md\n```bash\nls\n```\n````\n"), [])
        self.assertEqual(lint_skills.fence_errors("s", "~~~\n```\n~~~\n"), [])

    def test_closing_fence_must_be_as_long_as_the_opener(self):
        self.assertEqual(len(lint_skills.fence_errors("s", "````\ncode\n```\n")), 1)


class RepoFenceTests(unittest.TestCase):
    def test_every_skill_file_closes_its_fences(self):
        errors = []
        for path in sorted(glob.glob(os.path.join(_REPO, "skills", "**", "*.md"), recursive=True)):
            with open(path, encoding="utf-8") as fh:
                errors += lint_skills.fence_errors(os.path.relpath(path, _REPO), fh.read())
        self.assertEqual(errors, [])


if __name__ == "__main__":
    unittest.main()
