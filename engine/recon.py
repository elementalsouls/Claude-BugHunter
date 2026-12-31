#!/usr/bin/env python3
"""
recon.py — deterministic SPA-aware attack-surface recon.

Agent-driven recon times out on real SPAs: every path returns the app shell, so
"crawling" finds nothing and the model burns its budget. The real surface lives in
the JavaScript bundles (the app references its own API routes / backend hosts). That
extraction is mechanical, so we do it in CODE — no LLM in the find-step:

  fetch seed HTML + robots/sitemap  ->  pull same-origin JS bundles  ->  regex-mine
  endpoints (relative /api routes, absolute backend hosts, forms, Next.js data)  ->
  scope-filter  ->  deterministic vuln-class heuristic

This is exactly the technique that surfaces a SPA's real API endpoints by hand (e.g. an
unauthenticated chat/LLM route buried in a bundle). Classification is a cheap keyword
heuristic (the agent is reserved for the HUNT phase, where judgment is needed).

stdlib-only fallback; uses `requests` if available (gzip/redirects handled cleanly).
"""
import re
from collections import Counter
from shutil import which
from urllib.parse import urljoin, urlparse

_UA = ("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
       "(KHTML, like Gecko) Chrome/124.0 Safari/537.36")

import gzip
import urllib.error
import urllib.request

MAX_REDIRECTS = 5


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    """A 3xx is surfaced as an HTTPError instead of being auto-followed, so recon
    decides each hop against scope rather than chasing Location anywhere (#181)."""
    def redirect_request(self, *a, **k):
        return None


_OPENER = urllib.request.build_opener(_NoRedirect)


def _walk(fetch_one, url, allow):
    """Follow redirects one hop at a time, only while allow(next) is true.

    fetch_one(u) -> (status:int, location:str|None, result). Returns the result of
    the last response reached in scope. allow=None follows nothing (safe default);
    an off-scope hop is never requested — the last in-scope response is returned."""
    result = None
    for _ in range(MAX_REDIRECTS + 1):
        status, loc, result = fetch_one(url)
        if allow is not None and loc and 300 <= status < 400:
            nxt = urljoin(url, loc)
            if allow(nxt):
                url = nxt
                continue
        break
    return result


try:
    import requests
    _SESS = requests.Session()
    _SESS.headers["User-Agent"] = _UA

    def _get(url, timeout=20, allow=None):
        def one(u):
            try:
                r = _SESS.get(u, timeout=timeout, allow_redirects=False)
                return (r.status_code, r.headers.get("location"),
                        (r.text, r.url, {k.lower(): v for k, v in r.headers.items()}))
            except Exception:
                return 0, None, ("", u, {})
        return _walk(one, url, allow)
except ImportError:                          # stdlib fallback
    def _get(url, timeout=20, allow=None):
        def one(u):
            try:
                req = urllib.request.Request(u, headers={"User-Agent": _UA, "Accept-Encoding": "gzip"})
                r = _OPENER.open(req, timeout=timeout)
                data = r.read()
                if r.headers.get("Content-Encoding") == "gzip":
                    data = gzip.decompress(data)
                return (r.status, None,
                        (data.decode("utf-8", "replace"), r.geturl(),
                         {k.lower(): v for k, v in r.headers.items()}))
            except urllib.error.HTTPError as e:
                hdrs = {k.lower(): v for k, v in (e.headers or {}).items()}
                return e.code, hdrs.get("location"), ("", u, hdrs)
            except Exception:
                return 0, None, ("", u, {})
        return _walk(one, url, allow)

JS_SRC = re.compile(r'<script[^>]+src=["\']([^"\']+\.js[^"\']*)["\']', re.I)
REL_API = re.compile(
    r'''["'`](/(?:api|rest|graphql|v\d[\w.]*|auth|oauth|users?|account|admin|internal|webhook|'''
    r'''upload|download|files?|proxy|fetch|search|query|email|chat|ai|llm|gateway|service|'''
    r'''session|token|export|import|report|invoice|order)[A-Za-z0-9/_.\-]*)["'`]''')
# The port is part of the URL: without it a backend on :8443 was mined as the
# same host on 443, and the path after the port was dropped with it.
ABS_URL = re.compile(r'https?://[A-Za-z0-9.\-]+(?::\d{1,5})?(?:/[A-Za-z0-9/_.\-]*)?')
NEXT_DATA = re.compile(r'/_next/data/[A-Za-z0-9/_.\-]+')
FORM_BLOCK = re.compile(r'<form[\s\S]{0,600}?</form>', re.I)
FORM_OPEN = re.compile(r'''<form(?:"[^"]*"|'[^']*'|[^>"'])*>''', re.I)
# (?<![\w-]) so data-action / formaction / data-name are not read as action / name
FORM_ACTION = re.compile(r'(?<![\w-])action=["\']([^"\']*)["\']', re.I)
INPUT_NAME = re.compile(r'(?<![\w-])name=["\']([^"\']+)["\']', re.I)

# third-party / framework noise to exclude from "absolute backend host" mining
NOISE = re.compile(
    r'w3\.org|schema\.org|googleapis|gstatic|fonts?\.|sentry|google-?analytics|googletagmanager|'
    r'cloudflare|jsdelivr|unpkg|npmjs|github\.com|mozilla|react\.dev|nextjs\.org|vimeo|'
    r'example\.(com|org)|doubleclick|hotjar|segment|intercom|facebook|linkedin|twitter|youtube', re.I)

# an item is real attack surface (vs. a marketing/content page) if its path looks like an
# API/auth/file route, OR it carries a query parameter, OR it's a form submission.
API_HINT = re.compile(
    r'/(api|rest|graphql|gql|v\d[\w.]*|internal|webhook|auth|oauth|token|sso|saml|login|signin|'
    r'register|upload|download|admin|proxy|fetch|gateway|service|session|export|import|search|'
    r'query|user|users|account|order|invoice|file|files|report|_next/data)(/|$)', re.I)


