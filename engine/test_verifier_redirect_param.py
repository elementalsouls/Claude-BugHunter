"""Open-redirect corroboration judges the tested parameter, not the first URL in the query."""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import verifier  # noqa: E402


class AnyScope:
    def reject_reason(self, url):
        return None


def judge(query, location, param="next"):
    finding = {"vuln_class": "open-redirect", "url": "https://app.test/go", "param": param,
               "request": f"GET /go?{query}"}
    verifier.capture_exchange(finding, lambda url: (302, {"Location": location}, location, ""), AnyScope())
    return verifier.corroborate(finding)["corroboration"]


REF = "ref=https://app.test/home"
EVIL = "next=https://evil.test/"


class RedirectParam(unittest.TestCase):
    def test_real_redirect_with_an_earlier_url_param_is_confirmed(self):
        self.assertEqual(judge(f"{REF}&{EVIL}", "https://evil.test/"), "confirmed")

    def test_redirect_to_the_other_param_is_not_confirmed(self):
        self.assertEqual(judge(f"{REF}&{EVIL}", "https://app.test/home"), "failed")

    def test_without_a_param_the_external_url_is_the_payload(self):
        for param in ("", None, "absent"):
            with self.subTest(param=param):
                self.assertEqual(judge(f"{REF}&{EVIL}", "https://evil.test/", param), "confirmed")
                self.assertEqual(judge(f"{REF}&{EVIL}", "https://app.test/home", param), "failed")

    def test_single_url_param_is_unchanged(self):
        self.assertEqual(judge(EVIL, "https://evil.test/"), "confirmed")
        self.assertEqual(judge("next=//evil.test/", "//evil.test/"), "confirmed")
        self.assertEqual(judge(EVIL, "https://app.test/"), "failed")

    def test_no_location_or_no_payload_is_failed(self):
        self.assertEqual(judge(EVIL, None), "failed")
        self.assertEqual(judge("next=/home", "/home"), "failed")


if __name__ == "__main__":
    unittest.main()
