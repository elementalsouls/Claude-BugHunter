#!/usr/bin/env python3
"""
cbh — claude-bughunter CLI.

Bridges the repo's skill content into a real runner. These subcommands compose
the engagement loop:

  cbh recon <target>           passive subdomain enum + live-host probe + URL
                               classification. Writes recon/<target>/ including
                               manifest.json (the recon→hunt handoff contract).
  cbh surface <target>         read recon/<target>/manifest.json and print the
                               ranked P1/P2/Kill attack surface. See
                               docs/recon-manifest.md.
  cbh classify <url>           pattern-match a single URL against hunt-* skill
                               descriptions; print the matched skills + ranked
                               attack candidates from docs/disclosed-reports/.
  cbh triage <finding.md>      run the triage-validation 7-Question Gate
                               against a finding file. Output: PASS / DOWNGRADE
                               / KILL with reason.
  cbh report <finding.md>      emit a report draft (H1 / Bugcrowd / Intigriti /
                               Immunefi templates) based on finding metadata.
  cbh scope import <program>   build or refresh scope.md from a program's
                               published scope (h1:/bugcrowd:/intigriti:/
                               yeswehack:<handle>, HackerOne MCP JSON, or
                               pasted program text). Ambiguous entries are
                               listed for manual review, never made rules.

Stdlib + optional `requests`. No build step. Drop on PATH:

    ln -s $(pwd)/scripts/cbh.py /usr/local/bin/cbh

Or run inline:

    scripts/cbh.py recon target.com
"""
from __future__ import annotations
import argparse
import datetime
import json
import os
import re
import shlex
import shutil
import socket
import subprocess
import sys
import textwrap
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Iterable

REPO_ROOT = Path(__file__).resolve().parent.parent
SKILLS_DIR = REPO_ROOT / "skills"
REPORTS_DIR = REPO_ROOT / "docs" / "disclosed-reports"

# Clone mode = the live repo is present (skills/ on disk). Otherwise we're
# pip-installed and fall back to the bundled cbh/data/skill_index.json.
CLONE_MODE = SKILLS_DIR.is_dir() and any(SKILLS_DIR.iterdir()) if SKILLS_DIR.exists() else False
REPO_URL = "https://github.com/elementalsouls/Claude-BugHunter"

_BUNDLED_INDEX: dict | None = None


def _bundled_index() -> dict:
    """Load the packaged skill/report index (installed mode). Cached."""
    global _BUNDLED_INDEX
    if _BUNDLED_INDEX is None:
        try:
            from importlib.resources import files
            raw = (files("cbh") / "data" / "skill_index.json").read_text(encoding="utf-8")
        except Exception:
            # Last-resort: read alongside this file.
            p = Path(__file__).resolve().parent / "data" / "skill_index.json"
            raw = p.read_text(encoding="utf-8") if p.exists() else '{"skills":{},"reports":[]}'
        _BUNDLED_INDEX = json.loads(raw)
    return _BUNDLED_INDEX


# ============================================================
# Shared utilities
# ============================================================
def color(s: str, c: str) -> str:
    if not sys.stdout.isatty():
        return s
    codes = {"red": 31, "green": 32, "yellow": 33, "blue": 34, "cyan": 36, "bold": 1, "dim": 2}
    return f"\033[{codes.get(c, 0)}m{s}\033[0m"


def say(s: str = ""):
    print(s)


def section(title: str):
    say()
    say(color("=" * 70, "blue"))
    say(color(title, "bold"))
    say(color("=" * 70, "blue"))


def has_cmd(name: str) -> bool:
    return shutil.which(name) is not None


def run_cmd(cmd: list[str], timeout: int = 30) -> tuple[int, str, str]:
    try:
        p = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
        return p.returncode, p.stdout, p.stderr
    except subprocess.TimeoutExpired:
        return 124, "", "timeout"
    except FileNotFoundError:
        return 127, "", "not found"


class _ObserveRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if not getattr(req, "cbh_follow_redirects", True):
            # Active probe evidence belongs to the requested host.
            return None
        return super().redirect_request(req, fp, code, msg, headers, newurl)


_HTTP_OPENER: urllib.request.OpenerDirector | None = None


def configure_http_proxy(proxy_url: str | None = None, insecure: bool = False) -> tuple[bool, str]:
    """Configure urllib to route through a proxy (typically Burp Suite at
    127.0.0.1:8080). Returns (configured, message) — message describes the mode.

    TLS certificate verification is disabled ONLY when `insecure=True` (an explicit
    Burp/insecure opt-in). An ambient corporate HTTPS_PROXY/HTTP_PROXY is still used,
    but keeps certificate verification ON — so a corporate proxy env var can never
    silently turn off TLS validation while reconning a production target.

    Resolution order when proxy_url is not given:
      1. CBH_BURP_PROXY env var (the tool's own Burp var → implies insecure)
      2. HTTPS_PROXY / HTTP_PROXY env vars (ambient/corporate → TLS stays verified)
    """
    global _HTTP_OPENER
    if not proxy_url:
        burp_env = os.environ.get("CBH_BURP_PROXY")
        if burp_env:
            proxy_url, insecure = burp_env, True          # Burp's CA isn't trusted → insecure
        else:
            proxy_url = os.environ.get("HTTPS_PROXY") or os.environ.get("HTTP_PROXY")
    if not proxy_url:
        _HTTP_OPENER = None
        return False, "direct (no proxy)"

    import ssl
    ctx = ssl.create_default_context()
    if insecure:
        # Only for an explicit Burp/insecure opt-in: Burp's CA isn't typically trusted.
        ctx.check_hostname = False
        ctx.verify_mode = ssl.CERT_NONE
        print("[warning] TLS certificate verification is DISABLED — insecure/Burp proxy mode. "
              "Use only in isolated lab environments, not on production targets.", flush=True)

    proxy_handler = urllib.request.ProxyHandler({"http": proxy_url, "https": proxy_url})
    https_handler = urllib.request.HTTPSHandler(context=ctx)
    _HTTP_OPENER = urllib.request.build_opener(proxy_handler, https_handler, _ObserveRedirect())
    return True, f"via proxy {proxy_url} ({'TLS verify OFF' if insecure else 'TLS verify on'})"


def detect_burp() -> str | None:
    """Return Burp proxy URL if responsive on default port, else None."""
    try:
        with urllib.request.urlopen("http://127.0.0.1:8080/", timeout=1) as r:
            # Burp's proxy returns a help page; just confirming it's listening
            if r.status == 200:
                return "http://127.0.0.1:8080"
    except Exception:
        pass
    return None


def http_get(url: str, timeout: int = 5, headers: dict | None = None,
             *, follow_redirects: bool = True) -> tuple[int, dict, str]:
    """Stdlib HTTP GET returning (status_code, headers_dict, body_str). Routes
    through the configured proxy (e.g. Burp) if `configure_http_proxy()` was
    called. Set follow_redirects=False to observe the first response.
    Returns (0, {}, error_msg) on failure."""
    req = urllib.request.Request(url, headers=headers or {})
    req.cbh_follow_redirects = follow_redirects
    if _HTTP_OPENER is not None:
        open_request = _HTTP_OPENER.open
    elif follow_redirects:
        open_request = urllib.request.urlopen
    else:
        open_request = urllib.request.build_opener(_ObserveRedirect()).open
    try:
        with open_request(req, timeout=timeout) as r:
            body = r.read().decode("utf-8", errors="replace")
            return r.status, dict(r.headers), body
    except urllib.error.HTTPError as e:
        try:
            with e:
                body = e.read().decode("utf-8", errors="replace")
        except Exception:
            body = ""
        return e.code, dict(e.headers or {}), body
    except Exception as e:
        return 0, {}, str(e)


