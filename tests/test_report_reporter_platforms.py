"""`cbh report --reporter` must reach the Bugcrowd and Immunefi drafts too.

docs/cbh-cli.md says the reporter comes from --reporter, else CBH_REPORTER,
else a placeholder. Only the h1 and intigriti drafts used it: the Bugcrowd
draft always printed the "_<your-handle>_" placeholder, and the Immunefi
draft had no reporter line at all, so the flag and the variable were dropped
without a word on those two platforms.
"""
import os
import unittest
from unittest.mock import patch

from cbh import cli


class ReporterOnEveryPlatform(unittest.TestCase):
    def render(self, platform, reporter=None, env=None):
        with patch.dict(os.environ, env or {}, clear=True):
            return cli.render_report({"title": "T"}, platform, reporter=reporter)

    def test_bugcrowd_uses_reporter(self):
        out = self.render("bugcrowd", reporter="arg_handle")
        self.assertIn("- Bugcrowd handle: arg_handle", out)
        self.assertNotIn("_<your-handle>_", out)

    def test_bugcrowd_uses_env(self):
        out = self.render("bugcrowd", env={"CBH_REPORTER": "env_handle"})
        self.assertIn("- Bugcrowd handle: env_handle", out)

    def test_bugcrowd_placeholder_without_handle(self):
        out = self.render("bugcrowd")
        self.assertIn("- Bugcrowd handle: _<your-handle>_", out)

    def test_immunefi_uses_reporter(self):
        self.assertIn("**Reporter:** arg_handle", self.render("immunefi", reporter="arg_handle"))
        self.assertIn("**Reporter:** env_handle",
                      self.render("immunefi", env={"CBH_REPORTER": "env_handle"}))
        self.assertIn("**Reporter:** (your handle)", self.render("immunefi"))

    def test_flag_beats_env_everywhere(self):
        for platform in ("h1", "bugcrowd", "intigriti", "immunefi"):
            out = self.render(platform, reporter="arg_handle", env={"CBH_REPORTER": "env_handle"})
            self.assertIn("arg_handle", out, platform)
            self.assertNotIn("env_handle", out, platform)


if __name__ == "__main__":
    unittest.main()
