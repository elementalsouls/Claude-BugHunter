#!/usr/bin/env python3
"""_seed_origin must not crash on a malformed port in a seed URL.

urlparse defers port validation to attribute access, so reading `u.port` raises
ValueError on a non-numeric or out-of-range port. A bad seed then aborts the whole
recon phase. A malformed port should fall back to the bare host instead (prior port
handling: #293/#278).
"""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(__file__))
import recon  # noqa: E402
from scope import Scope  # noqa: E402


class SeedOriginPortTests(unittest.TestCase):
    def test_out_of_range_port_falls_back_to_host(self):
        self.assertEqual(recon._seed_origin("https://host:99999/path"), "https://host")

    def test_non_numeric_port_falls_back_to_host(self):
        self.assertEqual(recon._seed_origin("https://host:abc/path"), "https://host")

    def test_valid_port_is_preserved(self):
        self.assertEqual(recon._seed_origin("https://host:8443/v1?x=1"), "https://host:8443")


class SeedOriginIPv6Tests(unittest.TestCase):
    """urlparse returns an IPv6 literal WITHOUT its brackets, so rebuilding the
    netloc from `hostname` produced an invalid authority (`http://::1:8080`) that
    the scope gate rejected — silently skipping platform/OpenAPI recon on IPv6
    seeds (including a local [::1] lab target)."""

    def test_ipv6_with_port_is_bracketed(self):
        self.assertEqual(recon._seed_origin("http://[::1]:8080/api"), "http://[::1]:8080")

    def test_ipv6_without_port_is_bracketed(self):
        self.assertEqual(recon._seed_origin("http://[::1]/"), "http://[::1]")

    def test_full_ipv6_with_port_is_bracketed(self):
        self.assertEqual(recon._seed_origin("https://[2001:db8::1]:8443/v1"),
                         "https://[2001:db8::1]:8443")

    def test_ipv6_with_malformed_port_falls_back_to_bracketed_host(self):
        self.assertEqual(recon._seed_origin("https://[2001:db8::1]:99999/v1"),
                         "https://[2001:db8::1]")

    def test_scope_accepts_the_bracketed_origin(self):
        # the point of the fix: the rebuilt origin must pass the scope gate
        sc = Scope(["::1"], seeds=["http://[::1]:8080/api"])
        self.assertTrue(sc.in_scope_host(recon._seed_origin("http://[::1]:8080/api")))


if __name__ == "__main__":
    unittest.main()