# ============================================================
# recon — passive subdomain enum + DNS + HTTP probe
# ============================================================
def recon_subdomains_via_crtsh(target: str) -> set[str]:
    """crt.sh certificate transparency — passive, no API key needed."""
    url = f"https://crt.sh/?q=%25.{target}&output=json"
    status, _, body = http_get(url, timeout=20)
    if status != 200 or not body:
        # An outage / rate-limit (crt.sh often 503s) must NOT be mistaken for
        # "no subdomains exist" — warn loudly so a failed lookup isn't read as empty.
        why = f"HTTP {status}" if status else "unreachable / network error"
        print(f"[warning] crt.sh lookup failed ({why}) — subdomain results may be INCOMPLETE, "
              f"not necessarily empty.", file=sys.stderr, flush=True)
        return set()
    try:
        rows = json.loads(body)
    except json.JSONDecodeError:
        rows = None
    if not isinstance(rows, list):
        print("[warning] crt.sh returned an unexpected response — subdomain results may be INCOMPLETE.",
              file=sys.stderr, flush=True)
        return set()
    subs = set()
    malformed = False
    for row in rows:
        names = row.get("name_value") if isinstance(row, dict) else None
        if not isinstance(names, str):
            malformed = True
            continue
        for name in names.lower().splitlines():
            name = name.strip()
            if name and "*" not in name:
                subs.add(name)
    if malformed:
        print("[warning] crt.sh returned malformed entries — subdomain results may be INCOMPLETE.",
              file=sys.stderr, flush=True)
    return subs


def recon_subdomains_via_subfinder(target: str) -> set[str]:
    if not has_cmd("subfinder"):
        return set()
    _, out, _ = run_cmd(["subfinder", "-d", target, "-silent"], timeout=60)
    return {line.strip().lower() for line in out.splitlines() if line.strip()}


def recon_resolve(host: str) -> list[str]:
    """Resolve A records using socket.getaddrinfo (stdlib). Avoids the
    dnsx/httpx segfault issue documented on macOS arm64."""
    try:
        infos = socket.getaddrinfo(host, None, family=socket.AF_INET)
        return sorted(set(i[4][0] for i in infos))
    except Exception:
        return []


def recon_http_probe(host: str) -> dict | None:
    """Fast HTTP probe — try https:// first, fall back to http://. Returns
    a record with code/server/title or None if unreachable."""
    for scheme in ("https", "http"):
        url = f"{scheme}://{host}/"
        code, headers, body = http_get(url, timeout=4, follow_redirects=False)
        if code == 0:
            continue
        headers = {key.lower(): value for key, value in headers.items()}
        title = ""
        m = re.search(r"<title[^>]*>([^<]*)</title>", body[:8192], re.I)
        if m:
            title = m.group(1).strip()[:80]
        return {
            "url": url,
            "code": code,
            "server": headers.get("server", ""),
            "title": title,
            "powered_by": headers.get("x-powered-by", ""),
            "drupal_cache": headers.get("x-drupal-cache", ""),
        }
    return None


def configure_proxy_from_args(args: argparse.Namespace) -> None:
    """If --burp or --proxy was passed, set up the urllib opener accordingly.
    Print the mode banner so the operator knows where traffic is going."""
    proxy_url = None
    insecure = False
    if getattr(args, "proxy", None):
        proxy_url, insecure = args.proxy, True            # explicit --proxy: operator opted in
    elif getattr(args, "burp", False):
        proxy_url, insecure = (detect_burp() or "http://127.0.0.1:8080"), True
    configured, mode = configure_http_proxy(proxy_url, insecure)
    if configured:
        say(color(f"  HTTP routing: {mode}", "yellow"))
        say(color(f"  Tip: requests will appear in Burp Proxy → HTTP history.", "dim"))


def _recon_hostname(value: str) -> str | None:
    from cbh.scope_import import _idna  # IDNA 2008 for ß/ς, not the 2003 codec
    try:
        hostname = _idna(value).lower().removesuffix(".")
    except UnicodeError:
        return None
    label = r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?"
    if len(hostname) > 253 or not re.fullmatch(rf"{label}(?:\.{label})*", hostname):
        return None
    return hostname


def cmd_recon(args: argparse.Namespace) -> int:
    target = _recon_hostname(args.target)
    if target is None:
        print("[error] recon target must be a hostname without a scheme, port, or path",
              file=sys.stderr)
        return 1
    # Clone mode writes under the repo; installed mode writes under the CWD
    # (never into site-packages). Override with --out.
    recon_root = Path(args.out).resolve() if getattr(args, "out", None) \
        else (REPO_ROOT / "recon" if CLONE_MODE else Path.cwd() / "recon")
    out_dir = recon_root / target
    resolved = out_dir.resolve()
    safe = recon_root.resolve()
    # Real containment check — `startswith` is bypassable by a sibling that
    # shares the prefix (e.g. recon-evil vs recon), so test ancestry properly.
    if resolved != safe and safe not in resolved.parents:
        print(f"[error] invalid target: {target}", file=sys.stderr); return 1
    out_dir = resolved
    out_dir.mkdir(parents=True, exist_ok=True)

    section(f"recon — {target}")
    configure_proxy_from_args(args)

    # Step 1 — passive subdomain enumeration
    say(color("[1/4] passive subdomain enumeration", "cyan"))
    subs = set()
    subs |= recon_subdomains_via_crtsh(target)
    say(f"  crt.sh: {len(subs)} candidates")
    sf = recon_subdomains_via_subfinder(target)
    if sf:
        before = len(subs)
        subs |= sf
        say(f"  subfinder: {len(sf)} candidates (new: {len(subs) - before})")
    else:
        say(f"  subfinder: {color('not installed', 'dim')}")
    # A certificate can include SANs from unrelated domains. Treat both
    # passive sources as untrusted before resolving or probing candidates.
    candidates = {_recon_hostname(candidate) for candidate in subs}
    subs = {host for host in candidates
            if host is not None and (host == target or host.endswith("." + target))}
    subs.add(target)
    (out_dir / "subdomains.txt").write_text("\n".join(sorted(subs)) + "\n", encoding="utf-8")
    say(f"  Total unique: {color(str(len(subs)), 'bold')}")

    # Step 2 — DNS resolution
    say()
    say(color("[2/4] DNS resolution", "cyan"))
    resolved = {}
    for s in sorted(subs):
        ips = recon_resolve(s)
        if ips:
            resolved[s] = ips
    (out_dir / "resolved.txt").write_text(
        "\n".join(f"{h}|{','.join(ips)}" for h, ips in sorted(resolved.items())) + "\n",
        encoding="utf-8",
    )
    say(f"  Resolved: {color(str(len(resolved)), 'bold')} / {len(subs)}")

    # Step 3 — HTTP probe (concurrent via thread pool)
    say()
    say(color("[3/4] HTTP probe", "cyan"))
    from concurrent.futures import ThreadPoolExecutor, as_completed
    live = []
    with ThreadPoolExecutor(max_workers=10) as ex:
        futures = {ex.submit(recon_http_probe, h): h for h in resolved}
        for f in as_completed(futures):
            host = futures[f]
            rec = f.result()
            if rec:
                rec["host"] = host
                live.append(rec)
    live.sort(key=lambda r: r["host"])
    (out_dir / "live-hosts.json").write_text(json.dumps(live, indent=2), encoding="utf-8")
    say(f"  HTTP-live: {color(str(len(live)), 'bold')} / {len(resolved)}")

    # Step 4 — summary report
    say()
    say(color("[4/4] writing recon summary", "cyan"))
    summary_path = out_dir / "RECON_SUMMARY.md"
    write_recon_summary(target, subs, resolved, live, summary_path)
    say(f"  {summary_path}")

    # recon→hunt handoff contract — see docs/recon-manifest.md
    manifest = build_manifest(target, subs, resolved, live)
    manifest_path = out_dir / "manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    say(f"  {manifest_path}  {color('(recon→hunt manifest)', 'dim')}")

    section("SUMMARY")
    say(f"  Target:            {target}")
    say(f"  Subdomains:        {len(subs)}")
    say(f"  Resolved:          {len(resolved)}")
    say(f"  HTTP-live:         {len(live)}")
    say(f"  Output:            {out_dir}")
    say()
    say(f"  Next: {color('cbh classify <url>', 'bold')} for fast pattern-match, or {color('/hunt <target>', 'bold')} in Claude Code for full LLM-driven hunting")
    return 0


