"""Absolute URLs mined from a page or bundle must keep their port.

ABS_URL stopped at the `:` before a port, so `https://api.acme.test:8443/v2/orders`
was mined as `https://api.acme.test`: a different service (443), with the path
dropped. The engine then hunted the wrong origin and never saw the real route.
"""
import unittest
from unittest import mock

import recon
from scope import Scope

SEED = "https://app.acme.test"


def _mined(text):
    rel, found = set(), set()
    recon._mine(text, rel, found)
    return found


def _absolute_items(html):
    scope = Scope(["acme.test"], seeds=[SEED])

    def fake_get(url, timeout=20, allow=None):
        return (html, url, {}) if url == SEED else ("", url, {})

    with mock.patch.object(recon, "_get", side_effect=fake_get):
        items, _ = recon.spa_recon(scope, interesting_only=False, log=lambda *a: None)
    return {i["url"] for i in items if i.get("source") == "absolute"}


class AbsoluteUrlPortTests(unittest.TestCase):
    def test_port_and_path_are_kept(self):
        self.assertEqual(_mined('fetch("https://api.acme.test:8443/v2/orders")'),
                         {"https://api.acme.test:8443/v2/orders"})

    def test_http_port_without_path(self):
        self.assertEqual(_mined('const base = "http://admin.acme.test:8080";'),
                         {"http://admin.acme.test:8080"})

    def test_url_without_port_is_unchanged(self):
        self.assertEqual(_mined('fetch("https://api.acme.test/v2/orders")'),
                         {"https://api.acme.test/v2/orders"})

    def test_colon_without_digits_is_not_a_port(self):
        self.assertEqual(_mined('x = "https://api.acme.test:abc"'), {"https://api.acme.test"})

    def test_spa_recon_surface_keeps_the_port(self):
        html = '<script>fetch("https://api.acme.test:8443/v2/orders")</script>'
        self.assertEqual(_absolute_items(html), {"https://api.acme.test:8443/v2/orders"})


if __name__ == "__main__":
    unittest.main()
