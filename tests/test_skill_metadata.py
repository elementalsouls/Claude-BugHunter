import unittest

from cbh.skill_metadata import frontmatter_text, skill_description


class SkillMetadataTests(unittest.TestCase):
    def test_description_is_read_from_frontmatter_only(self):
        raw = '---\nname: sample\ndescription: "A useful skill"\n---\n\ndescription: body example\n'
        self.assertEqual(skill_description(raw), 'A useful skill')

    def test_body_example_is_not_metadata(self):
        for raw in ('# Sample\ndescription: example\n',
                    '---\nname: sample\n---\ndescription: example\n'):
            with self.subTest(raw=raw):
                self.assertIsNone(skill_description(raw))

    def test_missing_delimiters_are_not_metadata(self):
        for raw in ('---\ndescription: example\n',
                    '---not-frontmatter\ndescription: example\n---\n'):
            with self.subTest(raw=raw):
                self.assertIsNone(frontmatter_text(raw))
                self.assertIsNone(skill_description(raw))

    def test_empty_description_does_not_consume_next_field(self):
        for value in ('', '""', "''"):
            with self.subTest(value=value):
                raw = f'---\ndescription: {value}\nreport_count: 7\n---\n'
                self.assertIsNone(skill_description(raw))

    def test_following_field_does_not_become_description(self):
        raw = '---\ndescription: useful\ncustom-field: example\nTitle: example\n---\n'
        self.assertEqual(skill_description(raw), 'useful')

    def test_crlf_and_single_quotes(self):
        raw = "---\r\nname: sample\r\ndescription: 'Useful skill'\r\n---\r\n"
        self.assertEqual(skill_description(raw), 'Useful skill')

    def test_indented_continuation_stays_inside_frontmatter(self):
        raw = '---\ndescription: first line\n  second line\nname: sample\n---\nbody\n'
        self.assertEqual(skill_description(raw), 'first line\n  second line')


if __name__ == '__main__':
    unittest.main()