def write_recon_summary(target: str, subs: set[str], resolved: dict, live: list, out: Path):
    lines = [f"# Recon — {target}",
             "",
             f"_Generated by `cbh recon {target}` at {datetime.datetime.now().isoformat(timespec='seconds')}._",
             "",
             "## Attack-surface snapshot",
             "",
             f"- Subdomains discovered (passive): **{len(subs)}**",
             f"- DNS-resolved: **{len(resolved)}**",
             f"- HTTP-live: **{len(live)}**",
             "",
             "## Live hosts",
             "",
             "| Host | URL | Code | Server | Title |",
             "|---|---|---|---|---|",
            ]
    for r in sorted(live, key=lambda x: x["host"]):
        title = (r.get("title") or "").replace("|", "\\|")[:50]
        lines.append(f"| `{r['host']}` | {r['url']} | {r['code']} | {r.get('server','')} | {title} |")
    lines += [
        "",
        "## Suggested next moves",
        "",
        "- For each live host, run `cbh classify https://<host>/<path>?<params>` to surface attack candidates.",
        "- Cross-TLD pivot: check JS bundles for sister-domain references (per `web2-recon` Operator Notes).",
        "- For `mta-sts.*` / `*.github.io` hosts, fingerprint against `hunt-subdomain` takeover table.",
        "",
    ]
    out.write_text("\n".join(lines), encoding="utf-8")


# ============================================================
# recon→hunt manifest (the integration handoff contract)
# ============================================================
PRODUCER = "cbh-recon/2.1.1"

# subdomain keywords → triage priority + rationale for ranked_surface.
# Each is a whole DNS label (or a dash-joined part of one: api-v2, dev-portal),
# never a substring: "vpn" must not match acmevpn, nor "test" latest.
_P1_HINTS = ("api", "auth", "sso", "login", "account", "admin", "internal",
             "intranet", "staging", "stage", "dev", "test", "uat", "qa",
             "gateway", "gw", "vpn", "portal")
_P1_ANYWHERE = ("graphql",)
_KILL_HINTS = ("cdn", "static", "assets", "img", "images", "media", "fonts")


def _subdomain_labels(host: str, target: str | None) -> list[str]:
    """The labels a host adds in front of the recon target.

    Only these say anything about the host: the target's own labels are shared
    by every host, so a hint in them (acmevpn.test, latest.test) would rank them
    all alike. With no target, or for the target itself, drop the last two
    labels as an approximation of the registrable domain."""
    labels = host.lower().rstrip(".").split(".")
    t = (target or "").lower().rstrip(".")
    if t and host.lower().rstrip(".").endswith("." + t):
        return labels[: len(labels) - len(t.split("."))]
    return labels[:-2]


def _label_has(label: str, word: str) -> bool:
    return label == word or label.startswith(word + "-") or label.endswith("-" + word)


def _rank_host(host: str, target: str | None = None) -> tuple[str, str]:
    labels = _subdomain_labels(host, target)
    if any(_label_has(lb, w) for lb in labels for w in _P1_HINTS) \
            or any(w in lb for lb in labels for w in _P1_ANYWHERE):
        return "P1", "high-value surface (api/auth/admin/non-prod)"
    if labels and labels[0] in _KILL_HINTS:
        return "KILL", "static/CDN host — low yield"
    return "P2", "standard web surface"


def build_manifest(target: str, subs: set, resolved: dict, live: list) -> dict:
    """Assemble the recon→hunt manifest. cbh fills assets + ranked_surface; the
    offensive-osint skill's deeper probes append secrets[] and identity_fabric{}."""
    live_by_host = {r["host"]: r for r in live}
    assets = []
    for host in sorted(live_by_host):
        r = live_by_host[host]
        assets.append({
            "host": host, "ips": resolved.get(host, []), "url": r.get("url"),
            "status": r.get("code"), "server": r.get("server", ""),
            "title": r.get("title", ""), "tech": r.get("tech", []),
            "source": "crtsh+httpx",
        })
    for host in sorted(resolved):                      # DNS-only (resolved, not HTTP-live)
        if host not in live_by_host:
            assets.append({
                "host": host, "ips": resolved[host], "url": None, "status": None,
                "server": "", "title": "", "tech": [], "source": "crtsh+dns",
            })

    ranked = []
    for host in sorted(live_by_host):
        r = live_by_host[host]
        prio, why = _rank_host(host, target)
        bug_classes = sorted(classify_url(r["url"])["matches"].keys()) if r.get("url") else []
        ranked.append({"url": r.get("url"), "host": host, "bug_classes": bug_classes,
                       "priority": prio, "rationale": why})
    _order = {"P1": 0, "P2": 1, "KILL": 2}
    ranked.sort(key=lambda x: (_order.get(x["priority"], 9), x["host"]))

    return {
        "schema_version": "1.0",
        "target": target,
        "generated_at": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"),
        "producers": [PRODUCER],
        "counts": {"subdomains": len(subs), "resolved": len(resolved), "live": len(live)},
        "assets": assets,
        "ranked_surface": ranked,
        # Filled in by the offensive-osint skill's deeper probes (see docs/recon-manifest.md):
        "secrets": [],            # {pattern, severity, category, source}  ← secret_scan.py
        "identity_fabric": {},    # {idp, tenant, domains, ...}            ← identity-fabric probes
    }


# ============================================================
# classify — pattern-match URL against skill descriptions + reports
# ============================================================
SKILL_DESC_CACHE: dict[str, str] = {}


def load_skill_descriptions() -> dict[str, str]:
    """Read the `description:` frontmatter of each SKILL.md."""
    if SKILL_DESC_CACHE:
        return SKILL_DESC_CACHE
    if not CLONE_MODE:
        # Installed mode: read descriptions from the bundled index.
        SKILL_DESC_CACHE.update(_bundled_index().get("skills", {}))
        return SKILL_DESC_CACHE
    for skill_dir in SKILLS_DIR.iterdir():
        if not skill_dir.is_dir():
            continue
        sm = skill_dir / "SKILL.md"
        if not sm.exists():
            continue
        try:
            text = sm.read_text(encoding="utf-8")
        except Exception:
            continue
        m = re.search(r"^description:\s*(.+?)(?=\n[a-z_]+:|^---|\Z)",
                      text, re.M | re.S)
        if m:
            desc = m.group(1).strip().strip('"').strip("'").strip()
            SKILL_DESC_CACHE[skill_dir.name] = desc[:2000]
    return SKILL_DESC_CACHE