def _testable(item):
    u = item.get("url", "")
    return bool(API_HINT.search(urlparse(u).path)) or "?" in u or \
        item.get("source") == "form" or bool(item.get("param"))


def _mine(text, found_rel, found_abs, base=""):
    # found_rel stores (base, relpath) so each route is later resolved against the
    # document it was mined from — not a single shared seed origin (fixes multi-seed).
    for m in REL_API.findall(text):
        found_rel.add((base, m))
    for m in NEXT_DATA.findall(text):
        found_rel.add((base, m))
    for m in ABS_URL.findall(text):
        if not NOISE.search(m):
            found_abs.add(m.rstrip('.,);"\''))


# high-signal secret patterns (subset of the offensive-osint catalog) for JS-bundle scanning
# Keys drawn from [A-Za-z0-9_-] can hold `_` and end in `-`, where a closing \b does
# not match; such patterns end on the character class instead.
SECRET_PATTERNS = [
    ("AWS access key", re.compile(r'\bAKIA[0-9A-Z]{16}\b')),
    ("Google/Firebase API key", re.compile(r'\bAIza[0-9A-Za-z_\-]{35}(?![0-9A-Za-z_\-])')),
    ("Anthropic key", re.compile(r'\bsk-ant-[0-9A-Za-z_\-]{20,}')),
    ("OpenAI key", re.compile(r'\bsk-(?:proj-)?[A-Za-z0-9_\-]{20,}T3BlbkFJ[A-Za-z0-9_\-]{20,}\b')),
    ("Slack token", re.compile(r'\bxox[baprs]-[0-9A-Za-z\-]{10,}\b')),
    ("GitHub token", re.compile(r'\bgh[pousr]_[0-9A-Za-z]{36,}\b')),
    ("Stripe live key", re.compile(r'\bsk_live_[0-9A-Za-z]{24,}\b')),
    ("Twilio account SID", re.compile(r'\bAC[0-9a-f]{32}\b')),
    ("Private key block", re.compile(r'-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----')),
    ("JWT", re.compile(r'\beyJ[A-Za-z0-9_\-]{10,}\.eyJ[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}')),
    ("EmailJS service/template id", re.compile(r'\b(?:service|template)_(?=[a-z0-9]*[0-9])[a-z0-9]{6,}\b')),
    ("Hardcoded secret assignment", re.compile(
        r'(?:api[_\-]?key|apikey|client[_\-]?secret|access[_\-]?token|auth[_\-]?token|publicKey|user_id)'
        r'["\']?\s*[:=]\s*["\']([A-Za-z0-9_\-]{12,})["\']', re.I)),
]
# documentation/placeholder values to ignore
_SECRET_NOISE = re.compile(r'EXAMPLE|YOUR_|XXXX|\.\.\.|<[^>]+>|process\.env|import\.meta', re.I)


def scan_secrets(text, url):
    """Return [{type, url, redacted}] for secrets exposed in client-side text. Values redacted."""
    out, seen = [], set()
    for label, pat in SECRET_PATTERNS:
        for m in pat.finditer(text or ""):
            tok = m.group(0)
            window = (text[max(0, m.start() - 12):m.end() + 12])
            if _SECRET_NOISE.search(tok) or _SECRET_NOISE.search(window):
                continue
            if tok in seen:
                continue
            seen.add(tok)
            red = tok if len(tok) <= 10 else f"{tok[:6]}…{tok[-4:]}"
            out.append({"type": label, "url": url, "redacted": red})
    return out


def spa_recon(scope, seeds=None, max_js=20, interesting_only=True, log=print):
    """Deterministically map the in-scope surface. Returns (surface_items, oos_hosts).
    seeds: explicit seed URLs (e.g. OSINT-discovered live hosts); defaults to scope.seeds.
    interesting_only filters out marketing/content pages, keeping real attack surface."""
    found_rel, found_abs, forms, js_urls, secrets = set(), set(), [], set(), []
    seed_base = ""
    for seed in (seeds or scope.seeds):
        if not scope.in_scope_host(seed):
            log(f"recon: seed {seed} not in scope — skip"); continue
        html, final, hdrs = _get(seed, allow=scope.in_scope_host)
        if not scope.in_scope_host(final):
            log(f"recon: seed {seed} redirected off-scope to {final} — skip"); continue
        base = f"{urlparse(final).scheme}://{urlparse(final).netloc}"
        if not seed_base:
            seed_base = base
        log(f"recon: fetched {seed} ({len(html)} bytes, server={hdrs.get('server','?')})")
        for p in ("/robots.txt", "/sitemap.xml"):
            t, _, _ = _get(base + p, allow=scope.in_scope_host)
            for a, b in re.findall(r'(?:Allow|Disallow):\s*(\S+)|<loc>([^<]+)</loc>', t):
                pp = a or b
                if pp:
                    found_rel.add((base, pp if pp.startswith('/') else (urlparse(pp).path or '/')))
        _mine(html, found_rel, found_abs, base)
        secrets += scan_secrets(html, final)
        for m in JS_SRC.findall(html):
            ju = urljoin(final, m)          # relative to the page, not the origin
            if scope.in_scope_host(ju):
                js_urls.add(ju)
        for fm in FORM_BLOCK.findall(html):
            # action lives on the opening tag; inputs are what follows it, so the
            # form's own name="..." is not taken as a parameter
            om = FORM_OPEN.match(fm)
            head, body = (om.group(0), fm[om.end():]) if om else (fm, fm)
            act = FORM_ACTION.search(head)
            forms.append({"action": urljoin(final, act.group(1)) if act else final,
                          "params": INPUT_NAME.findall(body)})

    for ju in sorted(js_urls)[:max_js]:
        js, _, _ = _get(ju, allow=scope.in_scope_host)
        if js:
            js_base = f"{urlparse(ju).scheme}://{urlparse(ju).netloc}"
            _mine(js, found_rel, found_abs, js_base)
            secrets += scan_secrets(js, ju)
    # dedup secrets by (type, redacted)
    _seen = set()
    secrets = [s for s in secrets if not (s["type"], s["redacted"]) in _seen
               and not _seen.add((s["type"], s["redacted"]))]
    log(f"recon: mined {len(found_rel)} route(s), {len(found_abs)} absolute url(s), "
        f"{len(forms)} form(s), {len(secrets)} secret(s) from {len(js_urls)} JS bundle(s)")
    for s in secrets:
        log(f"recon:   🔑 SECRET {s['type']} = {s['redacted']} in {s['url']}")

    items, oos = [], set()
    for base_i, rel in sorted(found_rel):
        b = base_i or seed_base                        # resolve against the route's own source doc
        url = rel if rel.startswith('http') else urljoin((b or "") + '/', rel.lstrip('/'))
        if scope.in_scope_host(url):
            items.append({"url": url, "param": "", "source": "js/html"})
    for au in sorted(found_abs):
        if scope.in_scope_host(au):
            items.append({"url": au, "param": "", "source": "absolute"})
        else:
            oos.add(urlparse(au).netloc)
    for f in forms:
        if scope.in_scope_host(f["action"]):
            for p in (f["params"] or [""]):
                items.append({"url": f["action"], "param": p, "source": "form", "method": "POST"})

    seen, uniq = set(), []
    for it in items:
        k = (it["url"], it.get("param", ""))
        if k not in seen:
            seen.add(k); uniq.append(it)
    if interesting_only:
        testable = [it for it in uniq if _testable(it)]
        log(f"recon: {len(uniq)} route(s) total -> {len(testable)} testable endpoint(s) "
            f"({len(uniq) - len(testable)} marketing/content pages filtered out)")
        uniq = testable
    # secrets are findings in themselves — always kept as info-leak items
    for s in secrets:
        uniq.append({"url": s["url"], "param": "", "vuln_class": "info-leak", "source": "secret",
                     "note": f"{s['type']} exposed in client-side JS",
                     "evidence": f"{s['type']} = {s['redacted']} (in {s['url']})"})
    return uniq, sorted(oos)


