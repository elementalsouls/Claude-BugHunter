#!/usr/bin/env python3
"""
setup_harness_mcp.py — wire this bundle's MCP servers into other harnesses.

Two servers can be wired:
  - burp       your EXISTING Burp MCP, discovered from ~/.claude.json (the stdio
               command Claude Code already uses — we never invent one).
  - hackerone  the in-repo HackerOne MCP (mcp/hackerone/server.py), run with python3.
               Carries HACKERONE_API_USERNAME / HACKERONE_API_TOKEN into the config
               only if they are set in the environment at install time.

Each is written into the selected harness's config, backing up the file first. Idempotent.

Usage:
    # pick servers (default is burp, for backward compatibility) and harnesses:
    python3 scripts/setup_harness_mcp.py [--burp] [--hackerone] \
        [--opencode] [--codex] [--hermes] [--antigravity] [--dry-run]
    # wire the Burp extension's Streamable HTTP endpoint directly (no stdio proxy):
    python3 scripts/setup_harness_mcp.py --burp-url http://127.0.0.1:9876/mcp --opencode
    # optional overrides if burp auto-discovery fails:
    python3 scripts/setup_harness_mcp.py --burp --opencode --command java --arg -jar --arg /path/mcp-proxy-all.jar

Schema notes (verified against each tool's docs, mid-2026):
  - OpenCode     ~/.config/opencode/opencode.json  →  mcp.servers.<name> = {type:"local"|"remote", ...}  (JSON — written here)
  - Codex        ~/.codex/config.toml              →  [mcp_servers.<name>] command/args/env                      (TOML — appended here)
  - Hermes       ~/.hermes/config.yaml             →  MCP block (schema not independently verified) — we PRINT the
                 command + the Hermes MCP guide instead of blind-writing YAML.
  - AntiGravity  ~/.gemini/config/mcp_config.json  →  mcpServers.<name> = {command: "...", args: [...]}         (JSON — written here)
"""
import argparse, itertools, json, os, re, shutil, sys, time

CLAUDE_JSON = os.path.expanduser("~/.claude.json")
REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def _configure_utf8_stdio():
    """Force stdout/stderr to UTF-8 so the check/cross/arrow glyphs this script
    prints don't crash on a non-UTF-8 console (cp1252 on Windows).

    Runs at import, not just in main(), because the write_* helpers are imported
    and called directly (tests, other tooling) and bypassed the main()-only guard,
    raising UnicodeEncodeError on the arrow glyph (#180 follow-up)."""
    for _stream in (sys.stdout, sys.stderr):
        try:
            _stream.reconfigure(encoding="utf-8")
        except (AttributeError, ValueError):
            pass


_configure_utf8_stdio()


def discover_burp():
    """Return (command:str, args:list[str], env:dict) for the 'burp' MCP server from ~/.claude.json."""
    if not os.path.isfile(CLAUDE_JSON):
        return None
    try:
        data = json.load(open(CLAUDE_JSON, encoding="utf-8"))
    except Exception:
        return None
    hits = []

    def walk(o):
        if isinstance(o, dict):
            for k, v in o.items():
                if k in ("mcpServers", "mcp_servers", "mcp") and isinstance(v, dict):
                    for name, defn in v.items():
                        if "burp" in name.lower() and isinstance(defn, dict) and defn.get("command"):
                            hits.append(defn)
                walk(v)
        elif isinstance(o, list):
            for x in o:
                walk(x)

    walk(data)
    if not hits:
        return None
    d = hits[0]
    return d.get("command"), list(d.get("args", [])), dict(d.get("env", {}) or {})


def hackerone_source():
    """Return (command, args, env) for the in-repo HackerOne MCP server.

    env carries the HackerOne API credentials only if they are already set in the
    environment (same opt-in as `claude mcp add -e`); otherwise the public tools
    work keyless.
    """
    server = os.path.join(REPO, "mcp", "hackerone", "server.py")
    env = {k: os.environ[k] for k in ("HACKERONE_API_USERNAME", "HACKERONE_API_TOKEN")
           if os.environ.get(k)}
    return "python3", [server], env


_BACKUP_SEQ = itertools.count(1)


def backup(path):
    if os.path.exists(path):
        # Timestamp alone collides when two servers are wired in the same
        # second, overwriting the first (pre-install) backup with a mid-run
        # snapshot. Add a per-run sequence so every write keeps its own copy.
        b = f"{path}.bak-{time.strftime('%Y%m%d-%H%M%S')}-{next(_BACKUP_SEQ):03d}"
        shutil.copy2(path, b)
        print(f"    ↺ backed up {path} → {b}")


