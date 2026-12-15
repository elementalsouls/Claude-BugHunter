"""A parameter seen with an empty value is still a parameter of the endpoint."""
import unittest
from unittest import mock

import recon
from scope import Scope


def params(*urls):
    scope = Scope(in_scope=["app.shop.test"], seeds=["https://app.shop.test/"], name="t")
    with mock.patch.object(recon, "_gau_urls", lambda *_: {u: "gau-historical" for u in urls}), \
            mock.patch.object(recon, "_katana_urls", lambda *_: {}), \
            mock.patch.object(recon, "prune_inert_params", lambda items, *_, **__: items):
        return [(i["url"], i["param"]) for i in recon.gather_params(scope, log=lambda *_: None)]


class EmptyParams(unittest.TestCase):
    def test_empty_value_is_kept(self):
        self.assertEqual(params("https://app.shop.test/find?q="),
                         [("https://app.shop.test/find?q=FUZZ", "q")])

    def test_name_without_equals_is_kept(self):
        self.assertEqual(params("https://app.shop.test/view?debug"),
                         [("https://app.shop.test/view?debug=FUZZ", "debug")])

    def test_empty_next_to_a_filled_one(self):
        got = params("https://app.shop.test/login?next=&lang=en")
        self.assertEqual({p for _, p in got}, {"next", "lang"})

    def test_same_parameter_is_listed_once(self):
        self.assertEqual(len(params("https://app.shop.test/find?q=", "https://app.shop.test/find?q=a")), 1)

    def test_noise_is_still_dropped(self):
        self.assertEqual(params("https://app.shop.test/?utm_source=&gclid="), [])


if __name__ == "__main__":
    unittest.main()
