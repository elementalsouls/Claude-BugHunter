#!/usr/bin/env python3
"""
osint.py — deterministic OSINT / scope-expansion phase.

Given a domain, the FIRST step is discovering the in-scope footprint — subdomains,
live hosts, services, tech — not jumping straight to the apex page. This shells out
to the installed passive tools (subfinder, assetfinder) + certificate transparency
(crt.sh), scope-filters the results, then probes each host for liveness + tech stack.
The live in-scope targets feed per-target recon. No LLM in enumeration (it's mechanical).

PD httpx isn't reliably present (the `httpx` on PATH is often the Python lib), so the
liveness/tech probe uses a robust curl-based fingerprint that always works.
"""
import ipaddress
import json
import re
import subprocess
from shutil import which
from tempfile import TemporaryDirectory
from pathlib import Path
from urllib.parse import urljoin, urlparse

MAX_REDIRECTS = 5


def _run(cmd, timeout=120):
    try:
        return subprocess.run(cmd, capture_output=True, text=True,
                              encoding="utf-8", errors="replace", timeout=timeout).stdout
    except Exception:
        return ""


def enumerate_subdomains(apex, log=print):
    subs = {apex}
    if which("subfinder"):
        out = _run(["subfinder", "-d", apex, "-silent"], 150)
        names = [x.strip().lower() for x in out.splitlines() if x.strip()]
        subs.update(names)
        log(f"osint: subfinder -> {len(names)} name(s)")
    if which("assetfinder"):
        out = _run(["assetfinder", "--subs-only", apex], 90)
        names = [x.strip().lower() for x in out.splitlines() if x.strip()]
        subs.update(names)
        log(f"osint: assetfinder -> +{len(names)} name(s)")
    crt = _run(["curl", "-s", "-g", "-m", "25", "--", f"https://crt.sh/?q=%25.{apex}&output=json"], 30)
    try:
        rows = json.loads(crt)
    except (ValueError, TypeError):
        log("osint: crt.sh (no data / slow)")
        return subs
    if not isinstance(rows, list):
        log("osint: crt.sh (unexpected response)")
        return subs
    c = 0
    malformed = False
    for x in rows:
        names = x.get("name_value") if isinstance(x, dict) else None
        if not isinstance(names, str):
            malformed = True
            continue
        for nm in names.split("\n"):
            nm = nm.strip().lower()
            if nm and "*" not in nm:
                subs.add(nm); c += 1
    log(f"osint: crt.sh -> +{c} name(s)")
    if malformed:
        log("osint: crt.sh skipped malformed entries - results may be incomplete")
    return subs


def _fingerprint(headers, body):
    tech = []
    for h in ("server", "x-powered-by", "x-generator"):
        if headers.get(h):
            tech.append(headers[h])
    b = body[:8000].lower()
    for marker, name in [("/_next/", "Next.js"), ("__next_data__", "Next.js"), ("/_nuxt/", "Nuxt"),
                         ("ng-version", "Angular"), ("data-reactroot", "React"), ("wp-content", "WordPress"),
                         ("gatsby", "Gatsby"), ("cdn.shopify", "Shopify"), ("drupal-", "Drupal"),
                         ("readme.io", "ReadMe"), ("gitbook", "GitBook"), ("docusaurus", "Docusaurus")]:
        if marker in b and name not in tech:
            tech.append(name)
    return tech


def probe(host, timeout=12, allow=None):
    """Probe https then http; return target dict or None if dead.

    Redirects are walked one hop at a time (never curl `-L`): a hop is followed
    only when `allow(next_url)` holds, so a 30x to an excluded subdomain or a
    third-party host is not fetched (#274). `allow=None` follows nothing.

    A host that answered is live, however its redirects end: a loop (common for
    a cookie-less client) or a chain longer than MAX_REDIRECTS reports the last
    hop as-is instead of falling through to "dead"."""
    with TemporaryDirectory(prefix="cbh-osint-") as scratch:
        for scheme in ("https", "http"):
            url = f"{scheme}://{host}/"
            body_path = Path(scratch) / scheme
            visited = {url}
            for hop in range(MAX_REDIRECTS + 1):
                out = _run(["curl", "-s", "-g", "-m", str(timeout), "-D", "-", "-o", str(body_path), "--", url], timeout + 6)
                codes = re.findall(r'^HTTP/\S+\s+(\d{3})', out, re.M)
                if not codes:
                    break                               # dead on this scheme — try the next
                headers = {}
                for line in out.splitlines():
                    m = re.match(r'^([A-Za-z0-9\-]+):\s*(.*?)\s*$', line)
                    if m:
                        headers.setdefault(m.group(1).lower(), m.group(2))
                status = int(codes[-1])
                loc = headers.get("location")
                if status in (301, 302, 303, 307, 308) and loc:
                    nxt = urljoin(url, loc)
                    if allow and hop < MAX_REDIRECTS and nxt not in visited and allow(nxt):
                        url, headers = nxt, {}
                        visited.add(url)
                        continue                        # follow this one hop
                    # not allowed (or no allow fn), a loop, or out of hops:
                    # stop and report this hop as-is
                try:
                    body = body_path.read_text(encoding="utf-8", errors="replace")
                except OSError:
                    body = ""
                title = (re.search(r'<title[^>]*>([^<]*)', body, re.I) or [None, ""])[1].strip()
                return {"host": host, "url": url, "status": status,
                        "server": headers.get("server", ""), "title": title[:70],
                        "tech": _fingerprint(headers, body)}
    return None


