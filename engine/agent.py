#!/usr/bin/env python3
"""
agent.py — the engine's LLM dispatch. Only recon/hunt/validate are model-driven;
the orchestrator, scope, and state are deterministic code.

Engine = headless `claude -p`: skills auto-activate, Burp MCP is the hands. Agents
are asked to end with a fenced ```json``` block which we parse into structured data.
"""
import json
import os
import re
import subprocess
import time

ENGINE = os.path.dirname(os.path.abspath(__file__))
MCP_CONFIG = os.path.join(ENGINE, "burp-mcp.json")
BURP_TOOLS = [
    "mcp__burp__send_http1_request", "mcp__burp__send_http2_request",
    "mcp__burp__get_collaborator_interactions", "mcp__burp__generate_collaborator_payload",
]
SHELL_TOOLS = ["Bash(curl:*)", "Bash(python3:*)", "Bash(jq:*)", "Bash(openssl:*)", "Bash(base64:*)"]


def run_agent(task, skills_on=False, model="claude-sonnet-4-6", max_turns=40, timeout=600):
    # skills OFF by default: the eval showed they add ~0 capability but cost ~12-15k tokens/agent.
    has_burp = os.path.exists(MCP_CONFIG)
    config = MCP_CONFIG if has_burp else '{"mcpServers":{}}'
    allowed_tools = SHELL_TOOLS + (BURP_TOOLS if has_burp else [])
    cmd = ["claude", "-p", task,
           "--mcp-config", config, "--strict-mcp-config",
           "--permission-mode", "bypassPermissions",
           "--allowedTools", " ".join(allowed_tools),
           "--max-turns", str(max_turns), "--model", model,
           "--output-format", "json"]
    if not skills_on:
        cmd.append("--disable-slash-commands")
    t0 = time.time()
    try:
        p = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=timeout)
    except subprocess.TimeoutExpired:
        return {"result": "", "error": "timeout", "duration_s": round(time.time() - t0, 1)}
    except (FileNotFoundError, OSError) as e:
        # e.g. the `claude` CLI isn't installed / not on PATH — return a structured
        # error instead of raising, so a single missing binary can't crash the phase.
        return {"result": "", "error": f"exec:{e}", "duration_s": round(time.time() - t0, 1)}
    try:
        d = json.loads(p.stdout)
    except ValueError:
        # No JSON on stdout: the CLI failed before it ran the task (bad option,
        # unknown model, not logged in) and said why on stderr. Report that,
        # not the JSON parser's "Expecting value: line 1 column 1".
        why = _last_line(p.stderr) or _last_line(p.stdout)
        error = f"exit:{p.returncode}" if p.returncode else "parse:no JSON on stdout"
        return {"result": (p.stdout or "")[:300], "error": f"{error}: {why}" if why else error,
                "duration_s": round(time.time() - t0, 1)}
    try:
        res = d.get("result") or ""
        # usage-limit / API errors come back as a short result with no real work.
        # An answer that carries a verdict is real work, even when it names a usage
        # or session limit (a coupon usage-limit bypass is a finding, not a limit).
        limited = "usage limit" in res.lower() or "session limit" in res.lower()
        if limited and (d.get("is_error") or p.returncode or extract_json(res) is None):
            return {"result": res, "error": "rate-limited", "duration_s": round(time.time() - t0, 1)}
        error = None
        if d.get("is_error"):
            error = d.get("subtype") or "agent-error"
        elif p.returncode:
            error = f"exit:{p.returncode}"
        return {"result": res, "cost_usd": d.get("total_cost_usd"),
                "num_turns": d.get("num_turns"), "error": error,
                "duration_s": round(time.time() - t0, 1)}
    except Exception as e:
        return {"result": p.stdout[:300], "error": f"parse:{e}", "duration_s": round(time.time() - t0, 1)}


def _last_line(text, limit=200):
    """The last non-blank line of a CLI stream, trimmed for a log line."""
    lines = [ln.strip() for ln in (text or "").splitlines() if ln.strip()]
    return lines[-1][:limit] if lines else ""


# What a JSON container looks like right after its opening bracket. A bracket
# not followed by one of these is prose (e.g. "payload {x"), not a container.
_OPENS_JSON = re.compile(r'\{\s*["}]|\[\s*(?:[\]\[{"0-9-]|true|false|null|NaN|Infinity)')


def extract_json(text):
    """Pull the last valid JSON array/object out of an agent reply."""
    if not text:
        return None
    blocks = re.findall(r"```(?:json\s*|\s*)(.*?)```", text, re.S)
    for block in reversed(blocks):
        try:
            value = json.loads(block.strip())
        except json.JSONDecodeError:
            continue
        if isinstance(value, (dict, list)):
            return value
    # No fence: scan every top-level JSON value and keep the last. A greedy
    # {.*} span breaks on any earlier brace (e.g. a curl payload in the prose).
    dec = json.JSONDecoder()
    last = None
    i = 0
    n = len(text)
    while i < n:
        if text[i] in "[{":
            if not _OPENS_JSON.match(text, i):
                # Skip a stray bracket in the prose. Treating it as a garbled
                # container would jump to the next close bracket, which can be
                # the verdict's own "}", and lose the verdict.
                i += 1
                continue
            try:
                value, end = dec.raw_decode(text, i)
            except (ValueError, RecursionError):
                # A top-level bracket that won't parse is either a garbled example
                # in the prose or a truncated container. If it has a matching close
                # bracket, skip past it and keep scanning — a valid verdict after it
                # must not be lost. If it has no close bracket it is genuinely
                # truncated, so stop rather than descend and mistake an inner
                # fragment for the verdict. (ValueError covers JSONDecodeError;
                # RecursionError comes from deeply nested input in the C scanner.)
                close = "}" if text[i] == "{" else "]"
                end = text.find(close, i + 1)
                if end == -1:
                    break
                i = end + 1
                continue
            if isinstance(value, (dict, list)):
                last = value
            i = end
        else:
            i += 1
    return last


if __name__ == "__main__":
    # offline self-test of the JSON extractor (no agent call)
    assert extract_json('blah ```json\n[{"a":1}]\n``` end') == [{"a": 1}]
    assert extract_json('text {"x": "y"} more') == {"x": "y"}
    assert extract_json("no json here") is None
    assert extract_json('first {"a":1} then ```json\n{"b":2}\n```') == {"b": 2}  # prefers fenced/last
    print("agent.py extractor self-test: PASS")
