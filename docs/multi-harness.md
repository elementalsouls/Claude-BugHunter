---
title: Multi-harness install
nav_order: 3
description: Run the Claude-BugHunter skills on OpenCode, Codex, Hermes Agent, and Google AntiGravity — not just Claude Code.
---

# Multi-harness install

The 476 skills are plain **Agent Skills** (`SKILL.md` = `name` + `description` frontmatter + Markdown). That format is an open standard, so the *knowledge* runs on more than Claude Code. This page shows how to install it on **OpenCode**, **OpenAI Codex CLI**, **Hermes Agent**, and **Google AntiGravity**.

> **What ports and what doesn't.** The **476 skills** (payloads, methodology, bypass tables, disclosed-report patterns) port to every harness below. The **`/hunt` slash commands, the plugin marketplace, and the `hunt-dispatch` subagent routing are Claude-Code-specific** and do **not** port — other harnesses get the knowledge, not the orchestration engine. **Burp MCP** ports to all of them (it's just an MCP server).

## Compatibility matrix (verified mid-2026)

| Harness | Reads `SKILL.md`? | Skill path it loads | MCP (Burp) | Slash commands |
|---|---|---|---|---|
| **Claude Code** (baseline) | ✅ native | `~/.claude/skills/` | ✅ | ✅ (`/hunt`, …) |
| **OpenCode** | ✅ native | reads `~/.claude/skills/` **and** `~/.agents/skills/` | ✅ `opencode.json` | ✅ own format |
| **Codex CLI** | ✅ native | `~/.agents/skills/` (does *not* read `~/.claude/`) | ✅ `~/.codex/config.toml` | ✅ own format |
| **Hermes Agent** | ✅ (agentskills.io) | `~/.hermes/skills/` | ✅ | ✅ own format |
| **Google AntiGravity** | ✅ native | `~/.gemini/config/skills/` | ✅ `~/.gemini/config/mcp_config.json` | ✅ own format |

**Key:** `~/.agents/skills/` is the shared path read by **Codex + OpenCode**. So copies cover everything: `~/.claude/skills/` (Claude) + `~/.agents/skills/` (Codex + OpenCode), plus `~/.hermes/skills/` for Hermes, and `~/.gemini/config/skills/` for Google AntiGravity. Required frontmatter is identical across all harnesses (`name` lowercase-hyphen ≤64, `description` ≤1024) — our `scripts/lint_skills.py` enforces it, so **no per-skill conversion is needed**.

## Install

One command installs the skills to every harness's path (copy install; existing skills are backed up outside the loading path):

```bash
# macOS / Linux
git clone https://github.com/elementalsouls/Claude-BugHunter.git
cd Claude-BugHunter
bash scripts/install.sh --all          # Claude + ~/.agents/skills (Codex/OpenCode) + ~/.hermes/skills + ~/.gemini/config/skills
```

```powershell
# Windows (PowerShell)
git clone https://github.com/elementalsouls/Claude-BugHunter.git
cd Claude-BugHunter
pwsh ./scripts/install.ps1 -All         # Claude + ~/.agents/skills (Codex/OpenCode) + ~/.hermes/skills + ~/.gemini/config/skills
```

Pick specific harnesses instead:

```bash
# macOS / Linux
bash scripts/install.sh                 # Claude Code only (default)
bash scripts/install.sh --agents        # + Codex & OpenCode (~/.agents/skills)
bash scripts/install.sh --hermes        # + Hermes Agent (~/.hermes/skills)
bash scripts/install.sh --antigravity   # + Google AntiGravity (~/.gemini/config/skills)
```

```powershell
# Windows (PowerShell)
pwsh ./scripts/install.ps1              # Claude Code only (default)
pwsh ./scripts/install.ps1 -Agents      # + Codex & OpenCode (~/.agents/skills)
pwsh ./scripts/install.ps1 -Hermes      # + Hermes Agent (~/.hermes/skills)
pwsh ./scripts/install.ps1 -AntiGravity # + Google AntiGravity (~/.gemini/config/skills)
```

- **OpenCode** already reads `~/.claude/skills/`, so the plain installer (no flags) is enough for OpenCode — you don't need `--agents`/`-Agents` for it. That flag exists mainly for **Codex** (which reads only `~/.agents/skills/`).
  - *Caveat (verified):* OpenCode reads **both** `~/.claude/skills/` and `~/.agents/skills/`. If both are populated (e.g. you ran `--all`/`-All` for Codex too), OpenCode logs harmless `duplicate skill name` warnings and loads one copy — all 476 skills still work. Only populate `~/.agents/skills/` if you actually use Codex.
- **Codex is the strict parser** (verified by testing): it hard-rejects descriptions > 1024 chars and invalid YAML, where Claude/OpenCode/Hermes/AntiGravity are lenient. So the installer **auto-truncates** any description > 1024 to ≤1024 **only in the `~/.agents/skills` (Codex) copy** — your `~/.claude`, `~/.hermes`, and `~/.gemini/config/skills` copies keep the full descriptions (incl. non-English trigger words). The install logs which were truncated (today: the 3 aggregator router skills). `--normalize-frontmatter` (`-NormalizeFrontmatter`) additionally strips the non-standard `sources:`/`report_count:` keys (optional — Codex tolerates them).

## Install as a plugin (Google AntiGravity)

The copy install above works on every harness. AntiGravity can also install the repo as a plugin (verified with `agy` 1.5.21): the skills and the HackerOne MCP arrive together, the MCP runs from the installed copy instead of your clone, and one command removes it all. Use one method or the other, so the skills are not installed twice.

