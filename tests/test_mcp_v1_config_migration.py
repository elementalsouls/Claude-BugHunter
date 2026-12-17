import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "setup_harness_mcp.py"
URL = "http://127.0.0.1:9876/mcp"


class OpenCodeV1MigrationTest(unittest.TestCase):
    """Legacy mcp.<name> keys must not survive an upgrade to V2."""

    def _wire(self, tmp, config):
        home = Path(tmp)
        opencode = home / ".config/opencode/opencode.json"
        opencode.parent.mkdir(parents=True)
        opencode.write_text(json.dumps(config), encoding="utf-8")
        result = subprocess.run(
            [sys.executable, str(SCRIPT), "--opencode", "--burp-url", URL],
            capture_output=True,
            text=True,
            env={**os.environ, "HOME": tmp, "USERPROFILE": tmp},
        )
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        return json.loads(opencode.read_text(encoding="utf-8")), result

    def test_legacy_v1_entry_is_removed_and_v2_written(self):
        with tempfile.TemporaryDirectory() as tmp:
            cfg, result = self._wire(
                tmp,
                {"mcp": {"burp": {"type": "local", "command": ["old"], "enabled": True}}},
            )
            self.assertNotIn("burp", cfg["mcp"], result.stdout)
            self.assertEqual(cfg["mcp"]["servers"]["burp"]["url"], URL)

    def test_stale_v1_entry_is_removed_even_when_v2_is_already_correct(self):
        with tempfile.TemporaryDirectory() as tmp:
            cfg, result = self._wire(
                tmp,
                {
                    "mcp": {
                        "burp": {"type": "local", "command": ["old"]},
                        "servers": {"burp": {"type": "remote", "url": URL, "oauth": False}},
                    }
                },
            )
            self.assertNotIn("burp", cfg["mcp"], result.stdout)
            self.assertEqual(cfg["mcp"]["servers"]["burp"]["url"], URL)

    def test_unrelated_mcp_settings_are_preserved(self):
        with tempfile.TemporaryDirectory() as tmp:
            cfg, result = self._wire(
                tmp,
                {"mcp": {"timeout": {"startup": 45000}, "burp": {"command": ["old"]}}},
            )
            self.assertEqual(cfg["mcp"]["timeout"], {"startup": 45000}, result.stdout)
            self.assertNotIn("burp", cfg["mcp"])


if __name__ == "__main__":
    unittest.main()
