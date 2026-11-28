"""#295: spa_recon mines a sorted prefix of JS bundles, not a PYTHONHASHSEED-
dependent set slice, so the same bundles are mined every run."""
import unittest
from unittest import mock

import recon
from scope import Scope


class SpaDeterminism(unittest.TestCase):
    def test_sorted_prefix_mined(self):
        scope = Scope(["example.com"], seeds=["https://app.example.com"])
        bundles = [f"https://app.example.com/static/{i:02d}.js" for i in range(25)]
        html = "".join(f'<script src="{b}"></script>' for b in bundles)
        mined = []

        def fake_get(url, timeout=20, allow=None):
            if url.endswith(".js"):
                mined.append(url)
                return "", url, {}
            return html, url, {}

        with mock.patch.object(recon, "_get", side_effect=fake_get):
            recon.spa_recon(scope, max_js=20, log=lambda *a: None)
        js = [u for u in mined if u.endswith(".js")]
        self.assertEqual(js, sorted(bundles)[:20])


if __name__ == "__main__":
    unittest.main()
