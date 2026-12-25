import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

try:
    import tomllib
except ImportError:
    tomllib = None


SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "setup_harness_mcp.py"
URL = "http://127.0.0.1:9876/mcp"


class McpWriterRegressionTest(unittest.TestCase):
    def _run(self, tmp, *args):
        return subprocess.run(
            [sys.executable, str(SCRIPT), *args],
            capture_output=True,
            text=True,
            env={**os.environ, "HOME": tmp, "USERPROFILE": tmp},
        )

    def test_two_server_writes_keep_two_distinct_backups(self):
        with tempfile.TemporaryDirectory() as tmp:
            home = Path(tmp)
            cfg = home / ".config/opencode/opencode.json"
            cfg.parent.mkdir(parents=True)
            cfg.write_text("{}", encoding="utf-8")
            self._run(tmp, "--burp", "--burp-url", URL, "--hackerone", "--opencode")
            backups = sorted((home / ".config/opencode").glob("opencode.json.bak-*"))
            self.assertEqual(len(backups), 2)
            contents = [b.read_text(encoding="utf-8") for b in backups]
            self.assertIn("{}", contents)
            self.assertTrue(any("burp" in c and "hackerone" not in c for c in contents))

    def test_codex_stdio_switch_to_url_updates_existing_entry(self):
        with tempfile.TemporaryDirectory() as tmp:
            self._run(tmp, "--burp", "--codex", "--command", "java", "--arg=-jar")
            result = self._run(tmp, "--burp", "--burp-url", URL, "--codex")
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
            self.assertNotIn("TypeError", result.stdout)
            self.assertIn(f"codex mcp add burp --url {URL}", result.stdout)
            text = (Path(tmp) / ".codex/config.toml").read_text(encoding="utf-8")
            self.assertNotIn('command = "java"', text, result.stdout)
            self.assertIn(f'url = "{URL}"', text)
            self.assertEqual(text.count("[mcp_servers.burp]"), 1)

    def test_codex_fresh_url_write_succeeds_without_typeerror(self):
        with tempfile.TemporaryDirectory() as tmp:
            result = self._run(tmp, "--burp-url", URL, "--codex")
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
            self.assertNotIn("TypeError", result.stdout)
            self.assertIn(f"codex mcp add burp --url {URL}", result.stdout)
            text = (Path(tmp) / ".codex/config.toml").read_text(encoding="utf-8")
            self.assertIn(f'url = "{URL}"', text)

    @unittest.skipUnless(tomllib, "TOML parsing requires Python 3.11+")
    def test_codex_inline_table_is_replaced_not_duplicated(self):
        with tempfile.TemporaryDirectory() as tmp:
            home = Path(tmp)
            cfg = home / ".codex/config.toml"
            cfg.parent.mkdir(parents=True)
            cfg.write_text('[mcp_servers]\nburp = { command = "old" }\n', encoding="utf-8")
            self._run(tmp, "--burp", "--codex", "--command", "java", "--arg=-jar")
            parsed = tomllib.loads(cfg.read_text(encoding="utf-8"))
            self.assertEqual(parsed["mcp_servers"]["burp"]["command"], "java")
            self.assertEqual(parsed["mcp_servers"]["burp"]["args"], ["-jar"])

    def test_one_unwritable_harness_does_not_abort_others(self):
        with tempfile.TemporaryDirectory() as tmp:
            home = Path(tmp)
            cfg = home / ".config/opencode/opencode.json"
            cfg.parent.mkdir(parents=True)
            cfg.write_text("{}", encoding="utf-8")
            cfg.chmod(0o444)
            try:
                result = self._run(tmp, "--burp", "--burp-url", URL, "--hackerone", "--opencode", "--codex")
            finally:
                cfg.chmod(0o644)
            self.assertNotIn("Traceback", result.stderr)
            text = (home / ".codex/config.toml").read_text(encoding="utf-8")
            self.assertIn("[mcp_servers.burp]", text)
            self.assertIn("[mcp_servers.hackerone]", text)


if __name__ == "__main__":
    unittest.main()
