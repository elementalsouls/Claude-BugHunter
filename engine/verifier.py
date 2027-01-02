#!/usr/bin/env python3
"""Deterministic, LLM-free evidence capture + corroboration for engine findings.

Two helpers, both **behaviour-neutral to promotion**:

  capture_exchange(finding, fetch_once, scope)
      Replays the finding's own request ONCE as a scope-checked, read-only GET
      and stores the real exchange (status, redacted headers, redacted+truncated
      body excerpt) in finding["exchange"]. No verdict, no severity, no confirm.

      The oracle facts corroborate() needs are read off the FULL response here,
      before redaction and truncation, and stored as exchange["oracle"]: booleans,
      a fixed-vocabulary DB error signature and the Location host. Never body text.

  corroborate(finding)
      Pure function over the already-captured exchange. Sets
      finding["corroboration"] ∈ {confirmed, failed, n/a} and a short
      corroboration_signal. It NEVER calls confirm(), sets severity, or changes
      the `confirmed` set. The tag is EVIDENCE, not a promotion gate.

Hard rules:
  - Only a clean idempotent GET is ever replayed. A non-GET winning request is
    never re-issued; it tags n/a.
  - XSS is reported as `reflected-unencoded`, never "xss confirmed":
    reflection ≠ execution.
  - Covered (fact-is-proof) classes only: lfi, sqli, open-redirect, xss.
    Everything else passes through as n/a with no demotion.
"""
import re
from urllib.parse import urljoin, urlparse, urlsplit, urlunsplit, parse_qs

MAX_BODY = 1024
COVERED = {"lfi", "sqli", "open-redirect", "xss"}

# --- oracle signatures (facts, not judgments) ---
_LFI_RE = re.compile(r"\broot:[^:]*:0:0:")
_SQL_ERR_RE = re.compile(
    r"SQL syntax|ORA-\d{4,}|SQLSTATE\[|mysql_fetch|unclosed quotation|"
    r"syntax error at or near|SQLite3::|PG::SyntaxError",
    re.I,
)

# --- redaction (reuse the spirit of the 48-pattern secret catalog, stdlib-only) ---
_SECRET_RES = [re.compile(p) for p in (
    r"(?:AKIA|ASIA)[0-9A-Z]{16}",
    r"AIza[0-9A-Za-z_\-]{35}",
    r"gh[pousr]_[A-Za-z0-9]{36,}",
    r"sk-(?:ant-)?[A-Za-z0-9_\-]{20,}",
    r"xox[abpors]-[0-9A-Za-z\-]{10,}",
    r"eyJ[A-Za-z0-9_\-]{10,}\.eyJ[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}",  # JWT
    r"-----BEGIN [A-Z ]*PRIVATE KEY-----",
)]
_EMAIL_RE = re.compile(r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}")
# Redact the VALUE after a known-sensitive key (JSON `"key":"v"` or form `key=v`).
# The AWS pattern catalog above only matched AccessKeyId (AKIA…); a captured body
# could still carry SecretAccessKey / SessionToken / Token in the clear. Key names
# are matched whole (word-bounded), so `user_token_count` is not a false positive.
_SENSITIVE_KEY = (
    r'(?i)("?\b(?:secret[_-]?access[_-]?key|aws[_-]?secret[_-]?access[_-]?key|'
    r'session[_-]?token|access[_-]?token|refresh[_-]?token|id[_-]?token|'
    r'client[_-]?secret|api[_-]?secret|private[_-]?key|x[_-]?csrf[_-]?token|'
    r'csrf[_-]?token|password|passwd|token|secret)\b"?\s*[:=]\s*')
# A quoted value runs to its closing quote: a password may hold spaces, commas,
# "&", brackets or an escaped quote, and all of it is the secret. Anything else
# (form data, or a quote that never closes) ends at the first delimiter.
_SENSITIVE_QUOTED = re.compile(
    _SENSITIVE_KEY + r')(["\'])((?:\\.|(?!\2)[^\\\r\n]){3,})\2')