def _run_stdin(cmd, stdin, timeout=240):
    try:
        return subprocess.run(cmd, input=stdin, capture_output=True, text=True,
                              encoding="utf-8", errors="replace", timeout=timeout).stdout
    except Exception:
        return ""


def _pd_httpx():
    """Return the ProjectDiscovery httpx binary (httpx-toolkit) — NEVER the Python `httpx`
    lib that often shadows `httpx` on PATH. None if a real PD binary isn't found."""
    for cand in ("httpx-toolkit",):
        if which(cand):
            try:
                r = subprocess.run([cand, "-version"], capture_output=True, text=True,
                                   encoding="utf-8", errors="replace", timeout=10)
                blob = (r.stdout + r.stderr).lower()
                if "projectdiscovery" in blob or "current version" in blob:
                    return cand
            except Exception:
                pass
    return None


def probe_hosts(hosts, log=print, scope=None):
    """Liveness + tech probe. Prefers PD httpx-toolkit (batch, rich tech-detect); curl fallback.

    When `scope` is given, out-of-scope hosts are dropped before probing and the
    curl fallback follows redirects only within scope (#274)."""
    if scope is not None:
        hosts = [h for h in hosts if scope.in_scope_host(h)]
    allow = scope.in_scope_host if scope is not None else None
    pd = _pd_httpx()
    if pd:
        out = _run_stdin([pd, "-silent", "-json", "-sc", "-title", "-td", "-server",
                          "-timeout", "12", "-no-color"], "\n".join(hosts))
        targets = []
        for line in out.splitlines():
            try:
                d = json.loads(line)
                targets.append({"host": d.get("input") or urlparse(d.get("url", "")).hostname,
                                "url": d.get("url", ""), "status": d.get("status_code"),
                                "server": d.get("webserver", ""), "title": (d.get("title") or "")[:70],
                                "tech": d.get("tech", []) or []})
            except Exception:
                pass
        return targets, pd
    targets = [probe(h, allow=allow) for h in hosts]
    return [t for t in targets if t], "curl(fallback — install PD httpx-toolkit)"


def _is_ip(host):
    try:
        ipaddress.ip_address(host)
        return True
    except ValueError:
        return False


def enumeration_roots(scope):
    """Subdomain-enumeration roots taken from the authorized scope.

    Truncating a seed to its last two labels lands on the public suffix for
    multi-label TLDs (example.co.uk -> co.uk), so enumeration queried the whole
    suffix and the in-scope filter discarded everything. Instead: every domain
    rule in scope is a root; a seed covered by one uses the shortest covering
    root; an uncovered seed is enumerated as its full hostname. No suffix list.
    """
    domains = set()
    for p in scope.in_scope:
        p = p.strip().lower().rstrip(".")
        if p.startswith("*."):
            p = p[2:]
        if not p or "/" in p or ":" in p or p.startswith("re:") or "." not in p:
            continue
        if _is_ip(p):
            continue
        domains.add(p)
    roots = set(domains)
    for seed in scope.seeds:
        try:
            host = urlparse(seed if "://" in seed else "//" + seed).hostname
        except ValueError:
            continue
        if not host:
            continue
        host = host.lower().rstrip(".")
        if _is_ip(host):
            continue
        covering = [d for d in domains if host == d or host.endswith("." + d)]
        roots.add(min(covering, key=len) if covering else host)
    return sorted(roots)


def osint(scope, log=print, max_probe=80):
    """Return live in-scope targets [{host,url,status,server,title,tech}]."""
    apexes = enumeration_roots(scope)
    log(f"osint: apex domain(s): {', '.join(apexes) or '(none)'}")

    subs = set()
    for apex in apexes:
        subs |= enumerate_subdomains(apex, log)
    in_scope = [s for s in sorted(subs) if scope.in_scope_host(s)]
    log(f"osint: {len(subs)} name(s) discovered -> {len(in_scope)} in scope; probing liveness + tech...")

    probed = in_scope[:max_probe]
    targets, tool = probe_hosts(probed, log, scope=scope)
    for t in targets:
        log(f"osint:   LIVE  {(t.get('host') or '?'):28s} [{t.get('status')}] "
            f"{('· ' + ', '.join(t['tech'])) if t.get('tech') else ''}")
    dead = len(probed) - len(targets)
    log(f"osint: {len(targets)} live target(s) via {tool}, {dead} dead/no-DNS "
        f"(decommissioned; verify before claiming takeover)")
    return targets


if __name__ == "__main__":
    import sys
    sys.path.insert(0, __file__.rsplit("/", 1)[0])
    from scope import Scope
    if len(sys.argv) > 1:
        dom = sys.argv[1].replace("https://", "").replace("http://", "").strip("/")
        sc = Scope(in_scope=[dom, "*." + dom], seeds=["https://" + dom + "/"], name="adhoc")
        for t in osint(sc):
            print(f"  {t['url']:38s} [{t['status']}] {t['server']:18s} {', '.join(t['tech'])}")
    else:
        print("usage: python3 osint.py <domain>")