# "/ai", "/go" and "/auth" are also the first letters of /airlines, /goods and
# /authors. They count only where the path word ends ("/ai", "/ai-chat", "/go?x=1");
# /authorize and /authentication still match "/auth".
_KEYWORD_END = {"/ai": r"/ai(?![a-z])", "/go": r"/go(?![a-z])", "/auth": r"/auth(?!or(?!iz))"}


def _has(url, keys):
    return any(re.search(_KEYWORD_END[k], url) if k in _KEYWORD_END else k in url for k in keys)


def classify(item):
    """Cheap heuristic -> likely vuln class (no LLM). Param-name signals win first."""
    url = item.get("url", "").lower()
    p = (item.get("param", "") or "").lower()
    PARAM = {
        "open-redirect": {"url", "uri", "next", "redirect", "return", "returnurl", "return_url",
                          "callback", "goto", "dest", "destination", "continue", "u", "link", "target"},
        "lfi": {"file", "path", "page", "template", "include", "doc", "document", "filename", "filepath", "load"},
        "ssrf": {"image", "imageurl", "image_url", "fetch", "webhook", "proxy", "feed", "host", "port", "ip", "endpoint"},
        "idor": {"id", "uid", "user", "userid", "user_id", "account", "accountid", "order",
                 "orderid", "invoice", "docid", "pid", "oid", "ref"},
        "sqli": {"q", "query", "search", "keyword", "s", "term", "filter", "sort"},
    }
    for cls, names in PARAM.items():
        if p in names:
            return cls
    rules = [
        (("ws://", "wss://", "/socket.io", "websocket"), "websocket"),
        (("/graphql",), "graphql"),
        (("/chat", "/ai", "/llm", "completion", "/assistant", "/agent", "prompt", "/copilot"), "llm-ai"),
        (("redirect", "returnurl", "callback", "goto", "/go"), "open-redirect"),
        (("/upload", "filename", "filepath", "/download", "/file"), "lfi"),
        (("/account", "/users", "/user/", "userid", "/profile", "/order", "/invoice", "/report", "/export"), "idor"),
        (("/search", "/query", "keyword"), "sqli"),
        (("/login", "/signin", "/register", "/auth", "/oauth", "/token", "/session"), "auth-bypass"),
        (("/proxy", "/fetch", "webhook"), "ssrf"),
        (("/jenkins", "/teamcity", "/drone", "/argo", "/.gitlab-ci", "/.github/workflows"), "cicd"),
        (("kubernetes", "/apis/", "/api/v1/namespaces", "kubelet"), "k8s"),
        (("s3.amazonaws", "storage.googleapis", "blob.core.windows", "cloudfront.net"), "cloud-misconfig"),
        (("/forgot-password", "/forgot", "/reset-password", "/password-reset", "/recover"), "forgot-password"),
        (("captcha", "recaptcha"), "captcha-bypass"),
        (("jwt",), "jwt-crypto"),
    ]
    for keys, cls in rules:
        if _has(url, keys):
            return cls
    return "idor" if p else "info-leak"


