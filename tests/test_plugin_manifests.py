"""The HackerOne MCP entry is declared once per harness that installs a plugin.

`.claude-plugin/plugin.json` covers Claude Code and `mcp_config.json` covers
Google AntiGravity (`agy plugin install`). Each harness expands its own
variable to the directory the plugin was installed into, so the two files
cannot share text. This keeps them pointing at the same server.
"""
import json
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

# What each harness expands to the installed plugin directory. AntiGravity
# does not expand ${CLAUDE_PLUGIN_ROOT} in mcp_config.json: the server never
# starts.
PLUGIN_ROOT_PREFIX = {
    ".claude-plugin/plugin.json": "${CLAUDE_PLUGIN_ROOT}/",
    "mcp_config.json": "${PLUGIN_ROOT}/",
}


def hackerone(manifest):
    config = json.loads((ROOT / manifest).read_text(encoding="utf-8"))
    return config["mcpServers"]["hackerone"]


class PluginManifestTest(unittest.TestCase):
    def test_every_manifest_starts_the_server_from_the_plugin_root(self):
        # A path into the clone, or a bare relative one, stops resolving once
        # the plugin is installed somewhere else.
        for manifest, prefix in PLUGIN_ROOT_PREFIX.items():
            with self.subTest(manifest=manifest):
                server = hackerone(manifest)
                self.assertEqual(server["command"], "python3")
                self.assertEqual(len(server["args"]), 1)
                script = server["args"][0]
                self.assertTrue(script.startswith(prefix), script)
                relative = script[len(prefix):]
                self.assertEqual(relative, "mcp/hackerone/server.py")
                self.assertTrue((ROOT / relative).is_file())

    def test_antigravity_entry_carries_no_credentials(self):
        # AntiGravity already hands the shell environment to the server. An env
        # block forwarding "$HACKERONE_API_TOKEN" reaches it as that literal
        # text when the variable is unset, which switches on the logged-in
        # tools with a bogus token.
        self.assertNotIn("env", hackerone("mcp_config.json"))


if __name__ == "__main__":
    unittest.main()
