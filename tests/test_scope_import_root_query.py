"""A query string on the root path must not make an asset path-limited.

`https://legacy.shop.test?lang=en` and `https://legacy.shop.test/#/login` were
whole-host rules, but `https://legacy.shop.test/?lang=en` was filed as a path
exclusion "/?lang=en". On the out-of-scope side that wrote no deny rule at all,
so the host stayed testable under an in-scope `*.shop.test` wildcard.
"""
import unittest

from cbh import scope_import as si

HOST_RULE = si.exact_rule("legacy.shop.test")


class RootQueryTests(unittest.TestCase):
    def test_out_of_scope_root_with_query_is_a_deny_rule(self):
        e = si.classify("https://legacy.shop.test/?lang=en", "URL", "out")
        self.assertEqual((e.status, e.rules), ("rule", [HOST_RULE]))

    def test_in_scope_root_with_query_is_a_rule(self):
        e = si.classify("https://legacy.shop.test/?utm_source=program", "URL", "in")
        self.assertEqual((e.status, e.rules), ("rule", [HOST_RULE]))

    def test_all_root_spellings_agree(self):
        for token in ("https://legacy.shop.test?lang=en", "https://legacy.shop.test/?lang=en",
                      "https://legacy.shop.test/?", "https://legacy.shop.test/#/login",
                      "https://legacy.shop.test/?lang=en#top", "legacy.shop.test/*?x=1"):
            self.assertEqual(si._parse_token(token, "out"), ([HOST_RULE], ""), token)

    def test_wildcard_root_with_query_is_whole_host(self):
        self.assertEqual(si._parse_token("https://*.shop.test/?x=1", "out"), (["*.shop.test"], ""))

    def test_ip_root_with_query_is_whole_host(self):
        self.assertEqual(si._parse_token("http://203.0.113.7/?debug=1", "out"), (["203.0.113.7"], ""))

    def test_real_path_with_query_stays_path_limited(self):
        rules, why = si._parse_token("https://legacy.shop.test/admin?tab=users", "out")
        self.assertEqual(rules, [])
        self.assertEqual(why, "path:/admin|" + HOST_RULE)
        e = si.classify("https://legacy.shop.test/admin?tab=users", "URL", "out")
        self.assertEqual(e.status, "review")
        self.assertEqual(e.paths, ["/admin"])

    def test_pasted_text_out_of_scope_root_with_query(self):
        p = si.program_from_text("Out of scope\nhttps://legacy.shop.test/?lang=en\n")
        self.assertEqual([(e.status, e.rules) for e in p.entries], [("rule", [HOST_RULE])])


if __name__ == "__main__":
    unittest.main()
