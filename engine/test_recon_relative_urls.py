"""Relative script and form URLs resolve against the page, as a browser does."""
import unittest
from unittest import mock

import recon
from scope import Scope

PAGE = "https://app.shop.test/portal/"


def run(html, js=None, final=PAGE, seed=PAGE):
    js = js or {}

    def fake_get(url, timeout=20, allow=None):
        if url == seed:
            return html, final, {}
        return js.get(url, ""), url, {}

    scope = Scope(in_scope=["app.shop.test"], seeds=[seed], name="t")
    with mock.patch.object(recon, "_get", fake_get):
        items, _ = recon.spa_recon(scope, log=lambda *_: None)
    return {(i["url"], i["param"]) for i in items}


class RelativeUrls(unittest.TestCase):
    def test_relative_script_is_fetched_from_the_page_directory(self):
        got = run('<script src="js/main.js"></script>',
                  {"https://app.shop.test/portal/js/main.js": 'fetch("/api/v1/orders")'})
        self.assertIn(("https://app.shop.test/api/v1/orders", ""), got)

    def test_root_relative_script_still_resolves_to_the_origin(self):
        got = run('<script src="/js/main.js"></script>',
                  {"https://app.shop.test/js/main.js": 'fetch("/api/v1/orders")'})
        self.assertIn(("https://app.shop.test/api/v1/orders", ""), got)

    def test_relative_form_action(self):
        got = run('<form action="save"><input name="note"></form>')
        self.assertIn(("https://app.shop.test/portal/save", "note"), got)

    def test_empty_form_action_submits_to_the_page(self):
        got = run('<form action=""><input name="email"></form>')
        self.assertIn((PAGE, "email"), got)

    def test_form_without_action_uses_the_page_after_a_redirect(self):
        got = run('<form><input name="email"></form>', seed="https://app.shop.test/")
        self.assertIn((PAGE, "email"), got)


if __name__ == "__main__":
    unittest.main()