def toml_str(s):
    # JSON's escapes are valid in TOML basic strings. Leave Unicode characters
    # literal and explicitly escape DEL, which JSON permits but TOML forbids.
    return json.dumps(s, ensure_ascii=False).replace("\x7f", "\\u007f")


def read_json_config(path, harness, server_key):
    if not os.path.isfile(path):
        return {}
    try:
        with open(path, encoding="utf-8") as config:
            cfg = json.load(config)
        if not isinstance(cfg, dict) or not isinstance(cfg.get(server_key, {}), dict):
            raise ValueError(f"expected a JSON object with an object-valued {server_key} section")
    except (OSError, ValueError) as exc:
        print(f"  ✗ {harness}: cannot update {path}: {exc}")
        return None
    return cfg


def write_opencode(cmd, args, env, dry, name="burp", url=None):
    path = os.path.expanduser("~/.config/opencode/opencode.json")
    cfg = read_json_config(path, "OpenCode", "mcp")
    if cfg is None:
        return False
    cfg.setdefault("$schema", "https://opencode.ai/config.json")
    # OpenCode V2 keeps server names under mcp.servers — not directly under mcp.
    mcp_cfg = cfg.setdefault("mcp", {})
    servers = mcp_cfg.setdefault("servers", {})
    # Older installers wrote mcp.<name> directly. V2 ignores that key, but it
    # lingers as a stale duplicate. Drop it even when the V2 entry is already
    # correct, otherwise the idempotency check below would skip the cleanup.
    legacy_removed = mcp_cfg.pop(name, None) is not None
    if url:
        entry = {"type": "remote", "url": url, "oauth": False}
    else:
        entry = {"type": "local", "command": [cmd] + args}
        if env:
            entry["environment"] = env
    if servers.get(name) == entry and not legacy_removed:
        print(f"  = OpenCode: {name} MCP already configured (no change).")
        return
    servers[name] = entry
    print(f"  → OpenCode: set mcp.servers.{name} in {path}")
    if dry:
        print("      [dry-run] " + json.dumps(entry))
        return
    os.makedirs(os.path.dirname(path), exist_ok=True)
    backup(path)
    json.dump(cfg, open(path, "w", encoding="utf-8"), indent=2)
    open(path, "a").write("\n")
    print(f"  ✓ OpenCode {name} MCP written.")


def _codex_existing_span(text, name):
    """Find an existing mcp_servers.<name> definition in a Codex TOML string.

    Returns (start, end) line indices for either a [mcp_servers.<name>] section
    (including its sub-tables) or an inline ``name = {...}`` entry under
    [mcp_servers], or None when the server is not defined.
    """
    lines = text.splitlines()
    section = f"mcp_servers.{name}"
    sub_prefix = section + "."
    in_root = False
    for i, raw in enumerate(lines):
        s = raw.strip()
        if s.startswith("[") and "]" in s:
            header = s[1:s.index("]")].strip()
            if header == "mcp_servers":
                in_root = True
                continue
            if header == section or header.startswith(sub_prefix):
                j = i + 1
                while j < len(lines):
                    t = lines[j].strip()
                    if t.startswith("[") and "]" in t:
                        h = t[1:t.index("]")].strip()
                        if h == section or h.startswith(sub_prefix):
                            j += 1
                            continue
                        break
                    j += 1
                return i, j
            in_root = False
            continue
        if in_root and re.match(rf"(['\"]?){re.escape(name)}\1\s*=", s):
            return i, i + 1
    return None


def write_codex(cmd, args, env, dry, name="burp", url=None):
    path = os.path.expanduser("~/.codex/config.toml")
    existing = open(path, encoding="utf-8").read() if os.path.isfile(path) else ""
    lines = []
    if url:
        lines = [f"[mcp_servers.{name}]", f"url = {toml_str(url)}"]
    else:
        lines = [f"[mcp_servers.{name}]", f"command = {toml_str(cmd)}",
                 "args = [" + ", ".join(toml_str(a) for a in args) + "]"]
    if env:
        lines.extend(["", f"[mcp_servers.{name}.env]"])
        for k, v in env.items():
            lines.append(f"{toml_str(k)} = {toml_str(str(v))}")
    block = "\n".join(lines)

    span = _codex_existing_span(existing, name)
    if span is not None:
        old = [l.strip() for l in existing.splitlines()[span[0]:span[1]] if l.strip()]
        new = [l.strip() for l in lines if l.strip()]
        if old == new:
            print(f"  = Codex: [mcp_servers.{name}] already configured (no change).")
            return
        print(f"  → Codex: update [mcp_servers.{name}] in {path}")
    else:
        print(f"  → Codex: append [mcp_servers.{name}] to {path}")
    if dry:
        print("      [dry-run]\n" + "\n".join("        " + l for l in block.splitlines()))
        return

    os.makedirs(os.path.dirname(path), exist_ok=True)
    backup(path)
    current = existing.splitlines()
    if span is not None:
        start, end = span
        current[start:end] = lines
        text = "\n".join(current)
        if text:
            text += "\n"
    else:
        text = existing
        if text and not text.endswith("\n"):
            text += "\n"
        if text:
            text += "\n"
        text += block + "\n"
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)
    alt = f"codex mcp add {name} --url {url}" if url else f"codex mcp add {name} -- {' '.join([cmd] + args)}"
    print(f"  ✓ Codex {name} MCP written.  (alt: `{alt}`)")


