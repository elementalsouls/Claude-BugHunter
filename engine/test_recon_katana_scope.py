"""katana must crawl only hosts the engagement scope admits.

katana defaults to `-fs rdn` (the seed's registered domain plus every
subdomain), so crawling `https://app.example.com` actively requests an excluded
sibling such as `https://internal.example.com`; _katana_urls only filtered the
output after the crawl. These tests pin the crawl scope passed to the tool.
"""
import re
import types
import unittest
from unittest import mock

import recon
from scope import Scope


def _katana_invocations(scope):
    calls = []

    def fake_run(args, **kw):
        calls.append(list(args))
        return types.SimpleNamespace(stdout="")

    with mock.patch.object(recon, "which", return_value="/usr/bin/katana"), \
         mock.patch("subprocess.run", side_effect=fake_run):
        recon._katana_urls(scope, log=lambda *a: None)
    return calls


def _flag(args, name):
    return args[args.index(name) + 1] if name in args else None


class KatanaCrawlScopeTests(unittest.TestCase):
    def test_narrow_scope_does_not_use_registered_domain(self):
        scope = Scope(["app.example.com"], seeds=["https://app.example.com/"])
        args = _katana_invocations(scope)[0]
        field_scope = _flag(args, "-fs")
        self.assertIsNotNone(field_scope, "katana got no -fs; it defaults to rdn")
        self.assertNotIn(field_scope, ("rdn", "dn"))
        self.assertIsNotNone(re.search(field_scope, "app.example.com"))
        self.assertIsNotNone(re.search(field_scope, "api.app.example.com"))
        self.assertIsNone(re.search(field_scope, "api.example.com"),
                          "crawler may request an out-of-scope sibling")

    def test_broad_scope_keeps_in_scope_subdomains(self):
        scope = Scope(["*.example.com"], seeds=["https://app.example.com/"])
        args = _katana_invocations(scope)[0]
        field_scope = _flag(args, "-fs")
        self.assertIsNotNone(re.search(field_scope, "api.example.com"))
        self.assertIsNone(re.search(field_scope, "example.com"),
                          "a wildcard rule does not admit the apex")
        self.assertIsNone(_flag(args, "-cos"))

    def test_deny_rule_is_passed_as_crawl_out_scope(self):
        scope = Scope(["*.example.com"], out_of_scope=["internal.example.com"],
                      seeds=["https://app.example.com/"])
        args = _katana_invocations(scope)[0]
        self.assertIsNotNone(re.search(_flag(args, "-fs"), "api.example.com"))
        out_scope = _flag(args, "-cos")
        self.assertIsNotNone(out_scope, "deny rule not enforced during the crawl")
        self.assertIsNotNone(re.search(out_scope, "https://internal.example.com/admin"))
        self.assertIsNotNone(re.search(out_scope, "https://a.internal.example.com/x"))
        self.assertIsNone(re.search(out_scope, "https://api.example.com/"))

    def test_untranslatable_rule_falls_back_to_exact_seed_host(self):
        cases = [
            (Scope([r"re:^lab[0-9]+\.acme\.io$"], seeds=["https://lab1.acme.io/"])),
            (Scope(["10.0.0.0/8"], seeds=["http://10.1.2.3:8080/"])),
            (Scope(["*.example.com"], out_of_scope=[r"re:^admin\.example\.com$"],
                   seeds=["https://app.example.com/"])),
            (Scope(["*.example.com"], out_of_scope=["10.0.0.0/8"],
                   seeds=["https://app.example.com/"])),
        ]
        for scope in cases:
            with self.subTest(rules=scope.in_scope, deny=scope.out_of_scope):
                args = _katana_invocations(scope)[0]
                self.assertEqual(_flag(args, "-fs"), "fqdn")
                self.assertIsNone(_flag(args, "-cos"))

    def test_oversized_rule_set_falls_back_to_exact_host(self):
        rules = ["host%04d.example.com" % i for i in range(500)]
        scope = Scope(rules, seeds=["https://host0000.example.com/"])
        args = _katana_invocations(scope)[0]
        self.assertEqual(_flag(args, "-fs"), "fqdn")

    def test_every_seed_is_scope_restricted(self):
        scope = Scope(["*.example.com"], seeds=["https://one.example.com/",
                                                "https://two.example.com/"])
        calls = _katana_invocations(scope)
        self.assertEqual(len(calls), 2)
        for args in calls:
            self.assertIsNotNone(_flag(args, "-fs"))

    def test_out_of_scope_seed_is_not_crawled(self):
        scope = Scope(["app.example.com"], seeds=["https://evil.example.com/"])
        self.assertEqual(_katana_invocations(scope), [])


if __name__ == "__main__":
    unittest.main()