_SENSITIVE_KV = re.compile(_SENSITIVE_KEY + r'"?)(?!["\']?\[REDACTED)([^"\s,&}\]]{3,})')
# AWS STS session tokens (very long, fixed prefixes) wherever they appear.
_AWS_SESSION_TOKEN = re.compile(r'\b(?:FQoG|IQoJ|AQoD)[A-Za-z0-9/+=_\-]{40,}')
_SENSITIVE_HEADERS = {"set-cookie", "cookie", "authorization",
                      "proxy-authorization", "x-auth-token", "x-api-key"}

_REQ_RE = re.compile(r"^\s*(GET)\s+(\S+)", re.I)
_ABSOLUTE_RE = re.compile(r"[A-Za-z][A-Za-z0-9+.\-]*://")


def _redact(text):
    if not text:
        return text
    for rx in _SECRET_RES:
        text = rx.sub("[REDACTED-SECRET]", text)
    # Key-based first so a `"Token":"FQoG…"` is redacted once (whole value); then
    # the bare-prefix pass catches any session token not behind a sensitive key.
    text = _SENSITIVE_QUOTED.sub(lambda m: f"{m.group(1)}{m.group(2)}[REDACTED-SECRET]{m.group(2)}", text)
    text = _SENSITIVE_KV.sub(lambda m: m.group(1) + "[REDACTED-SECRET]", text)
    text = _AWS_SESSION_TOKEN.sub("[REDACTED-SECRET]", text)
    return _EMAIL_RE.sub("[REDACTED-EMAIL]", text)


def _redact_headers(headers):
    out = {}
    for k, v in (headers or {}).items():
        out[k] = "[REDACTED]" if k.lower() in _SENSITIVE_HEADERS else _redact(str(v))
    return out


# curl options that send a body, upload, or change the method away from GET.
# Any of them makes the request non-idempotent (or not a plain GET): never replay.
_CURL_NON_GET = {"-d", "--data", "--data-ascii", "--data-binary", "--data-raw",
                 "--data-urlencode", "-F", "--form", "--form-string", "--json",
                 "-T", "--upload-file", "-I", "--head", "-G", "--get"}
# curl options that take a value (the next token, or the rest of a short cluster).
_CURL_WITH_VALUE = {"-H", "--header", "-A", "--user-agent", "-b", "--cookie", "-c",
                    "--cookie-jar", "-e", "--referer", "-o", "--output", "-u", "--user",
                    "-x", "--proxy", "-m", "--max-time", "--connect-timeout", "-w",
                    "--write-out", "--resolve", "--connect-to", "--retry", "-r", "--range",
                    "-E", "--cert", "--cacert", "--key", "-U", "--proxy-user", "-K",
                    "--config", "--max-redirs", "--interface", "--limit-rate", "-D",
                    "--dump-header", "-X", "--request", "--url"}
_SHORT_WITH_VALUE = {o[1] for o in _CURL_WITH_VALUE if len(o) == 2}
_SHORT_NON_GET = {o[1] for o in _CURL_NON_GET if len(o) == 2}


def _has_dot_segments(path):
    return any(seg in (".", "..") for seg in path.split("/"))


def _collapse_dots(url):
    """`url` as curl sends it without --path-as-is: `/a/../b` becomes `/b`."""
    u = urlsplit(url)
    if not _has_dot_segments(u.path) or u.path.startswith("//"):
        return url
    return urlunsplit(u._replace(path=urlsplit(urljoin("http://h/", u.path)).path))


