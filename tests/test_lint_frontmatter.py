"""Keep the skill linter and runtime description reader in agreement."""
import tempfile
import unittest
from pathlib import Path

from cbh.skill_metadata import skill_description
from scripts import lint_skills


class FrontmatterValidationTests(unittest.TestCase):
    def lint(self, fields, body="# Sample\n", newline="\n"):
        raw = "\n".join(["---", *fields, "---", body])
        with tempfile.TemporaryDirectory() as tmp:
            skill = Path(tmp) / "sample"
            skill.mkdir()
            (skill / "SKILL.md").write_bytes(raw.replace("\n", newline).encode("utf-8"))
            return lint_skills.lint_skill(str(skill), set())[0]

    def fields(self, description="A useful description for a synthetic sample skill."):
        return ["name: sample", f"description: {description}", "sources: public_research"]

    def test_duplicate_keys_are_errors(self):
        for key, value in (("name", "sample"), ("description", "another description"),
                           ("sources", "public_research"), ("report_count", "2")):
            with self.subTest(key=key):
                fields = self.fields()
                if key == "report_count":
                    fields.append("report_count: 1")
                fields.append(f"{key}: {value}")
                self.assertIn(f"duplicate frontmatter key(s): {key}",
                              " ".join(self.lint(fields)))

    def test_duplicate_descriptions_are_not_used_by_runtime(self):
        raw = "---\ndescription: first\ndescription: second\n---\n"
        self.assertIsNone(skill_description(raw))

    def test_body_keys_are_not_duplicates(self):
        self.assertEqual(self.lint(self.fields(), body="description: example\nname: example\n"), [])

    def test_invalid_opening_delimiter_is_rejected(self):
        _, _, error = lint_skills.split_frontmatter("---not-a-delimiter\nname: sample\n---\n")
        self.assertIsNotNone(error)

    def test_indented_delimiter_is_not_the_closing_delimiter(self):
        _, _, error = lint_skills.split_frontmatter("---\nname: sample\n  ---\n")
        self.assertIsNotNone(error)

    def test_empty_quoted_description_is_rejected(self):
        for value in ('""', "''", '"   "'):
            with self.subTest(value=value):
                self.assertIn("missing \x60description\x60", " ".join(self.lint(self.fields(value))))

    def test_description_length_excludes_outer_quotes(self):
        self.assertEqual(self.lint(self.fields('"' + "a" * 1024 + '"')), [])
        self.assertIn("1025 chars > 1024", " ".join(self.lint(self.fields('"' + "a" * 1025 + '"'))))

    def test_continuation_counts_towards_description_limit(self):
        fields = self.fields("a" * 1000)
        fields.insert(2, "  " + "b" * 50)
        self.assertIn("chars > 1024", " ".join(self.lint(fields)))

    def test_valid_crlf_frontmatter(self):
        self.assertEqual(self.lint(self.fields(), newline="\r\n"), [])


if __name__ == "__main__":
    unittest.main()