def classify_all(item, max_classes=3):
    """Ranked list of plausible vuln classes for an endpoint (multi-class hunting). A preset
    class (e.g. a secret finding) stays single-class — don't multi-test a confirmed info-leak."""
    if item.get("source") == "secret" and item.get("vuln_class"):
        return [item["vuln_class"]]
    classes = [classify(item)]
    url = item.get("url", "").lower()
    p = (item.get("param", "") or "").lower()
    extras = []
    if _has(url, ("/chat", "/ai", "/llm", "/assistant", "/agent", "/copilot")):
        extras += ["llm-ai", "ssrf", "info-leak"]
    if any(k in url for k in ("/search", "/query")) or p in ("q", "query", "search", "s", "keyword", "filter"):
        extras += ["xss", "sqli", "ssti"]
    if "redirect" in url or p in ("url", "uri", "next", "redirect", "return", "callback", "dest", "u"):
        extras += ["open-redirect", "ssrf"]
    if "/graphql" in url:
        extras += ["graphql", "info-leak"]
    if any(k in url for k in ("/api", "/rest", "/v1", "/v2")):
        extras += ["info-leak", "idor", "auth-bypass"]
    if any(k in url for k in ("ws://", "wss://", "/socket.io", "websocket")):
        extras += ["websocket"]
    if re.search(r"/v\d+/", url):
        extras += ["shadow-api"]
    if p:  # any parameter is a generic injection / IDOR surface
        extras += ["idor", "sqli", "xss"]
    for e in extras:
        if e not in classes:
            classes.append(e)
    return classes[:max_classes]


# tracking / cache params with no attack value — dropped from the surface
PARAM_NOISE = {"utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "gclid",
               "fbclid", "msclkid", "mc_cid", "mc_eid", "ref", "trk", "v", "ver", "_", "ts",
               "cache", "cb", "rnd", "version"}


# Keywords this short are also ordinary fragments of unrelated parameter names:
# "dir" in redirect, "file" in profile, "cat" in location/notification,
# "tag" in stage, "sso" in processor, "otp" in footprint. They count only at the
# start of a word of the name ("filename", "user_id", "categoryId", "dirPath");
# longer keywords keep matching anywhere ("accesstoken", "imageurl").
_SHORT_PARAM_KEYWORD = 4


def _param_words(name):
    """'categoryId' -> ['category', 'id'], 'SAMLResponse' -> ['saml', 'response']."""
    s = re.sub(r"([a-z0-9])([A-Z])", r"\1 \2", name or "")
    s = re.sub(r"([A-Z]+)([A-Z][a-z])", r"\1 \2", s)
    return [w for w in re.split(r"[^a-z0-9]+", s.lower()) if w]


def classes_for_param(name, url=""):
    """Deterministic per-parameter attack categorization (name-driven). Returns ranked classes."""
    n = (name or "").lower()
    words = _param_words(name)
    cls = []
    def add(*cs):
        for c in cs:
            if c not in cls:
                cls.append(c)
    def has(*keys):
        return any(k in n if len(k) > _SHORT_PARAM_KEYWORD else any(w.startswith(k) for w in words)
                   for k in keys)
    if n in ("url", "uri", "next", "dest", "destination", "u", "link", "target", "return", "continue") \
            or has("redirect", "returnurl", "return_to", "callback", "goto", "forward"):
        add("open-redirect", "ssrf")
    if has("image", "fetch", "webhook", "proxy", "feed", "remote", "load_url"):
        add("ssrf")
    if (has("file", "path", "template", "include", "document", "folder", "dir")
            and not n.endswith("id")):
        add("lfi")
    if n in ("id", "uid", "pid", "oid", "gid") or n.endswith("_id") or n.endswith("id") \
            or has("user", "account", "order", "invoice", "node", "post", "item", "doc", "page", "cat", "tag", "profile"):
        add("idor", "sqli")
    if n in ("q", "s", "query", "search", "keyword", "filter", "term", "sort", "name", "email", "cat", "tag", "lang"):
        add("sqli", "xss")
    if has("auth", "token", "session", "login", "sso", "saml", "oauth"):
        add("auth-bypass")
    if has("otp", "mfa", "2fa", "totp", "captcha", "recaptcha"):
        add("mfa", "brute-force", "captcha-bypass")
    if has("reset", "recover", "forgot"):
        add("forgot-password", "ato")
    if has("jwt"):
        add("jwt-crypto", "auth-bypass")
    if has("websocket", "socket"):
        add("websocket")
    if not cls:
        add("sqli", "xss", "idor")     # any reflected/used param is a generic injection/IDOR surface
    return cls[:3]


def _gau_urls(scope, log):
    """Passive: gau historical parameterized URLs (in-scope). url -> source."""
    import subprocess
    from urllib.parse import urlparse
    if not which("gau"):
        log("params: gau not installed — skipping historical param discovery")
        return {}
    try:
        from osint import enumeration_roots
    except ImportError:
        from .osint import enumeration_roots       # engine imported as a package
    # enumeration_roots keeps multi-label TLDs intact (app.example.co.uk stays,
    # not co.uk) and doesn't truncate IP seeds (#276); it replaces the old
    # last-two-labels guess that queried whole public suffixes.
    apexes = set(enumeration_roots(scope))
    urls = {}
    for apex in sorted(apexes):
        try:
            out = subprocess.run(["gau", apex], capture_output=True, text=True,
                                 encoding="utf-8", errors="replace", timeout=120).stdout
        except Exception:
            out = ""
        for u in out.splitlines():
            u = u.strip()
            if u and "?" in u and scope.in_scope_host(u):
                urls.setdefault(u, "gau-historical")
    log(f"params: gau -> {len(urls)} in-scope parameterized historical URL(s)"
        + ("" if urls else " (0 — gau likely rate-limited/transient this run; katana below is independent)"))
    return urls


def _katana_host_rule(rule):
    """(wildcard, body) for a plain host rule, or None if it isn't one.

    Scope has already normalized these values: `re:` and CIDR rules are kept
    verbatim, in-scope mid-label wildcards stay as-written (and match nothing),
    and every other rule is a lowercase host. Only a plain host / leading `*.`
    wildcard can be reproduced faithfully as one RE2 hostname pattern; anything
    else makes the caller fall back to katana's exact-host field scope.
    """
    if rule[:3].lower() == "re:" or "/" in rule:
        return None
    wild = rule.startswith("*.")
    body = rule[2:] if wild else rule
    if not body or "*" in body:
        return None
    # re.escape() neutralizes regex syntax, but a rule carrying `(`, `|`, etc. is
    # not a hostname we can reproduce — fall back instead of silently widening it.
    if any(c not in "abcdefghijklmnopqrstuvwxyz0123456789.-_" for c in body.lower()):
        return None
    return wild, body


