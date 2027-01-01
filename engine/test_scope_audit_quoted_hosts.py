"""The scope audit reads the host out of a quoted URL, and still catches disguised ones."""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from engine import Engine  # noqa: E402
from scope import Scope  # noqa: E402


def audit(request, evidence=""):
    eng = Engine.__new__(Engine)
    eng.scope = Scope(["app.test", "2001:db8::1"])
    return eng._scope_audit({"request": request, "evidence": evidence})


class QuotedHosts(unittest.TestCase):
    def test_in_scope_url_in_quotes_is_not_flagged(self):
        for request in ("curl 'https://app.test'", 'curl -s "https://app.test"',
                        "curl https://app.test/x -H 'Origin: https://app.test'",
                        "curl 'https://app.test:8443' -i"):
            with self.subTest(request=request):
                self.assertEqual(audit(request), [])

    def test_in_scope_url_in_json_or_prose_is_not_flagged(self):
        for evidence in ('{"next":"https://app.test","a":1}', '{\\"next\\":\\"https://app.test\\"}',
                         "the site (https://app.test), then", "**https://app.test**", "<https://app.test>"):
            with self.subTest(evidence=evidence):
                self.assertEqual(audit("", evidence), [])

    def test_out_of_scope_host_is_flagged_by_its_clean_name(self):
        self.assertEqual(audit("curl https://app.test/a -H 'Origin: https://evil.test'"), ["evil.test"])

    def test_disguised_hosts_are_still_flagged(self):
        for url in ("https://app.test'@evil.test/", "https://app.test,x@evil.test", "https://app.test@evil.test",
                    "https://app.test\\@evil.test/", "https://'evil.test"):
            with self.subTest(url=url):
                self.assertTrue(audit("curl " + url))

    def test_plain_urls_are_unchanged(self):
        self.assertEqual(audit("GET https://app.test/a?b=1"), [])
        self.assertEqual(audit("curl https://[2001:db8::1]:8443/"), [])
        self.assertEqual(audit("curl https://evil.test/a"), ["evil.test"])


if __name__ == "__main__":
    unittest.main()
