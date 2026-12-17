"""Unfenced extract_json must not lose the verdict after an unclosed brace. A reply
like `tried payload {x and then {"vulnerable": true}` failed to parse at the first
`{`, and the scan then skipped to the first `}` -- the verdict's own closing brace --
so the verdict was dropped and the item re-ran with no verdict."""
import time
import unittest

from agent import extract_json


class UnclosedBraceTests(unittest.TestCase):
    def test_unclosed_brace_before_verdict(self):
        self.assertEqual(
            extract_json('tried payload {x and then {"vulnerable": true}'),
            {"vulnerable": True},
        )

    def test_unclosed_bracket_before_verdict(self):
        self.assertEqual(
            extract_json('probe [x then {"vulnerable": false, "reason": "waf"}'),
            {"vulnerable": False, "reason": "waf"},
        )

    def test_several_unclosed_braces_before_verdict(self):
        self.assertEqual(
            extract_json('a { b { c {"vulnerable": true, "severity": "high"}'),
            {"vulnerable": True, "severity": "high"},
        )

    def test_last_dict_still_wins(self):
        self.assertEqual(
            extract_json('{ oops {"step": 1} then {"verdict": "confirmed"}'),
            {"verdict": "confirmed"},
        )

    def test_closed_garbled_brace_still_skipped(self):
        self.assertEqual(
            extract_json('example {not-json} then {"vulnerable": true}'),
            {"vulnerable": True},
        )

    def test_truncated_array_tail_is_still_not_a_verdict(self):
        self.assertIsNone(extract_json('[{"vulnerable": false}, {"vulnerable": true'))

    def test_truncated_object_with_inner_dict_is_not_a_verdict(self):
        # the outer object is cut off after a closed inner dict: the inner dict is
        # a fragment, not the verdict
        self.assertIsNone(
            extract_json('{"findings": {"vulnerable": true}, "note": "cut off'))
        self.assertIsNone(
            extract_json('{"findings": {"vulnerable": true}, "extra": '))

    def test_garbled_example_swallowing_a_brace_keeps_verdict(self):
        # the example's open string runs into the verdict; skipping to the
        # example's first "}" still recovers the verdict, as before
        self.assertEqual(
            extract_json('example {"a": "x} then {"vulnerable": true}'),
            {"vulnerable": True},
        )

    def test_garbled_container_inner_dict_is_not_a_verdict(self):
        # trailing text with a stray bracket must not turn an inner dict of a
        # garbled container into the verdict
        self.assertIsNone(
            extract_json('{"findings": {"vulnerable": true},}\nverdict follows ['))
        self.assertIsNone(
            extract_json('{"a": {"vulnerable": true}, "n": oops} see [x]'))

    def test_many_unclosed_braces_stay_fast(self):
        text = "{x " * 200000 + '{"vulnerable": true}'
        t0 = time.time()
        self.assertEqual(extract_json(text), {"vulnerable": True})
        self.assertLess(time.time() - t0, 5)

    def test_long_unclosed_prefix_stays_fast(self):
        text = '{"a": [' + "1, " * 20000 + "x {" * 2000 + '{"vulnerable": true}'
        t0 = time.time()
        extract_json(text)
        self.assertLess(time.time() - t0, 5)


if __name__ == "__main__":
    unittest.main()
