#!/usr/bin/env python3
"""Regression tests for the documentation count checker and its CI triggers."""
import re
import unittest
from pathlib import Path
from unittest.mock import patch

import check_doc_counts as counts


class DocCountTests(unittest.TestCase):
    def check_hero(self, skills, commands):
        hero = f"**{skills} skills** · {commands} slash commands · details"
        checks = [check for check in counts.CHECKS if check[3].startswith("hero line")]
        self.assertEqual(len(checks), 2)
        with patch.object(counts, "CHECKS", checks), patch.object(
            counts, "read", return_value=hero
        ):
            return counts.check_assertions({"total": 85, "commands": 17})

    def test_command_count_can_increase(self):
        self.assertEqual(self.check_hero(85, 17), [])

    def test_stale_command_count_is_reported(self):
        errors = self.check_hero(85, 16)
        self.assertEqual(len(errors), 1)
        self.assertIn("says 16 but actual commands count is 17", errors[0])

    def test_stale_skill_count_is_reported(self):
        errors = self.check_hero(84, 17)
        self.assertEqual(len(errors), 1)
        self.assertIn("says 84 but actual total count is 85", errors[0])

    def test_ci_covers_every_checked_file(self):
        workflow = (Path(counts.REPO) / ".github/workflows/doc-count-check.yml").read_text(
            encoding="utf-8"
        )
        required = {check[0] for check in counts.CHECKS} | {
            "README.md",
            "docs/skills.md",
            "skills/**",
            "commands/**",
            "scripts/check_doc_counts.py",
            "scripts/test_doc_counts.py",
            ".github/workflows/doc-count-check.yml",
        }
        # The workflow deliberately uses explicit, quoted path filters for
        # both events. Check that contract without adding a YAML dependency.
        for event in ("pull_request", "push"):
            with self.subTest(event=event):
                block = re.search(
                    rf"^  {event}:\n((?:    .*\n)+)", workflow, re.MULTILINE
                )
                self.assertIsNotNone(block)
                paths = set(re.findall(r'^      - "([^"]+)"$', block.group(1), re.MULTILINE))
                self.assertEqual(required - paths, set())


if __name__ == "__main__":
    unittest.main()
