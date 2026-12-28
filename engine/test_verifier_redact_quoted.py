"""A quoted secret is redacted up to its closing quote, not to the first space or comma."""
import json
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import verifier  # noqa: E402

MASK = "[REDACTED-SECRET]"


class QuotedValues(unittest.TestCase):
    def test_whole_json_value_is_redacted(self):
        for secret in ("correct horse battery", "Tr0ub4dor,xkcd", "p4ss&word=1", "abc]def}ghi", 'ab"cdSECRET',
                       "back\\slash end"):
            with self.subTest(secret=secret):
                body = json.dumps({"user": "amy", "password": secret, "id": 7})
                out = verifier._redact(body)
                self.assertEqual(json.loads(out), {"user": "amy", "password": MASK, "id": 7})

    def test_single_quoted_value_is_redacted(self):
        self.assertEqual(verifier._redact("password = 'my pass phrase';"), f"password = '{MASK}';")

    def test_value_already_masked_is_not_masked_twice(self):
        body = '{"token":"AKIA' + "A" * 16 + '"}'
        self.assertEqual(verifier._redact(body), f'{{"token":"{MASK}"}}')

    def test_captured_excerpt_does_not_keep_the_tail(self):
        class AnyScope:
            def reject_reason(self, url):
                return None
        finding = {"vuln_class": "idor", "url": "https://app.test/u", "request": "GET /u?id=2"}
        body = '{"password":"correct horse battery"}'
        verifier.capture_exchange(finding, lambda url: (200, {}, None, body), AnyScope())
        self.assertNotIn("battery", finding["exchange"]["body_excerpt"])

    def test_unquoted_and_unclosed_values_are_unchanged(self):
        self.assertEqual(verifier._redact("password=hunter22&x=1"), f"password={MASK}&x=1")
        self.assertEqual(verifier._redact('{"password":"hunter22'), f'{{"password":"{MASK}')
        self.assertEqual(verifier._redact('{"user_token_count":"12 34"}'), '{"user_token_count":"12 34"}')
        self.assertEqual(verifier._redact('{"password":"","id":7}'), '{"password":"","id":7}')


if __name__ == "__main__":
    unittest.main()