# A small, hand-curated trigger map. Augments the description-matcher
# with high-confidence URL-pattern → skill associations.
URL_PATTERN_TO_SKILLS = [
    (r"[?&](url|next|redirect|return|callback|target|destination|continue)=", ["hunt-ssrf"]),
    (r"[?&](id|user|userid|user_id|uid|pid|post|order|invoice|account)=\d", ["hunt-idor"]),
    (r"/(api|rest|v[0-9])/", ["hunt-api-misconfig", "hunt-idor"]),
    (r"/graphql", ["hunt-graphql"]),
    (r"/(login|signin|signup|register|forgot|reset)", ["hunt-auth-bypass", "hunt-ato"]),
    (r"/oauth/(authorize|token|callback)", ["hunt-oauth"]),
    (r"/saml/(acs|sso|metadata)", ["hunt-saml"]),
    (r"/_layouts/15/|/_vti_bin/|/_api/(web|contextinfo)", ["hunt-sharepoint"]),
    (r"/(file|upload|attachment|avatar|document|media)", ["hunt-file-upload"]),
    (r"/search\?", ["hunt-xss", "hunt-sqli"]),
    (r"[?&]q=|[?&]query=|[?&]s=", ["hunt-xss"]),
    (r"\.(php|aspx?|cgi|jsp)", ["hunt-rce", "hunt-aspnet"]),
    # "test", "dev" and "cli" are also the start of /testimonials, /devices and
    # /clients, so they count only where the path word ends ("/dev", "/tests",
    # "/cli?remoting=false"); /administrator and /debugger still match.
    (r"/(admin|management|debug|staging|internal|test(?:s|ing)?(?![a-z])|dev(?![a-z]))",
     ["hunt-auth-bypass"]),
    (r"/jenkins|jnlpJars|/cli(?=[/?#;]|$)", ["hunt-rce"]),  # CVE-2024-23897
    (r"/functionRouter|/uppercase|/lowercase", ["hunt-rce", "hunt-ssti"]),  # Spring Cloud Function
    (r"/(2fa|mfa|otp|verify)", ["hunt-mfa-bypass"]),
    (r"/(coupon|promo|cart|checkout)", ["hunt-business-logic", "hunt-race-condition"]),
    (r"/(webhook|callback/event)", ["hunt-business-logic"]),
    (r"/parse-xml|/import-xml|\.xml", ["hunt-xxe"]),
]


def classify_url(url: str) -> dict:
    """Return matched skills with rationale + pointers to disclosed-reports library."""
    skills = load_skill_descriptions()
    matches: dict[str, list[str]] = {}

    # Prefix // for schemeless input so the host lands in netloc, not path —
    # otherwise `api.php.net/x` puts the host in parsed.path and `.php` fires.
    # Anchor on a real leading scheme, not a bare "://" substring: an embedded
    # URL in the query (`api.php.net/x?next=https://e.com`) must still be prefixed.
    has_scheme = re.match(r"(?i)^[a-z][a-z0-9+.-]*://", url)
    parsed = urllib.parse.urlparse(url if has_scheme else "//" + url)
    raw = url
    # Match path patterns against the request target (path+query), never the host:
    # `//verify.example.com` otherwise supplies a leading `/verify` and false-triggers.
    target = parsed.path + ("?" + parsed.query if parsed.query else "")

    # Pattern triggers
    for pattern, skill_names in URL_PATTERN_TO_SKILLS:
        if re.search(pattern, target, re.I):
            for s in skill_names:
                matches.setdefault(s, []).append(f"URL matches /{pattern}/")

    # Description keyword match (lighter signal)
    keywords = re.findall(r"[a-z]{4,}", raw.lower())
    for skill, desc in skills.items():
        # Look for the same keywords in the description
        if skill in matches:
            continue
        score = 0
        hits = []
        for kw in set(keywords):
            if re.search(rf"\b{re.escape(kw)}\b", desc.lower()):
                score += 1
                hits.append(kw)
                if score >= 2:
                    break
        if score >= 2:
            matches[skill] = [f"description keywords: {hits}"]

    return {
        "url": url,
        "matches": matches,
        "available_reports": ([p.name for p in REPORTS_DIR.glob("hunt-*.md")]
                              if REPORTS_DIR.exists() else _bundled_index().get("reports", [])),
    }


def cmd_classify(args: argparse.Namespace) -> int:
    result = classify_url(args.url)
    section(f"classify — {args.url}")
    if getattr(args, "burp", False) or getattr(args, "proxy", None):
        proxy_url = args.proxy if getattr(args, "proxy", None) else (detect_burp() or "http://127.0.0.1:8080")
        say(color(f"  Burp proxy ready at {proxy_url} — pipe candidate requests through it.", "yellow"))
        say()
    if not result["matches"]:
        say("  No high-confidence matches. Try:")
        say(f"    {color('cbh recon <target>', 'bold')} to map attack surface first.")
        return 1
    say()
    for skill, reasons in sorted(result["matches"].items()):
        say(color(f"  → {skill}", "green"))
        for r in reasons:
            say(f"      • {r}")
        report_name = f"{skill}.md"
        local_report = REPORTS_DIR / report_name
        if local_report.exists():
            say(f"      📖 Pattern Library: {color(str(local_report), 'cyan')}")
        elif report_name in _bundled_index().get("reports", []):
            say(f"      📖 Pattern Library: {color(f'{REPO_URL}/blob/main/docs/disclosed-reports/{report_name}', 'cyan')}")
        skill_path = SKILLS_DIR / skill / "SKILL.md"
        if skill_path.exists():
            say(f"      📋 Skill:           {color(str(skill_path), 'cyan')}")
        elif not CLONE_MODE:
            say(f"      📋 Skill:           {color(f'{REPO_URL}/blob/main/skills/{skill}/SKILL.md', 'cyan')}")
        say()
    say(color("Next moves:", "bold"))
    say(f"  1. Read the Pattern Library docs for each matched skill")
    say(f"  2. Pick the highest-confidence attack from the Pattern Library")
    say(f"  3. Apply OOB-Or-It-Didn't-Happen Gate before claiming success")
    say(f"  4. {color('cbh triage <finding.md>', 'bold')} once you have a candidate finding")
    say()
    say(color("Need richer context? In a Claude Code conversation:", "dim"))
    say(color(f"   /hunt <url>     — full hunt-dispatch routing with LLM judgment", "dim"))
    say(color(f"   /chain          — build A→B→C exploit chains", "dim"))
    return 0


# ============================================================
# triage — run the 7-Question Gate against a finding markdown
# ============================================================
# Q1 asks for a real request, so a bare method word only counts when a
# request-target (a path or URL) follows it. Plain substrings like "GET " used
# to match inside prose ("tarGET application", "inPUT validation"), letting an
# untested finding answer Q1 YES. The separator class allows the markdown a PoC
# is usually written in — backticks and bold/italic around the method or path
# (`GET /x`, **GET** /x, GET `/x`).
# ponytail: heuristic ceiling — prose like "an attacker can get /admin" still
#   reads as a request. Requiring HTTP/ or a scheme after the path would reject
#   the common bare "GET /path?x=1" PoC (see test_lowercase_request_line), so a
#   method+path match is the accepted floor; the human reads the verdict.
_REQUEST_LINE = re.compile(r"\b(?:get|post|put|patch|delete)[ \t`*_]+(?:/|https?://)")

TRIAGE_QUESTIONS = [
    ("Q1", "Can an attacker use this RIGHT NOW with a real HTTP request?",
     ["curl ", "http/1.1", _REQUEST_LINE]),
    ("Q2", "Is the impact on the program's accepted-impact list?",
     ["impact:", "severity:", "p1", "p2", "p3", "p4", "critical", "high", "medium", "low"]),
    ("Q3", "Is the asset in scope?",
     ["scope", "in-scope", "in scope", "target:", "asset:"]),
    ("Q4", "Does it work without privileged access an attacker can't get?",
     ["attacker", "unauthenticated", "user-role", "low-priv", "any user", "session"]),
    # Bare "previously" also matched "previously reported/disclosed", the
    # opposite of novelty; only the negated forms count.
    ("Q5", "Is this not already known or documented behavior?",
     ["disclosed-reports", "h1 hacktivity", "not duplicate", "novel", "first reported",
      "previously unknown", "previously unreported", "not previously"]),
    ("Q6", "Can impact be proved beyond 'technically possible'?",
     ["leaked", "exfiltrated", "rce", "data:", "credential", "session-id", "cookie:",
      "admin email", "production", "oob callback", "interactsh"]),
    ("Q7", "Is this not on the never-submit list?",
     ["self-xss", "rate-limit only", "click-jacking", "clickjacking",
      "csrf on logout", "missing security headers"]),
]

