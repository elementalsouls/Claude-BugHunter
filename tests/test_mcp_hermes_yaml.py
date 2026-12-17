import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "setup_harness_mcp.py"


class HermesYamlDetectionTest(unittest.TestCase):
    """Hermes mcp_servers detection must match exact server keys, not substrings."""

    def _run_hermes(self, tmp, initial_yaml):
        home = Path(tmp)
        cfg = home / ".hermes" / "config.yaml"
        cfg.parent.mkdir(parents=True)
        cfg.write_text(initial_yaml, encoding="utf-8")
        result = subprocess.run(
            [
                sys.executable,
                str(SCRIPT),
                "--hermes",
                "--command",
                "java",
                "--arg=-jar",
                "--arg",
                "/tmp/burp.jar",
            ],
            capture_output=True,
            text=True,
            env={**os.environ, "HOME": tmp, "USERPROFILE": tmp},
        )
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        return cfg.read_text(encoding="utf-8"), result.stdout

    def test_substring_server_name_does_not_skip_burp(self):
        with tempfile.TemporaryDirectory() as tmp:
            _, out = self._run_hermes(
                tmp,
                "mcp_servers:\n  myburp:\n    command: java\n",
            )
            self.assertIn("already has mcp_servers", out)
            self.assertIn("  burp:", out)
            self.assertNotIn("already in mcp_servers", out)

    def test_comment_nested_key_and_other_section_do_not_skip_burp(self):
        with tempfile.TemporaryDirectory() as tmp:
            _, out = self._run_hermes(
                tmp,
                (
                    "tools:\n"
                    "  burp: true\n"
                    "mcp_servers:\n"
                    "  # burp: disabled\n"
                    "  myburp:\n"
                    "    command: java\n"
                    "    env:\n"
                    "      burp: \"1\"\n"
                ),
            )
            self.assertIn("already has mcp_servers", out)
            self.assertIn("  burp:", out)
            self.assertNotIn("already in mcp_servers", out)

    def test_exact_burp_key_reports_already_present(self):
        with tempfile.TemporaryDirectory() as tmp:
            _, out = self._run_hermes(
                tmp,
                "mcp_servers:\n  myburp:\n    command: java\n  burp:\n    command: java\n",
            )
            self.assertIn("burp already in mcp_servers (no change)", out)
            self.assertNotIn("add this under it manually", out)

    def test_quoted_exact_burp_key_reports_already_present(self):
        with tempfile.TemporaryDirectory() as tmp:
            _, out = self._run_hermes(
                tmp,
                'mcp_servers:\n  "burp":\n    command: java\n',
            )
            self.assertIn("burp already in mcp_servers (no change)", out)

    def test_commented_or_nested_mcp_servers_still_appends_top_level_block(self):
        with tempfile.TemporaryDirectory() as tmp:
            content, out = self._run_hermes(
                tmp,
                "# mcp_servers:\nother:\n  mcp_servers:\n    burp:\n      command: old\n",
            )
            self.assertIn("Hermes burp MCP written", out)
            self.assertIn("\nmcp_servers:\n  burp:\n", content)


if __name__ == "__main__":
    unittest.main()