def _hermes_mcp_server_state(existing, name):
    """Return (has_mcp_servers, has_named_server) for a Hermes config.yaml string."""
    in_mcp = False
    has_mcp = False
    server_indent = None
    for raw_line in existing.splitlines():
        stripped = raw_line.strip()
        if not stripped or stripped.startswith("#"):
            continue
        indent = len(raw_line) - len(raw_line.lstrip(" "))
        if not in_mcp:
            m = re.match(r"^mcp_servers\s*:(.*)$", raw_line)
            if m:
                has_mcp = True
                in_mcp = True
                rest = m.group(1).strip()
                if rest and not rest.startswith("#"):
                    if re.search(rf"(?<![\w-])(['\"]?){re.escape(name)}\1\s*:", rest):
                        return True, True
                    in_mcp = False
            continue
        if indent == 0:
            break
        if server_indent is None:
            server_indent = indent
        if indent == server_indent:
            m = re.match(r"^([^:#\s][^:]*?)\s*:(?:\s|$)", stripped)
            if m:
                key = m.group(1).strip()
                if len(key) >= 2 and key[0] == key[-1] and key[0] in ("'", '"'):
                    key = key[1:-1]
                if key == name:
                    return True, True
    return has_mcp, False


def write_hermes(cmd, args, env, dry, name="burp"):
    # Hermes schema (verified): top-level `mcp_servers: <name>: {command, args, env}`.
    # No PyYAML dependency, so we only WRITE when we can do it safely (append a new
    # top-level block when `mcp_servers:` is absent). If it already exists, we PRINT
    # the block rather than risk an unparsed merge.
    path = os.path.expanduser("~/.hermes/config.yaml")
    body = ["mcp_servers:", f"  {name}:", f"    command: {json.dumps(cmd)}",
            "    args: [" + ", ".join(json.dumps(a) for a in args) + "]"]
    if env:
        body.append("    env:")
        for k, v in env.items():
            body.append(f"      {k}: {json.dumps(str(v))}")
    block = "\n" + "\n".join(body) + "\n"
    existing = open(path, encoding="utf-8").read() if os.path.isfile(path) else ""
    has_mcp, has_server = _hermes_mcp_server_state(existing, name)
    if has_server:
        print(f"  = Hermes: {name} already in mcp_servers (no change).")
        return
    if has_mcp:
        print(f"  ℹ Hermes: {path} already has mcp_servers — add this under it manually:")
        print("\n".join("        " + l for l in body[1:]))
        return
    print(f"  → Hermes: append mcp_servers.{name} to {path}")
    if dry:
        print("      [dry-run]" + block.replace("\n", "\n        "))
        return
    os.makedirs(os.path.dirname(path), exist_ok=True)
    backup(path)
    with open(path, "a", encoding="utf-8") as f:
        if existing and not existing.endswith("\n"):
            f.write("\n")
        f.write(block)
    print(f"  ✓ Hermes {name} MCP written.")


def write_antigravity(cmd, args, env, dry, name="burp"):
    path = os.path.expanduser("~/.gemini/config/mcp_config.json")
    cfg = read_json_config(path, "AntiGravity", "mcpServers")
    if cfg is None:
        return False
    servers = cfg.setdefault("mcpServers", {})
    entry = {"command": cmd, "args": args}
    if env:
        entry["env"] = env
    if servers.get(name) == entry:
        print(f"  = AntiGravity: {name} MCP already configured in mcp_config.json (no change).")
        return
    servers[name] = entry
    print(f"  → AntiGravity: set mcpServers.{name} in {path}")
    if dry:
        print("      [dry-run] " + json.dumps(entry))
        return
    os.makedirs(os.path.dirname(path), exist_ok=True)
    backup(path)
    json.dump(cfg, open(path, "w", encoding="utf-8"), indent=2)
    open(path, "a").write("\n")
    print(f"  ✓ AntiGravity {name} MCP written.")


