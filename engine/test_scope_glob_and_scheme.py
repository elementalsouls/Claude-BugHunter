"""Regression tests for curl URL-globbing out-of-scope bypasses and non-HTTP/WS
scheme rejection in scope._host_of."""
import unittest

from scope import Scope, _host_of


class ScopeGlobAndSchemeTests(unittest.TestCase):
    def test_curl_glob_hosts_cannot_bypass_out_of_scope_deny_wins(self):
        scope = Scope(in_scope=["example.com"], out_of_scope=["admin.example.com"])
        self.assertFalse(scope.in_scope_host("https://admin.example.com/"))
        for bypass in (
            "https://{admin,www}.example.com/",
            "https://sub.{admin,www}.example.com/",
            "http://{prod,staging}.example.com/oauth",
            "{admin,www}.example.com",
            "https://app[1-9].example.com/",
            "[1-9].example.com",
            "https://evil[example.com].attacker.com/",
        ):
            with self.subTest(bypass=bypass):
                self.assertEqual(_host_of(bypass), "")
                self.assertFalse(scope.in_scope_host(bypass))
                self.assertEqual(scope.reject_reason(bypass), "could not parse host")

    def test_non_http_ws_schemes_fail_closed(self):
        scope = Scope(in_scope=["example.com", "localhost", "127.0.0.1", "2001:db8::1"])
        for bad in (
            "gopher://example.com:6379/_FLUSHALL",
            "dict://127.0.0.1:11211/stats",
            "file://localhost/etc/passwd",
            "ftp://example.com/pub/secret.txt",
            "ldap://example.com:389/",
            "javascript://example.com/%0aalert(1)",
            "GOPHER://[2001:db8::1]:6379/_INFO",
        ):
            with self.subTest(bad=bad):
                self.assertEqual(_host_of(bad), "")
                self.assertFalse(scope.in_scope_host(bad))
                self.assertEqual(scope.reject_reason(bad), "could not parse host")

    def test_http_and_ws_schemes_remain_allowed(self):
        scope = Scope(in_scope=["example.com", "localhost", "127.0.0.1"])
        for allowed in (
            "https://example.com/",
            "HTTPS://example.com/api",
            "http://127.0.0.1:8080/",
            "wss://example.com/ws",
            "ws://localhost:3000/socket",
        ):
            with self.subTest(allowed=allowed):
                self.assertTrue(scope.in_scope_host(allowed))

    def test_bracketed_and_bare_ipv6_literals_still_canonicalize(self):
        scope = Scope(in_scope=["2001:db8::/32"], out_of_scope=["https://[2001:0db8::1]:8443/"])
        self.assertFalse(scope.in_scope_host("https://[2001:db8::1]:8443/"))
        self.assertFalse(scope.in_scope_host("2001:0db8::1"))
        self.assertTrue(scope.in_scope_host("https://[2001:0db8::2]:8443/"))
        self.assertTrue(scope.in_scope_host("2001:0db8::2%eth0"))


if __name__ == "__main__":
    unittest.main()