def _parse_curl_get(request_str):
    """The URL of a `curl` command that issues one plain GET, else None.

    The hunt agent works curl-first, so its winning request is usually a curl
    command rather than an HTTP request line. Accept it only when it is
    unambiguous: exactly one URL, no body/upload/HEAD flag, and no -X other
    than GET. Headers, cookies and other options are not replayed, exactly as
    for a `GET /path` line. Anything after a shell operator (| ; && > ...) is
    ignored."""
    import shlex
    text = request_str.replace("\\\r\n", " ").replace("\\\n", " ")
    try:
        lex = shlex.shlex(text, posix=True, punctuation_chars=True)
        lex.whitespace_split = True
        tokens = list(lex)
    except ValueError:      # unbalanced quotes
        return None
    if tokens and tokens[0] == "$":
        tokens = tokens[1:]
    if not tokens or re.split(r"[/\\]", tokens[0])[-1].lower() not in ("curl", "curl.exe"):
        return None
    urls = []
    as_is = False
    i = 1
    while i < len(tokens):
        tok = tokens[i]
        if tok and all(c in "();<>|&" for c in tok):
            break                                   # end of the curl command
        if tok == "--":
            urls += tokens[i + 1:]
            break
        if tok.startswith("--"):
            name, eq, val = tok.partition("=")
            if name in _CURL_NON_GET:
                return None
            if name == "--path-as-is":
                as_is = True
            if name in _CURL_WITH_VALUE:
                if not eq:
                    i += 1
                    val = tokens[i] if i < len(tokens) else ""
                if name == "--request" and val.upper() != "GET":
                    return None
                if name == "--url":
                    urls.append(val)
        elif tok.startswith("-") and len(tok) > 1:
            for j, c in enumerate(tok[1:], 1):
                if c in _SHORT_NON_GET:
                    return None
                if c in _SHORT_WITH_VALUE:
                    val = tok[j + 1:]
                    if not val:
                        i += 1
                        val = tokens[i] if i < len(tokens) else ""
                    if c == "X" and val.upper() != "GET":
                        return None
                    break
        else:
            urls.append(tok)
        i += 1
    if len(urls) != 1 or not urls[0]:
        return None
    url = urls[0]
    # curl treats a scheme-less URL as http://; it is never relative to the finding.
    if not _ABSOLUTE_RE.match(url):
        url = "http://" + url
    try:
        return url if as_is else _collapse_dots(url)
    except ValueError:
        return url


def parse_get(request_str, base_url=None):
    """(absolute_url, request_line) for a clean GET, else None.

    Never returns anything for a non-GET — that is how the idempotence rule is
    enforced: only a GET is ever handed back to be replayed. Accepts an HTTP
    request line (`GET /path`) or a curl command that issues one plain GET."""
    if not request_str:
        return None
    curl_url = _parse_curl_get(request_str)
    if curl_url is not None:
        request_str = f"GET {curl_url}"
    m = _REQ_RE.match(request_str)
    if not m:
        return None
    target = m.group(2)
    request_line = f"GET {target}"
    # Absolute only when the target STARTS with a scheme. `/go?next=https://evil/`
    # is origin-form with a URL in its query; taking it as absolute left it with no
    # host, so scope refused the replay and every such open-redirect tagged n/a.
    if _ABSOLUTE_RE.match(target):
        return target, request_line
    if base_url:
        if target.startswith("/") and not target.startswith("//"):
            # Origin-form: keep the path exactly as sent. urljoin would collapse
            # `/static/../../etc/passwd` to `/etc/passwd`, a different request.
            b = urlsplit(base_url)
            if b.scheme and b.netloc:
                return f"{b.scheme}://{b.netloc}{target}", request_line
        return urljoin(base_url, target), request_line
    return None  # relative path with no base → not reconstructable


def _host(value):
    if not value:
        return ""
    v = value if ("://" in value or value.startswith("//")) else "//" + value
    try:
        return (urlparse(v).hostname or "").lower()
    except ValueError:      # e.g. a bracketed non-IP authority
        return ""


def _query_values(url):
    try:
        return [v for vals in parse_qs(urlparse(url).query).values() for v in vals]
    except ValueError:
        return []


