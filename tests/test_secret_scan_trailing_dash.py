"""A fixed-length token whose last character is `-` must still be found.

GOOGLE_API_KEY, SENDGRID, DISCORD_BOT and TELEGRAM_BOT end in a class that
contains `-` followed by `\\b`. `\\b` needs a word character on one side, so a
key ending in `-` sitting before a quote, a space or the end of the line has no
boundary and the key is skipped: a false "clean" in a leak guard. Around one
key in 64 ends in `-`. The same `\\b` also let a too-long run match as a 35-char
prefix, which the lookahead now rejects.
"""
import importlib.util
import os
import unittest

_REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
_SS = os.path.join(_REPO, "skills", "offensive-osint", "scripts", "secret_scan.py")
_spec = importlib.util.spec_from_file_location("secret_scan", _SS)
secret_scan = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(secret_scan)

TOKENS = {
    "GOOGLE_API_KEY": "AIza" + "a" * 34 + "-",
    "SENDGRID": "SG." + "a" * 22 + "." + "b" * 42 + "-",
    "TELEGRAM_BOT": "12345678:" + "a" * 34 + "-",
    "DISCORD_BOT": "M" + "a" * 23 + "." + "b" * 6 + "." + "c" * 26 + "-",
}


def _names(text):
    return {h["pattern"] for h in secret_scan.scan_text(text)}


class TrailingDashTests(unittest.TestCase):
    def test_token_ending_in_dash_is_found_in_every_context(self):
        for name, tok in TOKENS.items():
            for ctx in ("{}", 'k = "{}"', "k={} next", "{}\n"):
                with self.subTest(pattern=name, ctx=ctx):
                    self.assertIn(name, _names(ctx.format(tok)))

    def test_token_ending_in_word_char_still_found(self):
        for name, tok in TOKENS.items():
            with self.subTest(pattern=name):
                self.assertIn(name, _names('k = "%s"' % (tok[:-1] + "a")))

    def test_longer_token_is_not_cut_short(self):
        # one char too long must not match as a prefix of a longer run
        for name, tok in TOKENS.items():
            with self.subTest(pattern=name):
                self.assertNotIn(name, _names(tok + "a"))
                self.assertNotIn(name, _names(tok + "-"))


if __name__ == "__main__":
    unittest.main()