# Q3 disqualifiers: scope/asset wording is not affirmative evidence when the
# finding itself disavows the asset. Two kinds of disavowal:
#   - STRONG phrases ("out of scope", "excluded from scope") are unambiguous on
#     any line, including prose ("this asset is out of scope").
#   - WEAK words ("unknown", "unclear", "maybe") only disavow when they sit on a
#     scope/asset/target line — otherwise "Impact: unclear scope of exposure" or
#     "previously unknown" would wrongly kill an in-scope finding.
# Hyphens are normalized to spaces first, so "out-of-scope" matches "out of scope".
_Q3_STRONG = ("out of scope", "not in scope", "outside scope", "excluded from scope")
_Q3_WEAK = ("not verified", "unverified", "unknown", "possibly", "maybe", "unclear")
_Q3_SCOPE_KEYS = ("scope", "asset", "target", "affected asset", "in scope", "out of scope")


def _signal_hit(signal, text: str) -> bool:
    """One triage signal: a compiled pattern searches, a string matches as whole words.

    As plain substrings, "low" was found in "follow" and "rce" in "source", so
    ordinary prose answered Q2 and Q6. A plural still counts ("credentials"), and
    "-" or "_" ends a word ("in-scope", "session_id")."""
    if isinstance(signal, re.Pattern):
        return signal.search(text) is not None
    sig = signal.lower()
    end = r"s?(?![a-z0-9])" if sig[-1].isalnum() else ""
    return re.search(r"(?<![a-z0-9])" + re.escape(sig) + end, text) is not None


_Q3_NEGATORS = ("not", "never", "no")


def _strong_disavowal(norm: str) -> bool:
    # A STRONG phrase disavows the asset unless it is itself negated:
    # "not out of scope" means in scope. Phrases that already begin with a
    # negator ("not in scope") are disavowals in their own right.
    for phrase in _Q3_STRONG:
        for m in re.finditer(r"\b" + re.escape(phrase) + r"\b", norm):
            if phrase.startswith(_Q3_NEGATORS):
                return True
            prev_words = re.findall(r"[a-z']+", norm[: m.start()])
            prev = prev_words[-1] if prev_words else ""
            if prev in _Q3_NEGATORS or prev.endswith("n't"):
                continue
            return True
    return False


def _weak_disavowal(value: str) -> bool:
    # A WEAK word disavows scope only as a standalone assessment of the asset,
    # not when it is glued into a hostname or identifier
    # ("Asset: unknown-service.example.com" is a real target, not "unknown").
    for w in _Q3_WEAK:
        if re.search(r"(?<![\w.-])" + re.escape(w) + r"(?![\w-])(?!\.\w)", value):
            return True
    return False


def _q3_scope_negated(text: str) -> bool:
    for ln in text.splitlines():
        norm = ln.replace("-", " ").lower()
        if _strong_disavowal(norm):
            return True
        key = norm.split(":", 1)[0].strip("*`•# ").strip()
        if key in _Q3_SCOPE_KEYS and ":" in ln and _weak_disavowal(ln.split(":", 1)[1].lower()):
            return True
    return False


def cmd_triage(args: argparse.Namespace) -> int:
    finding_path = Path(args.finding)
    if not finding_path.exists():
        say(color(f"  finding not found: {finding_path}", "red"))
        return 2
    text = finding_path.read_text(encoding="utf-8").lower()

    section(f"triage — {finding_path.name}")
    say(color("Running 7-Question Gate (triage-validation skill)", "cyan"))
    say()

    answers = []
    for qid, question, signals in TRIAGE_QUESTIONS:
        # Q7 is INVERTED: presence of a "never-submit" signal = answer is "NO" (kill)
        hit = any(_signal_hit(s, text) for s in signals)
        if qid == "Q3" and hit and _q3_scope_negated(text):
            hit = False  # scope words present, but the finding disavows the scope
        if qid == "Q7":
            answer = "NO — finding matches never-submit category" if hit else "YES"
            ok = not hit
        else:
            answer = "YES — evidence found" if hit else "NO — no supporting evidence in finding"
            ok = hit
        answers.append((qid, question, answer, ok))
        marker = color("✓", "green") if ok else color("✗", "red")
        say(f"  {marker} {color(qid, 'bold')}: {question}")
        say(f"      → {answer}")
        say()

    fail_qs = [q[0] for q in answers if not q[3]]
    say(color("=" * 70, "blue"))
    if not fail_qs:
        say(color("VERDICT: PASS — all 7 questions answered with evidence.", "green"))
        say(color("Eligible for report drafting via `cbh report <finding.md>`.", "dim"))
        return 0
    if len(fail_qs) == 1 and fail_qs[0] in ("Q2", "Q5"):
        say(color(f"VERDICT: DOWNGRADE — failed {fail_qs[0]} (severity / duplication concerns).", "yellow"))
        say(color("Continue but tone down the severity claim.", "dim"))
        return 1
    say(color(f"VERDICT: KILL — failed {','.join(fail_qs)}.", "red"))
    say(color("Per triage-validation discipline: do not draft the report.", "dim"))
    say(color("Address the failing question(s) or move on.", "dim"))
    return 2


# ============================================================
# report — emit a report draft based on finding metadata
# ============================================================
def _mask_report_fences(body: str) -> str:
    """Hide fenced code from heading matching while retaining source offsets."""
    masked = []
    opener = None
    for line in body.splitlines(keepends=True):
        fence = re.match(r"^ {0,3}(`{3,}|~{3,})([^\n]*)", line)
        if opener is not None:
            masked.append(re.sub(r"[^\n]", " ", line))
            if fence:
                marker, rest = fence.groups()
                if marker.startswith(opener) and not rest.strip():
                    opener = None
            continue
        if fence:
            marker, rest = fence.groups()
            if marker.startswith("~") or "`" not in rest:
                opener = marker
                masked.append(re.sub(r"[^\n]", " ", line))
                continue
        masked.append(line)
    return "".join(masked)


def parse_finding_metadata(text: str) -> dict:
    """Best-effort parse of YAML-ish frontmatter + section content."""
    md = {"title": "", "severity": "Medium", "asset": "", "endpoint": "",
          "summary": "", "steps": "", "impact": "", "remediation": ""}
    # A UTF-8 BOM would push `---` off the start, and Windows CRLF line endings
    # (same platform) break the `^---\n` anchor — normalize both (#200).
    text = text.lstrip("﻿").replace("\r\n", "\n")
    # YAML frontmatter
    m = re.match(r"^---\n(.*?)\n---\n(.*)", text, re.S)
    body = text
    if m:
        for line in m.group(1).splitlines():
            if ":" in line:
                k, _, v = line.partition(":")
                md[k.strip().lower()] = v.strip().strip('"').strip("'")
        body = m.group(2)
    # Match headings outside fenced code, then copy the original section text.
    headings_only = _mask_report_fences(body)
    sections = {
        "summary": ("summary", "description"),
        "steps": ("steps", "reproduction", "reproduce", "proof of concept", "proof", "poc"),
        "impact": ("impact",),
        "remediation": ("remediation", "fix", "mitigation", "recommendation", "recommendations"),
    }
    for key, headings in sections.items():
        # keyword may be followed by more words or punctuation on the heading
        # line ("## Steps to reproduce", "## Impact:", "## Proof-of-Concept");
        # it must not be followed by a word character, so it does not match
        # mid-word ("## Stepsister"). It may also follow one qualifier:
        # the report-writing skill's templates use "## Recommended Fix", and
        # this command's own drafts use "## Suggested remediation".
        pattern = (r"^##[ \t]*(?:(?:suggested|recommended|proposed)[ \t]+)?(?:" + "|".join(headings)
                   + r")(?!\w)[^\n]*\n(.*?)(?=^#{1,2}(?!#)|\Z)")
        match = re.search(pattern, headings_only, re.I | re.M | re.S)
        if match and not md.get(key):
            start, end = match.span(1)
            md[key] = body[start:end].strip()
    # First line as title if missing
    if not md["title"]:
        for line in headings_only.splitlines():
            line = line.strip()
            if line.startswith("# "):
                md["title"] = line[2:].strip()
                break
    return md