def _redirect_hosts(url, param):
    """The hosts the open-redirect payload in `url` could point at.

    A redirect URL often carries a second, harmless URL (`?ref=https://app/home&
    next=https://evil/`), so the tested parameter decides. Without one (or when it
    holds no URL), any query URL counts, and one on the target's own host only
    when there is no other."""
    def hosts(values):
        found = [_host(v) for v in values if v.startswith("//") or "://" in v]
        return list(dict.fromkeys(h for h in found if h))
    try:
        query = parse_qs(urlparse(url).query)
    except ValueError:
        return []
    tested = hosts(query.get(param or "", []))
    if tested:
        return tested
    every = hosts(_query_values(url))
    return [h for h in every if h != _host(url)] or every


def _oracle(url, location, body):
    """The facts corroborate() judges, read off one response.

    capture_exchange() calls this on the response as received. The stored excerpt
    is redacted and cut to max_body for the report, which makes it the wrong thing
    to judge: a DB error, a reflected payload or a passwd line past the cut reads
    as absent, and redaction rewrites text the checks compare against (a
    `//in-scope@evil.example/` Location is email-shaped). Only booleans, a
    signature from _SQL_ERR_RE's fixed vocabulary and a hostname are returned, so
    nothing here can carry a secret into state."""
    body = body or ""
    m = _SQL_ERR_RE.search(body)
    return {
        "lfi": bool(_LFI_RE.search(body)),
        "sqli": m.group(0) if m else "",
        "reflected": any(("<" in v or '"' in v) and v in body for v in _query_values(url)),
        "location_host": _host(location),
    }


def capture_exchange(finding, fetch_once, scope, max_body=MAX_BODY):
    """Replay the finding's request once (read-only GET) and store the real,
    redacted, truncated exchange. Mutates and returns `finding`. Never promotes."""
    parsed = parse_get(finding.get("request", ""), finding.get("url", ""))
    if parsed is None:
        finding["exchange"] = {"skipped": "non-idempotent-request"}
        return finding
    url, request_line = parsed

    reason = scope.reject_reason(url) if scope is not None else None
    if reason:
        finding["exchange"] = {"skipped": "out-of-scope", "reason": reason}
        return finding

    status, headers, location, body = fetch_once(url)   # transport issues a GET only
    body = body or ""
    excerpt = _redact(body)[:max_body]
    finding["exchange"] = {
        "request_line": request_line,
        "status": status,
        "location": _redact(location),   # a 302 Location can carry access_token/JWT/email (#275); host kept for open-redirect check
        "final_url": url,
        "response_headers": _redact_headers(headers),
        "body_excerpt": excerpt,
        "truncated": len(body) > max_body,
        "oracle": _oracle(url, location, body),   # judged on the full response, not the excerpt
        "replayed": True,
    }
    return finding


def corroborate(finding):
    """Set finding['corroboration'] (+ _signal) from the captured exchange only.
    Pure: no network, no confirm(), no severity, no promotion."""
    vc = finding.get("vuln_class", "")
    ex = finding.get("exchange") or {}

    def tag(result, signal):
        finding["corroboration"] = result
        finding["corroboration_signal"] = signal
        return finding

    if vc not in COVERED:
        return tag("n/a", "class not fact-checkable")
    if not ex.get("replayed"):
        return tag("n/a", ex.get("skipped", "no idempotent-GET replay"))

    facts = ex.get("oracle")
    if not isinstance(facts, dict):
        # An exchange saved before the facts were recorded (a resumed engagement):
        # the excerpt is all that is left of that response.
        facts = _oracle(ex.get("final_url", ""), ex.get("location"), ex.get("body_excerpt"))

    if vc == "lfi":
        return tag("confirmed", "root:x: present in body") if facts.get("lfi") \
            else tag("failed", "no /etc/passwd signature in body")

    if vc == "sqli":
        sig = facts.get("sqli")
        return tag("confirmed", f"DB error signature: {sig!r}") if sig \
            else tag("failed", "no DB error signature in body")

    if vc == "open-redirect":
        want = _redirect_hosts(ex.get("final_url", ""), finding.get("param"))
        got = facts.get("location_host") or ""
        return tag("confirmed", f"Location host == {got}") if got and got in want \
            else tag("failed", f"Location host {got!r} != payload host {' or '.join(want)!r}")

    if vc == "xss":
        # the agent's OWN injected value, checked verbatim+unencoded in the body.
        # confirmed here means reflected-unencoded, NOT execution.
        return tag("confirmed", "canary reflected-unencoded (reflection != execution)") \
            if facts.get("reflected") else tag("failed", "injected value not reflected unencoded")

    return tag("n/a", "class not fact-checkable")


