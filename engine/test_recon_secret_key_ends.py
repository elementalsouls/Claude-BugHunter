"""Keys from the [A-Za-z0-9_-] alphabet are found wherever `_` and `-` fall.

The sample keys are assembled at run time so no key-shaped literal is committed."""
import unittest

import recon

GOOGLE = "AI" + "za"
ANTHROPIC = "sk-" + "ant-"


def found(key):
    return [s["type"] for s in recon.scan_secrets(f'init({{k:"{key}"}})', "https://app.shop.test/main.js")]


class SecretKeyEnds(unittest.TestCase):
    def test_google_key_ending_in_a_dash(self):
        self.assertEqual(found(GOOGLE + "a" * 34 + "-"), ["Google/Firebase API key"])

    def test_google_key_ending_in_a_letter(self):
        self.assertEqual(found(GOOGLE + "a" * 35), ["Google/Firebase API key"])

    def test_longer_run_is_still_not_a_google_key(self):
        for tail in ("a", "_", "-"):
            self.assertEqual(found(GOOGLE + "a" * 35 + tail), [], tail)

    def test_anthropic_key_with_underscores(self):
        self.assertEqual(found(ANTHROPIC + "api03-" + "Ab1_" * 23 + "AA"), ["Anthropic key"])

    def test_anthropic_key_is_reported_to_its_last_character(self):
        key = ANTHROPIC + "api03-" + "a" * 30 + "-" + "b" * 10 + "_" + "c" * 10 + "WXYZ"
        hit = recon.scan_secrets(f'k="{key}"', "u")[0]
        self.assertTrue(hit["redacted"].endswith("WXYZ"), hit)

    def test_short_lookalike_is_ignored(self):
        self.assertEqual(found(ANTHROPIC + "theme_dark"), [])


if __name__ == "__main__":
    unittest.main()