def _katana_scope(scope):
    """Return (field_scope, out_of_scope_url_regex) that enforce `scope` in katana.

    katana defaults to `-fs rdn`: from `https://app.example.com` it follows links
    to every host under the same registered domain — including an explicitly
    excluded `https://internal.example.com` — and only afterwards does
    _katana_urls filter the output. That is an active request to an out-of-scope
    host before any check runs.

    Prefer a hostname regex for `-fs` built from the in-scope rules, so in-scope
    subdomains stay crawlable and out-of-scope hosts are never requested. Deny
    rules become a `-cos` URL regex; a literal host substring over-excludes
    rather than under-excludes (deny wins). If any rule can't be expressed
    faithfully (a `re:`, a CIDR, an odd wildcard), return "fqdn" — katana then
    follows only the exact (already scope-checked) seed host, which can never be
    wider than the engagement scope.
    """
    allow = [_katana_host_rule(r) for r in scope.in_scope]
    if not allow or any(r is None for r in allow):
        return "fqdn", None
    allow_pat = "(?i)(?:" + "|".join(
        (r".+\." if wild else r"(?:^|\.)") + re.escape(body) + r"\.?$"
        for wild, body in allow) + ")"
    if len(allow_pat) > 8000:            # stay under the OS command-line limit
        return "fqdn", None
    deny = []
    for rule in scope.out_of_scope:
        got = _katana_host_rule(rule)
        if got is None:
            return "fqdn", None          # can't prove deny wins -> exact host only
        _, body = got
        deny.append(re.escape(body))
    deny_pat = "(?i)(?:" + "|".join(deny) + ")" if deny else None
    return allow_pat, deny_pat


def _katana_urls(scope, log, depth=2, timeout=150):
    """Active live crawl (katana, GET-only) -> in-scope URLs. Independent of gau's flakiness."""
    import subprocess
    if not which("katana"):
        log("params: katana not installed — skipping live crawl")
        return {}
    field_scope, out_scope = _katana_scope(scope)
    if field_scope == "fqdn":
        log("params: katana crawl limited to each exact seed host "
            "(scope rules can't be expressed as one crawl regex)")
    urls, crawled = {}, 0
    for seed in scope.seeds:
        if not scope.in_scope_host(seed):           # never crawl an out-of-scope seed (#274)
            continue
        cmd = ["katana", "-u", seed, "-silent", "-jc", "-d", str(depth),
               "-kf", "all", "-c", "10", "-timeout", "10", "-rl", "100",
               "-fs", field_scope]
        if out_scope:
            cmd += ["-cos", out_scope]
        try:
            out = subprocess.run(cmd, capture_output=True, text=True,
                                 encoding="utf-8", errors="replace", timeout=timeout).stdout
        except Exception:
            out = ""
        for u in out.splitlines():
            u = u.strip()
            if u and scope.in_scope_host(u):
                crawled += 1
                if "?" in u:
                    urls.setdefault(u, "katana-crawl")
    log(f"params: katana live-crawl -> {crawled} in-scope URL(s), {len(urls)} parameterized")
    return urls


def _probe(url, timeout=12, allow=None):
    """GET url, return (status_code, body). Status-aware (unlike _get). Redirects are
    followed one hop at a time only while allow(next) holds; allow=None follows none."""
    import subprocess

    def one(u):
        try:
            out = subprocess.run(
                ["curl", "-s", "-g", "-m", str(timeout), "-w", "\\n__ST__%{http_code}__LOC__%{redirect_url}", "--", u],
                capture_output=True, text=True, encoding="utf-8", errors="replace",
                timeout=timeout + 5).stdout
            if "__ST__" in out:
                body, meta = out.rsplit("__ST__", 1)
                st, _, loc = meta.partition("__LOC__")
                code = int(st.strip()) if st.strip().isdigit() else 0
                return code, (loc.strip() or None), (code, body)
            return 0, None, (0, out)
        except Exception:
            return 0, None, (0, "")
    return _walk(one, url, allow)


# Only these say the endpoint is not there. Any other 4xx/5xx is a live endpoint
# answering: 400/422 when a required parameter is missing, 401/403 behind auth.
_DEAD_STATUSES = {404, 410}
# A response that says nothing about the parameter from an unauthenticated probe:
# auth gates, a method the endpoint does not take on GET, rate limits and an
# unavailable upstream. Such an item cannot be judged, so it is kept, not pruned.
_UNJUDGEABLE_STATUSES = {401, 403, 405, 407, 429, 502, 503, 504}


def _probe_verdict(code):
    if code == 0 or code in _UNJUDGEABLE_STATUSES:
        return "unjudged"
    if code in _DEAD_STATUSES:
        return "dead"
    return "compare"