def _requests_get(requests, url, timeout):
    """requests.get without redirects, sending dot segments in the path as written.

    requests normalizes `/static/../../etc/passwd` to `/etc/passwd` while it
    prepares the URL, so a path-traversal proof was replayed as another request."""
    path = urlsplit(url).path
    if not _has_dot_segments(path):
        return requests.get(url, timeout=timeout, allow_redirects=False)
    with requests.Session() as s:
        req = s.prepare_request(requests.Request("GET", url))
        req.url = urlunsplit(urlsplit(req.url)._replace(path=requests.utils.requote_uri(path)))
        env = s.merge_environment_settings(req.url, {}, None, None, None)
        return s.send(req, timeout=timeout, allow_redirects=False, **env)


def default_fetch(url, timeout=15):
    """Read-only single GET, redirects NOT followed (so Location is readable).
    Returns (status, headers, location, body). Never raises — on any error
    returns (0, {}, None, "") so capture degrades to a skipped exchange."""
    try:
        import requests
        r = _requests_get(requests, url, timeout)
        return (r.status_code, {k: v for k, v in r.headers.items()},
                r.headers.get("location"), r.text[:200000])
    except ImportError:
        pass
    except Exception:
        return (0, {}, None, "")
    import urllib.request
    import urllib.error

    class _NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *a, **k):
            return None
    try:
        opener = urllib.request.build_opener(_NoRedirect)
        resp = opener.open(url, timeout=timeout)
        hdrs = {k: v for k, v in resp.headers.items()}
        return (resp.status, hdrs, resp.headers.get("Location"),
                resp.read(200000).decode("utf-8", "replace"))
    except urllib.error.HTTPError as e:
        # urllib raises on every 3xx/4xx/5xx, but the response body is still on the
        # error object. A DB error page is usually a 500 and a reflected payload is
        # often a 404/400: dropping the body here judged those exchanges as empty
        # (sqli/xss/lfi tagged failed) only when `requests` is not installed.
        hdrs = {k: v for k, v in (e.headers or {}).items()}
        try:
            body = e.read(200000).decode("utf-8", "replace")
        except Exception:
            body = ""
        # Header names are case-insensitive: an HTTP/2 proxy sends `location:`.
        # HTTPMessage.get is case-insensitive, a plain dict lookup is not.
        return (e.code, hdrs, e.headers.get("Location") if e.headers else None, body)
    except Exception:
        return (0, {}, None, "")


def _selftest():
    class S:
        def reject_reason(self, u): return None if "target.test" in u else "oos"
    def fx(_u): return (200, {"Set-Cookie": "sid=x"}, None, "root:x:0:0:root:/root:/bin/sh")
    f = {"vuln_class": "lfi", "url": "http://target.test/x",
         "request": "GET /x?f=../../etc/passwd"}
    capture_exchange(f, fx, S())
    corroborate(f)
    assert f["corroboration"] == "confirmed", f
    assert f["exchange"]["response_headers"]["Set-Cookie"] == "[REDACTED]"
    g = {"vuln_class": "idor", "url": "http://target.test/x", "request": "POST /x"}
    capture_exchange(g, fx, S()); corroborate(g)
    assert g["corroboration"] == "n/a" and "verdict" not in g, g
    print("verifier selftest ok")


if __name__ == "__main__":
    _selftest()
