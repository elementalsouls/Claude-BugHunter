import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "setup_harness_mcp.py"


class BurpUrlImpliesBurpTest(unittest.TestCase):
    """Regression: explicit Burp wiring options must not require --burp."""

    def _wire(self, tmp, *extra):
        home = Path(tmp)
        opencode = home / ".config/opencode/opencode.json"
        opencode.parent.mkdir(parents=True)
        opencode.write_text("{}", encoding="utf-8")
        result = subprocess.run(
            [sys.executable, str(SCRIPT), "--opencode", *extra],
            capture_output=True,
            text=True,
            env={**os.environ, "HOME": tmp, "USERPROFILE": tmp},
        )
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        return json.loads(opencode.read_text(encoding="utf-8"))["mcp"]["servers"], result

    def test_burp_url_wires_burp_alongside_hackerone(self):
        with tempfile.TemporaryDirectory() as tmp:
            servers, result = self._wire(
                tmp,
                "--burp-url", "http://127.0.0.1:9876/mcp",
                "--hackerone",
            )
            self.assertEqual(servers["burp"]["type"], "remote", result.stdout)
            self.assertEqual(servers["burp"]["url"], "http://127.0.0.1:9876/mcp")
            self.assertEqual(servers["hackerone"]["type"], "local")

    def test_command_wires_burp_alongside_hackerone(self):
        with tempfile.TemporaryDirectory() as tmp:
            servers, result = self._wire(
                tmp,
                "--command", "fixture",
                "--arg=-jar",
                "--hackerone",
            )
            self.assertEqual(servers["burp"]["type"], "local", result.stdout)
            self.assertEqual(servers["burp"]["command"][0], "fixture")
            self.assertEqual(servers["hackerone"]["type"], "local")

    def test_codex_url_entry_writes_without_typeerror(self):
        # a URL-type MCP has no cmd/args; the Codex alt line must not join them.
        url = "http://127.0.0.1:9876/mcp"
        with tempfile.TemporaryDirectory() as tmp:
            result = subprocess.run(
                [sys.executable, str(SCRIPT), "--codex", "--burp-url", url],
                capture_output=True, text=True,
                env={**os.environ, "HOME": tmp, "USERPROFILE": tmp},
            )
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
            self.assertNotIn("TypeError", result.stdout + result.stderr)
            self.assertIn(f"codex mcp add burp --url {url}", result.stdout)
            toml = (Path(tmp) / ".codex/config.toml").read_text(encoding="utf-8")
            self.assertIn(f'url = "{url}"', toml)


if __name__ == "__main__":
    unittest.main()