def prune_inert_params(items, log=print, scope=None):
    """Drop param items whose ENDPOINT is dead (404/410) or whose PARAM is inert (no effect on the
    response beyond echoing itself). Deterministic: marker-normalized body-diff vs the no-param
    baseline — removing the marker first neutralizes the canonical/og:url reflection trap. Keeps
    only live, processable params. (Active: ~1 request per unique endpoint + 1 per param.)

    Any other error status is a live endpoint, not a dead one: a 400/422 for a missing required
    parameter is compared like a 200, and an auth-gated (401/403), rate-limited or unavailable
    response cannot be judged unauthenticated, so the item is kept.

    With a scope, in-scope redirects (http->https, trailing-slash/canonical) are followed so a live
    parameterized endpoint behind a redirect is not mis-judged inert and silently dropped."""
    allow = scope.in_scope_host if scope is not None else None
    kept, dead, inert, unjudged, base_cache = [], 0, 0, 0, {}
    marker = "zq9k7xp"
    for it in items:
        base_path = it.get("url", "").split("?", 1)[0]
        param = it.get("param", "")
        if base_path not in base_cache:
            base_cache[base_path] = _probe(base_path, allow=allow)
        bcode, bbody = base_cache[base_path]
        verdict = _probe_verdict(bcode)
        if verdict == "compare":
            tcode, tbody = _probe(f"{base_path}?{param}={marker}", allow=allow)
            verdict = _probe_verdict(tcode)
        if verdict == "unjudged":
            kept.append(it)                            # probe failed or gated — can't judge; keep, don't prune
            unjudged += 1
            continue
        if verdict == "dead":
            dead += 1
            continue                                   # endpoint not there (404/410)
        norm = tbody.replace(marker, "")               # strip the param's own echo (canonical/og:url)
        if tcode == bcode and abs(len(norm) - len(bbody)) <= 8 and norm[:6000] == bbody[:6000]:
            inert += 1
            continue                                   # param ignored — no effect on response
        kept.append(it)
    if dead or inert or unjudged:
        log(f"params: inertness-prune dropped {dead} dead-endpoint + {inert} inert param(s); "
            f"kept {unjudged} unjudged (probe failed, or auth/rate-limit gated) -> {len(kept)} remain")
    return kept


OPENAPI_PATHS = ["/openapi.json", "/swagger.json", "/api/openapi.json", "/v1/openapi.json",
                 "/api-docs", "/swagger/v1/swagger.json", "/api/v1/openapi.json"]


def classes_for_openapi(path, method, op, secured):
    """Categorize an OpenAPI operation into attack classes (name + shape driven)."""
    pl = path.lower()
    cls = []
    def add(*cs):
        for c in cs:
            if c not in cls:
                cls.append(c)
    if "{" in path:                       # path parameter -> object reference (IDOR/BOLA)
        add("idor")
    if any(k in pl for k in ("/admin", "permission", "role", "/users", "/orgs", "deactivate",
                             "reactivate", "/members")):
        add("auth-bypass")                # broken access control / privilege escalation
    # "sso" is also inside /lessons, /accessories and /processors, and "/auth"
    # starts /authors. Match them as path words, the way classify() and
    # classes_for_param() already do, so a false saml/auth-bypass cannot push a
    # real class out of the three kept below.
    if any(w.startswith(k) for w in _param_words(path) for k in ("sso", "saml")):
        add("saml")
    if any(k in pl for k in ("oauth", "keycloak", "/login", "token")) or _has(pl, ("/auth",)):
        add("auth-bypass")
    has_param = any(isinstance(pr, dict) and pr.get("in") in ("query", "path")
                    for pr in (op.get("parameters") or []))   # parameters may be null or hold $ref entries (#278)
    if has_param or method in ("post", "put", "patch"):
        add("sqli")
    if not cls:
        add("info-leak")
    return cls[:3]


def _on_base_authority(base, url):
    """True only if `url` has the same host:port as `base`. A path key from a
    target-served spec is untrusted: without a leading `/` (`users/{id}`) or
    starting `.`/`@` it rewrites the URL's authority, so `base + path` can send a
    request to a host that was never scope-checked (#263). The scope gate alone
    can't catch this — it checks `base`, not the escaped join — so every producer
    that concatenates base+path verifies the authority didn't move."""
    try:
        return urlparse(url).netloc == urlparse(base).netloc and bool(urlparse(base).netloc)
    except ValueError:
        return False


def _spec_base_path(spec, origin):
    """The path prefix a spec's operation paths hang off, or '' for the root.

    Operation keys are relative: Swagger 2.0 puts them under `basePath`
    ("/api/v1"), OpenAPI 3 under `servers[0].url` ("/api/v3" or an absolute URL).
    Joining them straight onto the origin sent every probe and every surface
    item to a path the API does not serve. Only a prefix on the spec's own
    origin is taken: an absolute server URL on another host, a templated one
    ("{basePath}"), or anything that is not a plain absolute path is ignored,
    leaving the old origin-root behaviour."""
    prefix = spec.get("basePath")
    if not (isinstance(prefix, str) and prefix.strip()):
        prefix = ""
        servers = spec.get("servers")
        first = servers[0] if isinstance(servers, list) and servers else None
        url = first.get("url") if isinstance(first, dict) else None
        if isinstance(url, str) and url.strip():
            url = url.strip()
            if url.startswith("/") and not url.startswith("//"):
                prefix = url
            elif "://" in url and _on_base_authority(origin, url):
                prefix = urlparse(url).path
    prefix = prefix.strip().split("?", 1)[0].split("#", 1)[0].rstrip("/")
    if not prefix.startswith("/") or prefix.startswith("//") or "{" in prefix             or not _on_base_authority(origin, origin + prefix):
        return ""
    return prefix


def _seed_origin(seed):
    """`https://user@host:8443/v1?x=1` -> `https://host:8443`. Keeps a non-default
    port (probing 80/443 instead silently returned nothing — #293/#278) and strips
    userinfo, path, query and fragment. Returns '' if the host can't be parsed."""
    u = urlparse(seed if "://" in seed else "https://" + seed)
    host = u.hostname or ""
    if not host:
        return ""
    try:
        port = u.port
    except ValueError:
        port = None
    netloc = host + (f":{port}" if port else "")
    return f"{u.scheme or 'https'}://{netloc}"