def _safe_write(label, fn, *args, **kwargs):
    """Run one harness writer; a failure here must not abort the remaining ones."""
    try:
        return fn(*args, **kwargs)
    except Exception as exc:
        print(f"  ✗ {label}: {exc.__class__.__name__}: {exc}")
        return False


def _wire(name, cmd, args, env, a, url=None):
    """Write one server into every selected harness. Returns True on a hard failure."""
    source = url if url else f"{cmd} {' '.join(args)}"
    print(f"{name} MCP source: {source}{'  (dry-run)' if a.dry_run else ''}")
    failed = False
    if a.opencode:
        result = _safe_write("OpenCode", write_opencode, cmd, args, env, a.dry_run, name, url)
        failed = (result is False) or failed
    if a.codex:
        result = _safe_write("Codex", write_codex, cmd, args, env, a.dry_run, name, url)
        failed = (result is False) or failed
    if a.hermes:
        if url:
            print(f"  ℹ Hermes: configure the remote URL manually: {url}")
        else:
            result = _safe_write("Hermes", write_hermes, cmd, args, env, a.dry_run, name)
            failed = (result is False) or failed
    if a.antigravity:
        if url:
            print(f"  ℹ AntiGravity: configure the remote URL manually: {url}")
        else:
            result = _safe_write("AntiGravity", write_antigravity, cmd, args, env, a.dry_run, name)
            failed = (result is False) or failed
    return failed


def main():
    # stdout/stderr are already UTF-8 (see _configure_utf8_stdio at import).
    ap = argparse.ArgumentParser()
    ap.add_argument("--burp", action="store_true", help="wire the Burp MCP (default if no server flag given)")
    ap.add_argument("--hackerone", action="store_true", help="wire the in-repo HackerOne MCP")
    ap.add_argument("--opencode", action="store_true")
    ap.add_argument("--codex", action="store_true")
    ap.add_argument("--hermes", action="store_true")
    ap.add_argument("--antigravity", action="store_true")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--burp-url", metavar="URL",
                    help="Burp MCP Streamable HTTP endpoint, e.g. http://127.0.0.1:9876/mcp "
                         "(no stdio proxy needed for OpenCode/Codex)")
    ap.add_argument("--command")
    ap.add_argument("--arg", action="append", default=[])
    a = ap.parse_args()

    want_burp, want_hackerone = a.burp, a.hackerone
    # --burp-url / --command are explicit requests to wire Burp; don't also
    # require the --burp flag (which was silently ignored alongside --hackerone).
    if a.burp_url or a.command:
        want_burp = True
    if not (want_burp or want_hackerone):
        want_burp = True  # backward-compatible default

    if not (a.opencode or a.codex or a.hermes or a.antigravity):
        print("Nothing to do — pass --opencode / --codex / --hermes / --antigravity.")
        return 0

    # Resolve sources first so a burp-discovery failure doesn't half-wire hackerone.
    sources = []  # (name, (command, args, env, url))
    if want_burp:
        if a.burp_url:
            sources.append(("burp", (None, [], {}, a.burp_url)))
        elif a.command:
            sources.append(("burp", (a.command, a.arg, {}, None)))
        else:
            found = discover_burp()
            if found:
                sources.append(("burp", (found[0], found[1], found[2], None)))
            else:
                print("✗ Could not find a 'burp' MCP server in ~/.claude.json.")
                print("  Wire the extension's HTTP endpoint directly instead, e.g.:")
                print("    --burp-url http://127.0.0.1:9876/mcp")
                print("  Or pass a stdio command explicitly, e.g.:")
                print("    --command java --arg -jar --arg ~/.BurpSuite/mcp-proxy/mcp-proxy-all.jar --arg --sse-url --arg http://127.0.0.1:9876")
                if not want_hackerone:
                    return 1
                print("  → continuing with hackerone only.")
    if want_hackerone:
        hcmd, hargs, henv = hackerone_source()
        sources.append(("hackerone", (hcmd, hargs, henv, None)))

    if not sources:
        return 1
    failed = False
    for name, (cmd, args, env, url) in sources:
        failed = _wire(name, cmd, args, env, a, url) or failed
    return int(failed)


if __name__ == "__main__":
    sys.exit(main())
