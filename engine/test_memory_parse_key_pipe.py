"""memory._parse_key must take the vuln_class from the LAST field of the tested
key 'url|param|class'. Splitting on the first '|' let a '|' in the URL shift the
fields, so record_run wrote a negatives row with vuln_class 'id|xss'."""
import os
import tempfile
import unittest
from unittest.mock import patch

import memory


class ParseKeyTests(unittest.TestCase):
    def test_plain_key(self):
        self.assertEqual(memory._parse_key("http://t.example/a|id|xss"), ("t.example", "xss"))

    def test_pipe_in_url_path(self):
        self.assertEqual(memory._parse_key("http://t.example/a|b|id|xss"), ("t.example", "xss"))

    def test_pipe_in_url_query(self):
        self.assertEqual(memory._parse_key("http://t.example/a?q=1|2|q|sqli"), ("t.example", "sqli"))

    def test_pipe_in_param(self):
        self.assertEqual(memory._parse_key("http://t.example/a|a|b|idor"), ("t.example", "idor"))

    def test_empty_param(self):
        self.assertEqual(memory._parse_key("http://t.example/a||xss"), ("t.example", "xss"))

    def test_host_only_url_with_pipe_param(self):
        self.assertEqual(memory._parse_key("http://t.example|id|xss"), ("t.example", "xss"))

    def test_fewer_than_three_fields_has_no_class(self):
        self.assertEqual(memory._parse_key("http://t.example/a|id"), ("t.example", ""))
        self.assertEqual(memory._parse_key("http://t.example/a"), ("t.example", ""))
        self.assertEqual(memory._parse_key(""), ("", ""))


class RecordRunTests(unittest.TestCase):
    def test_pipe_in_url_writes_clean_negatives_row(self):
        with tempfile.TemporaryDirectory() as d, \
                patch.dict(os.environ, {"BUGHUNTER_MEMORY_DIR": d}):
            memory.record_run("eng", ["django"], ["http://t.example/a|b|id|xss"], [])
            rows = memory._read(os.path.join(d, "negatives.jsonl"))
        self.assertEqual([(r["host"], r["vuln_class"]) for r in rows], [("t.example", "xss")])


if __name__ == "__main__":
    unittest.main()
