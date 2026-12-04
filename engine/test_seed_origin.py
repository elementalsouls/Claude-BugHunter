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


class SeedOriginPortTests(unittest.TestCase):
    def test_out_of_range_port_falls_back_to_host(self):
        self.assertEqual(recon._seed_origin("https://host:99999/path"), "https://host")

    def test_non_numeric_port_falls_back_to_host(self):
        self.assertEqual(recon._seed_origin("https://host:abc/path"), "https://host")

    def test_valid_port_is_preserved(self):
        self.assertEqual(recon._seed_origin("https://host:8443/v1?x=1"), "https://host:8443")


if __name__ == "__main__":
    unittest.main()