```bash
agy plugin install /path/to/Claude-BugHunter
agy plugin list                                   # claude-bughunter, with the hackerone MCP server
agy plugin uninstall claude-bughunter
```

- **No AntiGravity manifest, on purpose.** `agy` converts the Claude Code plugin layout itself: the skills install as they are, and each slash command becomes a skill named `claude-bughunter-cmd-<command>` (written for Claude Code, so treat them as reference, not a tested port). A `.gemini-plugin/plugin.json` or a root `gemini-extension.json` switches that conversion off and the slash commands are dropped.
- **`mcp_config.json` at the repo root starts the HackerOne MCP** from the installed plugin. `${PLUGIN_ROOT}` is AntiGravity's variable for that directory; it does not expand `${CLAUDE_PLUGIN_ROOT}` there.
- **Logged-in tools:** the server inherits your shell environment, so export `HACKERONE_API_USERNAME` / `HACKERONE_API_TOKEN` before starting AntiGravity. Public tools need no key.

## Burp MCP on other harnesses

Your Burp MCP can be a stdio command or an HTTP endpoint. `--burp-mcp` (`-BurpMcp`, with a harness flag) wires it automatically by translating your **existing** Claude Code Burp definition (from `~/.claude.json`) — it backs up each config first. If you don't have a Claude-side definition (e.g. you installed PortSwigger's MCP Server BApp directly), pass its Streamable HTTP endpoint with `--burp-url http://127.0.0.1:9876/mcp` instead — OpenCode and Codex connect to it directly, no stdio proxy jar needed:

```bash
# macOS / Linux
bash scripts/install.sh --all --burp-mcp     # writes OpenCode, Codex, and AntiGravity MCP config; prints Hermes guidance
```

```powershell
# Windows (PowerShell)
pwsh ./scripts/install.ps1 -All -BurpMcp      # writes OpenCode, Codex, and AntiGravity MCP config; prints Hermes guidance
```

Or do it manually (replace the jar path / port with yours):

**OpenCode** — `~/.config/opencode/opencode.json`
```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "burp": {
        "type": "remote",
        "url": "http://127.0.0.1:9876/mcp",
        "oauth": false
      }
    }
  }
}
```
For a stdio proxy instead, use `"type": "local"` with `"command": ["java", "-jar", "~/.BurpSuite/mcp-proxy/mcp-proxy-all.jar", "--sse-url", "http://127.0.0.1:9876"]` inside the same `mcp.servers.burp` object. OpenCode V2 does **not** accept server names directly under `mcp`, and uses `disabled` rather than `enabled`. Check with `opencode mcp list`.

Upgrading from an older bundle? The installer removes any legacy `mcp.burp` / `mcp.hackerone` keys it finds while writing the V2 entry, so a stale duplicate is left behind no longer. Other `mcp` settings (such as `timeout`) are preserved.

**Codex** — `~/.codex/config.toml`
```toml
[mcp_servers.burp]
command = "java"
args = ["-jar", "~/.BurpSuite/mcp-proxy/mcp-proxy-all.jar", "--sse-url", "http://127.0.0.1:9876"]
```

**Google AntiGravity** — `~/.gemini/config/mcp_config.json`
```json
{
  "mcpServers": {
    "burp": {
      "command": "java",
      "args": ["-jar", "~/.BurpSuite/mcp-proxy/mcp-proxy-all.jar", "--sse-url", "http://127.0.0.1:9876"]
    }
  }
}
```

**Hermes** — see the [Hermes MCP guide](https://hermes-agent.nousresearch.com/docs/guides/use-mcp-with-hermes); use the same `java -jar … --sse-url …` command.

## HackerOne MCP on other harnesses

The in-repo HackerOne MCP (`mcp/hackerone/server.py`, stdlib-only stdio) also translates 1:1. `--hackerone-mcp` wires it automatically (public tools need no key; set `HACKERONE_API_USERNAME` / `HACKERONE_API_TOKEN` before running to carry the logged-in tools into the config):

```bash
# macOS / Linux — wire both MCPs into every detected harness
bash scripts/install.sh --all --burp-mcp --hackerone-mcp
```

Or manually (replace `/path/to/Claude-BugHunter` with your clone):

**OpenCode** — `~/.config/opencode/opencode.json`
```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "hackerone": {
        "type": "local",
        "command": ["python3", "/path/to/Claude-BugHunter/mcp/hackerone/server.py"]
      }
    }
  }
}
```

**Codex** — `~/.codex/config.toml`
```toml
[mcp_servers.hackerone]
command = "python3"
args = ["/path/to/Claude-BugHunter/mcp/hackerone/server.py"]
```

**Google AntiGravity** — `~/.gemini/config/mcp_config.json`
```json
{
  "mcpServers": {
    "hackerone": {
      "command": "python3",
      "args": ["/path/to/Claude-BugHunter/mcp/hackerone/server.py"]
    }
  }
}
```

**Hermes** — same stdio command under the `mcp_servers:` block; see the Hermes MCP guide. On Windows give the full path to `python.exe` (`python3` there is often the Store stub).

## Verify it loaded
- **OpenCode / Codex / Hermes / Google AntiGravity:** open the tool and describe a task (e.g. *"test this endpoint for SSRF"*) — the matching `hunt-*` skill should auto-load by its description, same as in Claude Code.
- **Hermes:** `hermes skills` should list the bundle from `~/.hermes/skills/`.