def auth_enforcement_sweep(spec, base, log=print, junk="zzz-pentest-nonexistent-00000",
                           *, allow_intrusive=False):
    """Probe declared-secured operations unauthenticated. By default, probe only GET.
    Report responses that reach the handler or request validation without authentication.
    """
    import urllib.request
    import urllib.error
    import time
    # A global `security: []` means "no auth for the whole API" — treat as NOT secured
    # (mirror the op-level `!= []` check below), else public ops are wrongly swept as broken-auth.
    glob = spec.get("security") not in (None, [])
    broken, n, skipped_writes = [], 0, 0
    unverified = Counter()      # status -> count, for probes that neither reached the handler nor got 401/403
    for path, methods in (spec.get("paths") or {}).items():
        if not isinstance(methods, dict):           # x-* vendor ext / $ref Path Item (#278)
            continue
        for m, op in methods.items():
            if m not in ("get", "post", "put", "patch", "delete"):
                continue
            if not isinstance(op, dict):             # null / non-object operation (#278)
                continue
            if not (("security" in op and op["security"] != []) or ("security" not in op and glob)):
                continue
            if m != "get" and not allow_intrusive:
                skipped_writes += 1
                continue
            url = base + path
            if not _on_base_authority(base, url):   # path key rewrote the authority (#263) — never send
                continue
            params = [pp for pp in (op.get("parameters") or []) if isinstance(pp, dict) and pp.get("name")]
            for pp in params:
                if pp.get("in") == "path":
                    url = url.replace("{%s}" % pp["name"], junk)
            url = url.replace("{", "").replace("}", "")
            q = [f"{pp['name']}={junk}" for pp in params
                 if pp.get("in") == "query" and pp.get("required")]
            if q:
                url += ("&" if "?" in url else "?") + "&".join(q)
            data = b"{}" if m in ("post", "put", "patch") else None
            req = urllib.request.Request(url, data=data, method=m.upper(),
                                         headers={"Accept": "application/json", "Content-Type": "application/json"})
            try:
                code = _OPENER.open(req, timeout=10).status   # no-redirect: a 302 to /login grades as itself
            except urllib.error.HTTPError as e:
                code = e.code
            except Exception:
                code = 0
            n += 1
            if code in (200, 201, 202, 204, 422):     # reached the handler/validation unauth = NOT enforced
                broken.append({"url": url, "param": "", "vuln_class": "auth-bypass", "source": "auth-sweep",
                               "note": f"{m.upper()} {path} -> {code} UNAUTH (declared-secured, NOT enforced)"})
            elif code not in (401, 403):
                unverified[code] += 1
            time.sleep(0.03)
    if skipped_writes:
        log(f"auth-sweep: skipped {skipped_writes} declared-secured write operation(s) in read-only mode")
    enforced = n - len(broken) - sum(unverified.values())
    if broken:
        log(f"auth-sweep: ⚠ {len(broken)}/{n} declared-secured op(s) NOT auth-enforced (BROKEN function-level auth)")
    elif n and not unverified:
        log(f"auth-sweep: {n}/{n} declared-secured op(s) correctly enforce auth (401/403) — verified")
    if unverified:
        # A 404, a redirect, a 5xx or no answer at all says nothing about auth:
        # the probe never reached a handler that could enforce it. Counting these
        # as "verified" hid sweeps that tested nothing (wrong path, host down).
        codes = ", ".join(f"{'no response' if c == 0 else c} x{k}" for c, k in sorted(unverified.items()))
        log(f"auth-sweep: {enforced}/{n} declared-secured op(s) answered 401/403; "
            f"{sum(unverified.values())} NOT verified ({codes})")
    elif not n:
        log("auth-sweep: no declared-secured op(s) probed — auth enforcement NOT verified")
    return broken


WELLKNOWN = ["/__/firebase/init.json", "/.well-known/oauth-authorization-server",
             "/.well-known/oauth-protected-resource", "/.well-known/openid-configuration",
             "/.well-known/security.txt", "/security.txt", "/robots.txt"]


def platform_recon(scope, log=print):
    """Probe platform/.well-known config endpoints — cheap, high-signal: Firebase config disclosure,
    OAuth/OIDC discovery (reveals authorize/token/register), robots disallows. Returns surface items."""
    import json as _json
    from urllib.parse import urlparse
    items, seen = [], set()
    for seed in scope.seeds:
        base = _seed_origin(seed)                   # keeps the port (#293); '' if unparseable
        if not base or base in seen:
            continue
        seen.add(base)
        if not scope.in_scope_host(base):
            continue
        for wk in WELLKNOWN:
            code, body = _probe(base + wk, allow=scope.in_scope_host)
            if code != 200:
                continue
            b = body.lstrip()
            if "firebase/init" in wk and b.startswith("{"):
                try:
                    cfg = _json.loads(body)
                    log(f"platform: {base}{wk} -> Firebase config (projectId={cfg.get('projectId','')}, "
                        f"bucket={cfg.get('storageBucket','')})")
                    items.append({"url": base + wk, "param": "", "vuln_class": "info-leak", "source": "platform",
                                  "note": f"Firebase config disclosed (projectId={cfg.get('projectId','')})"})
                except Exception:
                    pass
            elif ("oauth" in wk or "openid" in wk) and b.startswith("{"):
                try:
                    meta = _json.loads(body)
                    log(f"platform: {base}{wk} -> OAuth/OIDC discovery (issuer={meta.get('issuer','')})")
                    items.append({"url": base + wk, "param": "", "vuln_class": "info-leak", "source": "platform",
                                  "note": "OAuth/OIDC discovery exposed"})
                    for k in ("authorization_endpoint", "token_endpoint", "registration_endpoint"):
                        # A discovery doc usually points at an external IdP; only add an
                        # endpoint whose host is in scope, else a third-party host lands in
                        # the surface/arsenal as a ready-to-run oauth target (#261).
                        if meta.get(k) and scope.in_scope_host(meta[k]):
                            items.append({"url": meta[k], "param": "", "vuln_class": "oauth",
                                          "source": "platform", "note": f"OAuth {k}"})
                except Exception:
                    pass
            elif "robots" in wk:
                dis = [ln.split(":", 1)[1].strip() for ln in body.splitlines()
                       if ln.lower().startswith("disallow:") and ln.split(":", 1)[1].strip() not in ("", "/")]
                if dis:
                    log(f"platform: {base}/robots.txt disallows {len(dis)} path(s): {', '.join(sorted(set(dis))[:6])}")
                    for d in sorted(set(dis))[:10]:
                        # a Disallow value is attacker-influenceable (it comes from the
                        # target's robots.txt); one starting `@`/`.` or without a leading
                        # `/` rewrites base+d's authority onto another host (#263 class).
                        if not _on_base_authority(base, base + d):
                            continue
                        items.append({"url": base + d, "param": "", "vuln_class": "info-leak",
                                      "source": "robots-disallow", "note": "robots-disallowed path"})
            elif "security.txt" in wk:
                log(f"platform: {base}{wk} -> security.txt present")
    return items


