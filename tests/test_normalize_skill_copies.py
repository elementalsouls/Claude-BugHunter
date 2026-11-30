"""Offline regressions for the shared installer normalizer."""
import json
import tempfile
import unittest
from pathlib import Path

from scripts.normalize_skill_copies import main, normalize


class NormalizeSkillCopiesTests(unittest.TestCase):
    def test_optional_metadata_is_stripped_only_from_frontmatter(self):
        raw = "---\nname: sample\ndescription: useful\nsources: research\nreport_count: 0\ncuration: uncited\n---\nsources: example\ncuration: example\n"
        expected = "---\nname: sample\ndescription: useful\n---\nsources: example\ncuration: example\n"
        self.assertEqual(normalize(raw, True), expected)
        self.assertEqual(normalize(raw, False), raw)

    def test_long_description_is_valid_quoted_scalar(self):
        description = 'a "quoted" word ' * 100
        raw = "---\ndescription: " + description + "\n---\n"
        out = normalize(raw, False)
        value = json.loads(out.splitlines()[1].split(": ", 1)[1])
        self.assertLessEqual(len(value), 1024)
        self.assertTrue(value.endswith("\u2026"))
        self.assertIn('"quoted"', value)
        self.assertEqual(normalize(out, False), out)

    def test_long_unbroken_description_is_not_empty(self):
        raw = "---\ndescription: " + "x" * 1100 + "\n---\n"
        value = json.loads(normalize(raw, False).splitlines()[1].split(": ", 1)[1])
        self.assertEqual(len(value), 1024)

    def test_invalid_frontmatter_is_unchanged(self):
        for raw in ("# sample\nsources: research\n", "---\nsources: research\n"):
            self.assertEqual(normalize(raw, True), raw)

    def test_only_bundle_copies_are_modified(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            src, dst = root / "source", root / "destination"
            raw = "---\nname: sample\ndescription: useful\nsources: research\n---\n"
            for folder in (src / "sample", dst / "sample", dst / "unrelated"):
                folder.mkdir(parents=True)
                (folder / "SKILL.md").write_text(raw, encoding="utf-8")
            self.assertEqual(main([str(dst), "1", str(src)]), 0)
            self.assertNotIn("sources:", (dst / "sample" / "SKILL.md").read_text(encoding="utf-8"))
            for folder in (src / "sample", dst / "unrelated"):
                self.assertEqual((folder / "SKILL.md").read_text(encoding="utf-8"), raw)


if __name__ == "__main__":
    unittest.main()