def render_report(md: dict, platform: str, reporter: str = None) -> str:
    """Render a report draft using the report-writing + bugcrowd-reporting style.
    Built with plain string concatenation to avoid textwrap.dedent issues with
    multi-line interpolated content."""
    title = md.get("title") or "Untitled finding"
    severity = md.get("severity") or "Medium"
    summary = md.get("summary") or "(fill in)"
    steps = md.get("steps") or "(fill in — curl commands per step)"
    impact = md.get("impact") or "(fill in — concrete dollar / PII / state impact)"
    remediation = md.get("remediation") or "(fill in)"
    asset = md.get("asset") or md.get("endpoint") or "(fill in)"
    # Never leak the OS login name into a public draft (#190): take the handle
    # from --reporter / CBH_REPORTER, else a placeholder the operator fills in.
    handle = reporter or os.environ.get("CBH_REPORTER")
    user = handle or "(your handle)"
    today = datetime.date.today().isoformat()

    if platform == "bugcrowd":
        return f"""# {title}

**Bug type (VRT):** _to be filled in — pick the closest match from VRT 1.x and include the manual override paragraph below if defaults underrate impact._
**Severity:** {severity}
**Asset:** {asset}
**Date:** {today}

## Severity request

The closest VRT category for this finding is _<VRT-path>_, which Bugcrowd defaults to **<default-severity>**. **I am requesting evaluation at {severity}** for the following reasons:

1. _<concrete impact reason>_
2. _<exploit complexity reason>_
3. _<chained-finding cross-reference if applicable>_

## Summary
{summary}

## Steps to reproduce
{steps}

## Impact
{impact}

## Suggested remediation
{remediation}

## Researcher account
- Bugcrowd handle: {handle or '_<your-handle>_'}
- Test account email: _<your-alias>@bugcrowdninja.com_
"""

    if platform == "immunefi":
        slug = re.sub(r"[^a-z0-9]+", "_", title.lower())
        return f"""# {title}

**Severity:** {severity}
**Chain ID / Contract:** {asset}
**Reporter:** {user}
**Date:** {today}

## Summary
{summary}

## Vulnerability Details
{impact}

## Steps to reproduce (Foundry PoC required)
```bash
forge test --match-test test_{slug} -vvv
```
{steps}

## Proof of Concept
_Attach the Foundry test file producing the exploit._

## Suggested remediation
{remediation}
"""

    common = f"""# {title}

**Severity:** {severity}
**Asset:** {asset}
**Reporter:** {user}
**Date:** {today}

## Summary
{summary}

## Steps to reproduce
{steps}

## Impact
{impact}

## Suggested remediation
{remediation}
"""

    if platform == "intigriti":
        return common + "\n## CVSS 3.1 vector\n`AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:N/A:N` (fill in)\n"

    # Default: H1
    return common


def cmd_report(args: argparse.Namespace) -> int:
    finding_path = Path(args.finding)
    if not finding_path.exists():
        say(color(f"  finding not found: {finding_path}", "red"))
        return 2
    md = parse_finding_metadata(finding_path.read_text(encoding="utf-8"))
    platform = "h1" if args.platform == "hackerone" else args.platform
    draft = render_report(md, platform, reporter=getattr(args, "reporter", None))
    if args.out:
        out_path = Path(args.out).resolve()
        cwd = Path.cwd().resolve()
        # Ancestry check, not str.startswith (which a `<cwd>-evil` sibling bypasses).
        if cwd not in out_path.parents:
            print("[error] --out path must be within cwd", file=sys.stderr); return 1
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(draft, encoding="utf-8")
        section(f"report — {args.platform}")
        say(f"  Draft written: {color(str(out_path), 'bold')}")
        say()
        say(color("Next:", "bold"))
        say("  • Review the draft — every (fill in) needs operator content")
        say("  • Apply evidence-hygiene before attaching screenshots")
        say(f"  • Submit on {args.platform}")
    else:
        print(draft)
    return 0


# ============================================================
# correlate — match observed blind-XSS OOB callbacks to planted canaries
# ============================================================
def _load_memory():
    """engine/memory.py is a flat script (clone-mode only). Returns the module or None."""
    engine_dir = REPO_ROOT / "engine"
    if not (engine_dir / "memory.py").is_file():
        return None
    if str(engine_dir) not in sys.path:
        sys.path.insert(0, str(engine_dir))
    import memory as memory_mod  # noqa: PLC0415 (lazy, clone-mode-only import)
    return memory_mod


def cmd_correlate(args: argparse.Namespace) -> int:
    mem = _load_memory()
    if mem is None:
        say(color("  correlate needs engine/memory.py (clone mode only)", "red"))
        return 2
    if args.dir:
        os.environ["BUGHUNTER_MEMORY_DIR"] = args.dir
    if args.tokens in (None, "-"):
        raw = sys.stdin.read()
    else:
        p = Path(args.tokens)
        if not p.exists():
            say(color(f"  tokens file not found: {p}", "red"))
            return 2
        raw = p.read_text(encoding="utf-8")
    observed = [ln.strip() for ln in raw.splitlines() if ln.strip()]
    findings = mem.correlate_callbacks(observed)
    section("correlate — blind-XSS OOB callbacks")
    if not findings:
        pend = mem.pending_plants()
        say(f"  No new callbacks matched. {len(pend)} plant(s) still outstanding.")
        return 0
    for f in findings:
        say(f"  {color('CALLBACK', 'green')} {f['vuln_class']} @ {f['url']} "
            f"(canary {f['canary']}, sink {f['param'] or '-'}, engagement {f['engagement']})")
        if args.record:
            mem.record_finding(f["engagement"], f["host"], [], f,
                               {"severity": f["severity"], "reason": f["evidence"]})
    say()
    say(f"  {len(findings)} new finding(s)"
        + (" recorded to the ledger." if args.record else " (use --record to file them)."))
    return 0


# ============================================================
# surface — consume a recon manifest, print the ranked surface
# ============================================================
def _load_diff_engine():
    """engine/diff.py is a flat script (not packaged with cbh) — only available in
    clone mode. Returns the imported module, or None if unavailable."""
    engine_dir = REPO_ROOT / "engine"
    if not (engine_dir / "diff.py").is_file():
        return None
    if str(engine_dir) not in sys.path:
        sys.path.insert(0, str(engine_dir))
    import diff as diff_engine  # noqa: PLC0415 (lazy, clone-mode-only import)
    return diff_engine