def openapi_recon(scope, log=print, *, allow_intrusive=False):
    """If the target exposes an OpenAPI schema, parse it into categorized (path,method,class) work
    units — the ideal deterministic recon for an API host. Returns already-expanded surface items."""
    import json as _json
    items, seen = [], set()
    for seed in scope.seeds:
        host = _seed_origin(seed)                   # origin only — never append onto a seed path/query (#278)
        if not host or host in seen or not scope.in_scope_host(host):
            continue
        seen.add(host)
        for op_path in OPENAPI_PATHS:
            code, body = _probe(host + op_path, allow=scope.in_scope_host)
            if code != 200 or not body.lstrip().startswith("{"):
                continue
            try:
                spec = _json.loads(body)
            except Exception:
                continue
            paths = spec.get("paths")
            if not paths:
                continue
            glob_sec = spec.get("security") not in (None, [])   # `security: []` == public, not secured
            title = (spec.get("info") or {}).get("title", "API")   # `info: null` is valid OpenAPI
            base = host + _spec_base_path(spec, host)   # basePath / servers[0].url prefix, same origin only
            noauth = 0
            for p, methods in paths.items():
                if not isinstance(methods, dict):   # x-* vendor ext or a $ref Path Item, not operations (#278)
                    continue
                for m, opn in methods.items():
                    if m not in ("get", "post", "put", "patch", "delete"):
                        continue
                    if not isinstance(opn, dict):   # `"post": null` or a non-object operation (#278)
                        continue
                    secured = ("security" in opn and opn["security"] != []) or \
                              ("security" not in opn and glob_sec)
                    if not secured:
                        noauth += 1
                    if not _on_base_authority(host, f"{base}{p}"):   # spec path rewrote authority (#263)
                        continue
                    for cls in classes_for_openapi(p, m, opn, secured):
                        items.append({"url": f"{base}{p}", "param": "", "method": m.upper(),
                                      "vuln_class": cls, "source": "openapi",
                                      "note": f"{m.upper()} {p} [{'AUTH' if secured else 'NO-AUTH'}]"})
            log(f"openapi: {host}{op_path} -> '{title}', {len(paths)} path(s) "
                f"({noauth} no-auth op(s)) -> {len(items)} categorized unit(s)")
            items += auth_enforcement_sweep(spec, base, log, allow_intrusive=allow_intrusive)
            break
    return items


def gather_params(scope, log=print, max_items=80):
    """Deterministic parameter discovery from TWO independent sources — gau (passive historical)
    and katana (active live crawl) — merged, scope/noise-filtered into (endpoint,param) pairs,
    then inertness-pruned so only live/processable params reach the map."""
    from urllib.parse import urlparse, parse_qs
    src = {}
    for u, s in _gau_urls(scope, log).items():
        src.setdefault(u, s)
    for u, s in _katana_urls(scope, log).items():
        src.setdefault(u, s)
    items, seen = [], set()
    for u in sorted(src):
        base = u.split("?", 1)[0]
        if base.count("://") != 1 or re.search(r'https?:/', urlparse(u).path or ""):
            continue  # skip malformed entries (double-scheme, etc.)
        for p in parse_qs(urlparse(u).query, keep_blank_values=True):   # "?q=" still names q
            pl = p.lower()
            if pl in PARAM_NOISE or pl.startswith("utm_"):
                continue
            key = (base, pl)
            if key in seen:
                continue
            seen.add(key)
            items.append({"url": f"{base}?{p}=FUZZ", "param": p, "method": "GET", "source": src[u]})
    log(f"params: {len(items)} unique (endpoint,param) pair(s) from gau+katana after noise filter")
    return prune_inert_params(items[:max_items], log, scope=scope)


if __name__ == "__main__":
    import sys
    sys.path.insert(0, __file__.rsplit("/", 1)[0])
    from scope import Scope
    if len(sys.argv) > 1:                      # live test: python3 recon.py https://target/  host
        seeds = [sys.argv[1]]
        host = sys.argv[2] if len(sys.argv) > 2 else urlparse(sys.argv[1]).hostname
        sc = Scope(in_scope=[host, "*." + host], seeds=seeds, name="adhoc")
        items, oos = spa_recon(sc)
        print(f"\n{len(items)} in-scope surface item(s):")
        for it in items:
            print(f"  [{classify(it):13s}] {it['url']}  {('· ' + it['param']) if it.get('param') else ''}")
        print(f"\nout-of-scope hosts seen (NOT tested): {', '.join(oos[:15])}")
    else:                                      # offline regex self-test
        rel, ab = set(), set()
        _mine('a "/api/completion" b fetch("/api/v1/users") <a href="https://api.acme.com/x">'
              ' "/graphql" "https://www.googleapis.com/y"', rel, ab)
        rels = {r for _, r in rel}
        assert "/api/completion" in rels and "/api/v1/users" in rels and "/graphql" in rels, rel
        assert "https://api.acme.com/x" in ab, ab
        assert not any("googleapis" in a for a in ab), "noise not filtered"
        assert classify({"url": "/api/completion"}) == "llm-ai"
        assert classify({"url": "/api/account", "param": "id"}) == "idor"
        assert classify({"url": "/go", "param": "url"}) == "open-redirect"
        assert classify({"url": "/x", "param": "file"}) == "lfi"
        print("recon.py self-test: PASS")
