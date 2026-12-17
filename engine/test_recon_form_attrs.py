"""spa_recon form mining must read the real `action` and the real input names.

FORM_ACTION and INPUT_NAME had no attribute boundary, so `data-action="..."`
(Stimulus, Rails UJS, Alpine-style markup) was taken as the form action and
`data-name="..."` / `<form name="...">` were taken as input parameters. The
engine then hunted a made-up URL such as /submit->form#send and made-up params.
"""
import unittest
from unittest import mock

import recon
from scope import Scope

SEED = "https://app.example.com"


def _forms(html):
    scope = Scope(["example.com"], seeds=[SEED])

    def fake_get(url, timeout=20, allow=None):
        return (html, url, {}) if url == SEED else ("", url, {})

    with mock.patch.object(recon, "_get", side_effect=fake_get):
        items, _ = recon.spa_recon(scope, interesting_only=False, log=lambda *a: None)
    return [(i["url"], i["param"]) for i in items if i.get("source") == "form"]


class FormAttrBoundaryTests(unittest.TestCase):
    def test_data_action_is_not_the_form_action(self):
        html = ('<form data-action="submit->form#send" action="/login" method="post">'
                '<input name="email"></form>')
        self.assertEqual(_forms(html), [(SEED + "/login", "email")])

    def test_data_action_alone_means_form_posts_to_the_page(self):
        html = '<form data-action="submit->form#send"><input name="email"></form>'
        self.assertEqual(_forms(html), [(SEED, "email")])

    def test_data_name_and_form_name_are_not_params(self):
        html = ('<form name="loginForm" action="/login">'
                '<input data-name="x" name="email"><input name="password"></form>')
        self.assertEqual(sorted(_forms(html)),
                         [(SEED + "/login", "email"), (SEED + "/login", "password")])

    def test_plain_form_unchanged(self):
        html = '<form action="/search"><input name="q"></form>'
        self.assertEqual(_forms(html), [(SEED + "/search", "q")])


if __name__ == "__main__":
    unittest.main()