def _resolve_recon_manifest(target: str, explicit_manifest: str | None) -> tuple[Path | None, str | None]:
    """Resolve recon/<target>/manifest.json, kept inside the recon/ tree.

    A user-supplied target feeds a path join, so a traversal value (../../x, an
    absolute path, an embedded slash) could otherwise read or write outside
    recon/. Validate the target as a hostname first (fail-closed), then confirm
    the resolved path really sits under recon/. Returns (path, None) or (None, error)."""
    if explicit_manifest:
        return Path(explicit_manifest), None
    safe_target = _recon_hostname(target)
    if safe_target is None:
        return None, f"invalid target: {target}"
    for base in (REPO_ROOT / "recon", Path.cwd() / "recon"):
        safe_base = base.resolve()
        cand = (safe_base / safe_target / "manifest.json").resolve()
        if safe_base in cand.parents and cand.exists():
            return cand, None
    return None, f"no recon manifest for {target}. Run:  cbh recon {target}"


def cmd_diff(args: argparse.Namespace) -> int:
    diffmod = _load_diff_engine()
    if diffmod is None:
        print("[error] cbh diff needs a full repo clone (engine/diff.py not found); "
              "the pip-installed cbh package doesn't bundle it", file=sys.stderr)
        return 1

    target = args.target
    mpath, err = _resolve_recon_manifest(target, getattr(args, "manifest", None))
    if err:
        print(f"[error] {err}", file=sys.stderr)
        return 1
    if not mpath or not mpath.exists():
        print(f"[error] no recon manifest for {target}. Run:  cbh recon {target}", file=sys.stderr)
        return 1
    try:
        current = json.loads(mpath.read_text(encoding="utf-8"))
    except Exception as e:
        print(f"[error] could not parse {mpath}: {e}", file=sys.stderr)
        return 1
    if not isinstance(current, dict):
        print(f"[error] invalid recon manifest at {mpath}: expected a JSON object", file=sys.stderr)
        return 1

    snapshots_dir = mpath.parent / ".snapshots"
    snapshots_dir.mkdir(parents=True, exist_ok=True)

    baseline = None
    baseline_path = diffmod.latest_snapshot(snapshots_dir)
    if baseline_path is not None:
        try:
            loaded_baseline = json.loads(baseline_path.read_text(encoding="utf-8"))
        except Exception as e:
            print(f"[warn] could not parse snapshot {baseline_path}: {e} — treating as first run",
                  file=sys.stderr)
        else:
            if isinstance(loaded_baseline, dict):
                baseline = loaded_baseline
            else:
                print(f"[warn] invalid snapshot {baseline_path}: expected a JSON object — "
                      "treating as first run", file=sys.stderr)

    diff = diffmod.diff_manifests(baseline, current)
    report = diffmod.format_diff_report(diff)

    section(f"diff — {diff.get('target', target)}")
    say(report)

    report_path = mpath.parent / "REGRESSION.md"
    report_path.write_text(report, encoding="utf-8")
    say(f"  {report_path}")

    if not getattr(args, "no_save", False):
        new_snapshot = snapshots_dir / diffmod.snapshot_filename()
        new_snapshot.write_text(json.dumps(current, indent=2) + "\n", encoding="utf-8")
        say(f"  {new_snapshot}  {color('(new baseline)', 'dim')}")

    if diffmod.has_signal(diff) and not diff.get("first_run"):
        say()
        say(f"  Next: {color('/surface ' + target, 'bold')} to re-rank, "
            f"or hunt the new assets/surface listed above first")
    return 0


def cmd_surface(args: argparse.Namespace) -> int:
    target = args.target
    mpath, err = _resolve_recon_manifest(target, getattr(args, "manifest", None))
    if err:
        print(f"[error] {err}", file=sys.stderr)
        return 1
    if not mpath or not mpath.exists():
        print(f"[error] no recon manifest for {target}. Run:  cbh recon {target}", file=sys.stderr)
        return 1
    try:
        m = json.loads(mpath.read_text(encoding="utf-8"))
    except Exception as e:
        print(f"[error] could not parse {mpath}: {e}", file=sys.stderr)
        return 1

    if not isinstance(m, dict):
        print(f"[error] invalid recon manifest at {mpath}: expected a JSON object", file=sys.stderr)
        return 1
    if not isinstance(m.get("counts", {}), dict) or not isinstance(m.get("ranked_surface", []), list):
        print(f"[error] invalid recon manifest at {mpath}: invalid counts or ranked_surface", file=sys.stderr)
        return 1
    if any(not isinstance(row, dict) for row in m.get("ranked_surface", [])):
        print(f"[error] invalid recon manifest at {mpath}: ranked_surface entries must be objects", file=sys.stderr)
        return 1

    section(f"surface — {m.get('target', target)}")
    c = m.get("counts", {})
    say(f"  {c.get('live', '?')} live / {c.get('resolved', '?')} resolved / "
        f"{c.get('subdomains', '?')} subdomains   ·   {mpath}")
    ranked = m.get("ranked_surface", [])
    colors = {"P1": "green", "P2": "yellow", "KILL": "dim"}
    for prio, label in (("P1", "Priority 1 — start here"),
                        ("P2", "Priority 2 — after P1"),
                        ("KILL", "Kill list — skip")):
        items = [r for r in ranked if r.get("priority") == prio]
        if not items:
            continue
        say()
        say(color(label, "bold"))
        for r in items:
            classes = ", ".join(r.get("bug_classes", [])) or color("no class match", "dim")
            say(f"  {color(r.get('url') or r.get('host'), colors.get(prio, 'cyan'))}")
            say(f"      {classes}   ·   {r.get('rationale', '')}")
    secrets = m.get("secrets", [])
    idf = m.get("identity_fabric", {})
    if secrets:
        say()
        say(color(f"  ⚠ {len(secrets)} secret(s) flagged in manifest", "red"))
    if idf:
        say(color(f"  identity fabric: {', '.join(idf.keys())}", "cyan"))
    say()
    say(f"  Next: {color('/hunt ' + target, 'bold')} in Claude Code, "
        f"or {color('cbh classify <url>', 'bold')} for a single URL")
    return 0


# ============================================================
# scope import — program scope -> scope.md
# ============================================================
def cmd_scope_import(args: argparse.Namespace) -> int:
    from cbh import scope_import as si

    def warn(msg: str):
        print(f"[scope] {msg}", file=sys.stderr)

    sources = [x for x in (args.ref, args.json, args.text) if x]
    if len(sources) != 1:
        print("[error] give exactly one source: a program reference (h1:<handle>, "
              "bugcrowd:<handle>, intigriti:<handle>, yeswehack:<handle> or a program URL), "
              "--json FILE, or --text FILE ('-' for stdin)", file=sys.stderr)
        return 2
    try:
        if args.ref:
            platform, handle = si.parse_ref(args.ref)
            if args.data:
                data = json.loads(Path(args.data).read_text(encoding="utf-8"))
                where = args.data
            else:
                data, where = si.load_platform(platform, refresh=args.refresh, log=warn)
            rec = si.find_program(platform, data, handle)
            program = si.program_from_record(platform, rec)
            program.source = "bounty-targets-data"
            if program.platform == "hackerone" and rec.get("submission_state") not in (None, "open"):
                warn(f"program submission state is {rec.get('submission_state')!r}")
            warn(f"{program.platform}/{program.handle} from {where}")
        elif args.json:
            program = si.program_from_json(
                json.loads(Path(args.json).read_text(encoding="utf-8")),
                allow_partial=getattr(args, "allow_partial", False))
            program.source = "HackerOne MCP / JSON"
        else:
            raw = sys.stdin.read() if args.text == "-" else Path(args.text).read_text(encoding="utf-8")
            program = si.program_from_text(raw, name=args.name or "program")
            program.source = "pasted program text"
    except (ValueError, LookupError, RuntimeError, OSError) as e:
        print(f"[error] {e}", file=sys.stderr)
        return 1

    s = program.summary()
    if args.out:
        out = Path(args.out).expanduser()
        if out.exists():
            text = si.merge(out.read_text(encoding="utf-8"), program)
            action = "updated"
        else:
            out.parent.mkdir(parents=True, exist_ok=True)
            text = si.render(program, title=args.name)
            action = "wrote"
        out.write_text(text, encoding="utf-8")
        warn(f"{action} {out}")
    else:
        sys.stdout.write(si.render(program, title=args.name))
    warn(f"{s['in_rules']} in-scope rule(s), {s['out_rules']} out-of-scope rule(s), "
         f"{s['review']} entr{'y' if s['review'] == 1 else 'ies'} to review by hand, "
         f"{s['other']} non-host asset(s)"
         + (f", {s['covered']} path-limited asset(s) already covered" if s["covered"] else ""))
    if s["review"]:
        warn("entries under '## Needs manual review' are NOT rules until you move them")
    if s["in_rules"] == 0:
        warn("no in-scope host rules: default deny will reject every target")
    if getattr(program, "partial", False):
        warn("PARTIAL scope import (--allow-partial): the export was truncated, so missing "
             "out-of-scope rules may leave excluded hosts testable — re-import a complete "
             "export before running the engine")
    return 0


