"""#301 + #303: two more host parser-differentials.

#301: `_host_of` kept `%XX` in the host, but requests/curl decode it before
connecting, so `adm%69n.example.com` dodged the `admin.example.com` deny yet the
request went to admin. Fail closed on a percent-encoded host.
#303: Python's idna codec is IDNA 2003 and maps ß/ς/ZWJ/ZWNJ away
(straße -> strasse); DNS/curl/requests keep them (straße -> xn--strae-oqa), so a
deny rule in one spelling missed the real host.
"""
import unittest

from scope import Scope, _host_of, _to_alabel


class PercentHost(unittest.TestCase):
    def test_percent_encoded_host_fails_closed(self):
        self.assertEqual(_host_of("http://adm%69n.example.com/"), "")
        s = Scope(["example.com"], ["admin.example.com"])
        self.assertFalse(s.in_scope_host("http://adm%69n.example.com/"))

    def test_ipv6_zone_id_unaffected(self):
        self.assertTrue(_host_of("http://[fe80::1%25eth0]/"))

    def test_percent_in_path_unaffected(self):
        self.assertEqual(_host_of("http://example.com/a%2Fb"), "example.com")


class Idna2008Deviation(unittest.TestCase):
    def test_sharp_s_kept(self):
        self.assertEqual(_to_alabel("straße.example.com"), "xn--strae-oqa.example.com")

    def test_deny_matches_real_host(self):
        s = Scope(["*.example.com"], ["xn--strae-oqa.example.com"])
        self.assertFalse(s.in_scope_host("https://straße.example.com"))

    def test_plain_idn_unchanged(self):
        self.assertEqual(_to_alabel("bücher.de"), "xn--bcher-kva.de")


if __name__ == "__main__":
    unittest.main()