# ============================================================
# Main dispatcher
# ============================================================
def main() -> int:
    # Windows/non-UTF-8 consoles default stdout to the code page (cp1252), which
    # crashes on the check/cross/arrow/em-dash glyphs the CLI prints. Force UTF-8
    # (matches engine/engine.py:main).
    for _stream in (sys.stdout, sys.stderr):
        try:
            _stream.reconfigure(encoding="utf-8")
        except (AttributeError, ValueError):
            pass
    parser = argparse.ArgumentParser(
        prog="cbh",
        description=("claude-bughunter CLI — terminal-native deterministic runner.\n"
                     "SECONDARY interface; slash commands (/hunt, /recon, /triage, /report) "
                     "in Claude Code are PRIMARY. Use cbh for CI/CD, scripted runs, "
                     "deterministic verification, or when not in a Claude Code session."),
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog=textwrap.dedent("""\
            Examples:
              cbh recon hackerone.com
              cbh recon target.com --burp                  # route via Burp proxy
              cbh classify "https://api.target.com/v1/users/42?next=https://evil.com"
              cbh triage findings/idor-2026-05-15.md
              cbh report findings/idor-2026-05-15.md --platform bugcrowd --out draft.md
              cbh scope import h1:acme -o ~/Targets/acme/scope.md

            For LLM-driven hunting with full skill context, use the slash commands
            inside Claude Code: /hunt /recon /triage /report /validate /chain /autopilot
            See docs/cbh-cli.md for the "when to use which" matrix.
            """),
    )
    sub = parser.add_subparsers(dest="command", required=True)

    def _add_proxy_args(p):
        p.add_argument("--burp", action="store_true",
                       help="Route HTTP through Burp Suite proxy (auto-detects 127.0.0.1:8080)")
        p.add_argument("--proxy", help="Explicit proxy URL (overrides --burp)")

    p_recon = sub.add_parser("recon", help="passive recon + live-host probe + summary")
    p_recon.add_argument("target", help="root domain, e.g. hackerone.com")
    p_recon.add_argument("--out", help="output directory for recon/<target>/ "
                         "(default: repo recon/ in a clone, ./recon/ when installed)")
    _add_proxy_args(p_recon)
    p_recon.set_defaults(func=cmd_recon)

    p_surface = sub.add_parser("surface", help="rank a target's attack surface from its recon manifest")
    p_surface.add_argument("target", help="target whose recon/<target>/manifest.json to read")
    p_surface.add_argument("--manifest", help="explicit path to a manifest.json")
    p_surface.set_defaults(func=cmd_surface)

    p_diff = sub.add_parser("diff", help="regression diff: what's new since the last recon snapshot")
    p_diff.add_argument("target", help="target whose recon/<target>/manifest.json to compare")
    p_diff.add_argument("--manifest", help="explicit path to the current manifest.json")
    p_diff.add_argument("--no-save", action="store_true",
                        help="diff against the last snapshot but don't save a new one "
                             "(dry run — e.g. re-checking without advancing the baseline)")
    p_diff.set_defaults(func=cmd_diff)

    p_class = sub.add_parser("classify", help="pattern-match URL to hunt-* skills")
    p_class.add_argument("url", help="single URL to classify")
    _add_proxy_args(p_class)
    p_class.set_defaults(func=cmd_classify)

    p_triage = sub.add_parser("triage", help="run 7-Question Gate on a finding")
    p_triage.add_argument("finding", help="path to finding markdown file")
    p_triage.set_defaults(func=cmd_triage)

    p_report = sub.add_parser("report", help="emit a report draft")
    p_report.add_argument("finding", help="path to finding markdown file")
    p_report.add_argument("--platform", default="h1",
                          choices=["h1", "hackerone", "bugcrowd", "intigriti", "immunefi"],
                          help="target platform ('hackerone' is an alias of 'h1')")
    p_report.add_argument("--reporter", default=None,
                          help="your platform handle for the Reporter line "
                               "(or set CBH_REPORTER); omitted -> placeholder")
    p_report.add_argument("--out", help="write draft to this path (else print to stdout)")
    p_report.set_defaults(func=cmd_report)

    p_scope = sub.add_parser("scope", help="program scope tools (import a program's scope into scope.md)")
    scope_sub = p_scope.add_subparsers(dest="scope_command", required=True)
    p_import = scope_sub.add_parser(
        "import", help="build or refresh scope.md from a program's published scope",
        description=("Build or refresh an engagement scope.md from a bug bounty program's scope. "
                     "Public HackerOne / Bugcrowd / Intigriti / YesWeHack programs come from "
                     "bounty-targets-data (no API key). Only unambiguous hosts, wildcards, IPs "
                     "and CIDRs become rules; everything else is listed for manual review."))
    p_import.add_argument("ref", nargs="?",
                          help="h1:<handle>, bugcrowd:<handle>, intigriti:<handle>, "
                               "yeswehack:<handle>, or a program URL")
    p_import.add_argument("--json", metavar="FILE",
                          help="HackerOne MCP get_program_scope / get_my_program output "
                               "(private programs), or one bounty-targets-data record")
    p_import.add_argument("--text", metavar="FILE",
                          help="program-page text with In scope / Out of scope lists ('-' = stdin)")
    p_import.add_argument("-o", "--out", metavar="SCOPE_MD",
                          help="scope.md to write; an existing file is refreshed in place, "
                               "keeping hand-written rules (default: print to stdout)")
    p_import.add_argument("--name", help="title for a new scope.md / name for --text input")
    p_import.add_argument("--data", metavar="FILE",
                          help="use a local bounty-targets-data dump instead of downloading it")
    p_import.add_argument("--refresh", action="store_true",
                          help="re-download the dump even if the cached copy is fresh (<6h)")
    p_import.add_argument("--allow-partial", action="store_true",
                          help="import a truncated HackerOne export anyway (dangerous: missing "
                               "out-of-scope rules can leave excluded hosts testable)")
    p_import.set_defaults(func=cmd_scope_import)

    p_corr = sub.add_parser("correlate",
                            help="match observed blind-XSS OOB callbacks to planted canaries (cross-run)")
    p_corr.add_argument("tokens", nargs="?", default="-",
                        help="file of observed canary tokens, one per line ('-' or omitted = stdin)")
    p_corr.add_argument("--record", action="store_true",
                        help="also file matched callbacks into the findings ledger")
    p_corr.add_argument("--dir", help="ledger dir (default ~/.claude/bughunter/memory)")
    p_corr.set_defaults(func=cmd_correlate)

    args = parser.parse_args()
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())
