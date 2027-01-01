#!/usr/bin/env python3
"""
scope.py — deterministic scope safety for the engagement engine.

The engine may run unattended, so scope is enforced in CODE, not by trusting an
LLM. Every host/URL is checked here before any agent is allowed to touch it.
Deny wins: an out-of-scope match excludes even if an in-scope pattern also matches.
Default deny: anything not matching an in-scope pattern is out of scope.

Pattern forms (matched against the URL's host):
  example.com        -> the apex AND any subdomain (example.com, api.example.com)
  *.example.com      -> any subdomain (NOT the bare apex)
  api.example.com    -> that host AND its subdomains (same rule as example.com)
  re:^api\\.example\\.com$          -> exactly that host (what `cbh scope import` writes)
  10.0.0.0/8         -> any IP in the CIDR (IPv4)
  re:^staging[0-9]+\\.example\\.com$   -> explicit regex (prefix re:)
"""
import functools
import ipaddress
import re
import unicodedata
from urllib.parse import urlparse

# Characters IDNA 2003 (Python's `idna` codec) maps away but IDNA 2008 (DNS,
# curl, requests, browsers) keeps: sharp-s, final-sigma, ZWNJ, ZWJ (#303).
_IDNA2008_DEVIATION = ("ß", "ς", "‌", "‍")


@functools.lru_cache(maxsize=None)
def _regex(pattern):
    """Compile a `re:` rule once per process. `re`'s own cache holds ~512 patterns, so
    a scope with more regex rules than that (an imported program lists one exact-host
    rule per asset) recompiled every rule on every check: ~70x slower at 5,000 rules."""
    return re.compile(pattern, re.IGNORECASE)


def _to_alabel(host):
    """Canonicalize an IDN host to its IDNA A-label (punycode). ASCII passes
    through byte-identical; an un-encodable host returns None so callers can
    fail closed (CWE-176: a Unicode host and its punycode spelling are one host,
    so a punycode deny rule must also reject the Unicode spelling)."""
    if not host or host.isascii():
        return host
    if any(c in host for c in _IDNA2008_DEVIATION):
        # Encode each label as written (NFKC + lowercase, then punycode), so a
        # deny rule matches the A-label the request actually resolves (#303).
        try:
            out = []
            for label in unicodedata.normalize("NFKC", host).lower().split("."):
                out.append(label if label.isascii()
                           else "xn--" + label.encode("punycode").decode("ascii"))
            return ".".join(out)
        except (UnicodeError, ValueError):
            return None
    try:
        return host.encode("idna").decode("ascii")
    except UnicodeError:
        return None


_ALLOWED_SCHEMES = ("http", "https", "ws", "wss")


def _host_of(target):
    t = target.strip()
    has_scheme = "://" in t
    if not has_scheme:
        # Handle unbracketed IPv6 literals (`2001:0db8::1`, `::1`, `2001:db8::1%eth0`)
        # before urlparse, which otherwise treats the first `:` as a port separator
        # and truncates `2001:db8::1` to `2001`. Still fail closed on any ambiguous
        # authority character (`\`, `@`, `/`, `?`, `#`, whitespace, C0/DEL).
        if not any(c in "\\/@?#" or ord(c) <= 0x20 or ord(c) == 0x7f for c in t):
            try:
                return str(ipaddress.ip_address(t.split("%")[0]))
            except ValueError:
                pass
        t = "//" + t
    try:
        parsed = urlparse(t)
        if has_scheme and parsed.scheme.lower() not in _ALLOWED_SCHEMES:
            return ""
        # Fail closed on an ambiguous authority: urlparse treats a backslash as a
        # normal character, but requests/urllib3 (and browsers) treat it as `/` in
        # the authority, so `admin.example.com\@www.example.com` parses here as
        # `www.example.com` while the request actually connects to
        # `admin.example.com` — a scope bypass. Any backslash, space, or C0/DEL
        # control char in the netloc means two parsers can disagree on the host;
        # drop it so default-deny keeps it out of scope. Path/query backslashes
        # (Windows LFI `?file=..\..\win.ini`) are untouched — they are not in the
        # netloc.
        if any(c == "\\" or ord(c) <= 0x20 or ord(c) == 0x7f for c in parsed.netloc):
            return ""
        # Reject curl URL-globbing (`{prod,staging}`, `[1-9]`) and non-IPv6 brackets
        # in the authority. On Python 3.9 urlparse extracts the bracketed slice from
        # `evil[example.com].attacker.com` as hostname `example.com`, so validate any
        # bracketed hostport as a real `[IPv6](:port)` literal before trusting hostname.
        hostport = parsed.netloc.rsplit("@", 1)[-1]
        if "{" in hostport or "}" in hostport:
            return ""
        if "[" in hostport or "]" in hostport:
            if not hostport.startswith("[") or hostport.count("[") != 1 or hostport.count("]") != 1:
                return ""
            v6, _, tail = hostport[1:].partition("]")
            if tail and not (tail.startswith(":") and tail[1:].isdigit()):
                return ""
            try:
                ipaddress.IPv6Address(v6.split("%")[0])
            except ValueError:
                return ""
        host = (parsed.hostname or "").lower().rstrip(".")
    except ValueError:
        return ""
    # Canonicalize an IP literal exactly as _normalize_rule does for rules, so an
    # alternate spelling of an out-of-scope address (2001:0db8::1 vs 2001:db8::1,
    # [2001:DB8::0001]) can't dodge deny-wins while the CIDR allow still admits it
    # (#259 — same fail-open asymmetry as #247). urlparse already strips the
    # brackets off an IPv6 literal; drop any %zone before parsing.
    try:
        return str(ipaddress.ip_address(host.split("%")[0]))
    except ValueError:
        pass
    # A percent-encoded hostname (`adm%69n.example.com`) is decoded to a different
    # host by requests/urllib3/curl before connecting, so a deny rule on the decoded
    # host would miss it. urlparse does not decode it; fail closed (#301). IPv6 zone
    # ids were already handled above, and `%` in a path/query never reaches here.
    if "%" in host:
        return ""
    # Fail closed: an un-encodable IDN host is dropped so it matches nothing and
    # default-deny keeps it out of scope.
    return _to_alabel(host) or ""


def _match(pattern, host):
    p = pattern.strip()
    if not p or not host:
        return False
    if p[:3].lower() == "re:":
        try:
            return _regex(p[3:]).search(host) is not None
        except re.error:
            return False
    p = p.lower()
    if "/" in p:                                   # CIDR (IPv4 or IPv6)
        try:
            net = ipaddress.ip_network(p, strict=False)
        except ValueError:
            net = None
        if net is not None:
            try:
                return ipaddress.ip_address(host) in net   # family mismatch -> False
            except ValueError:
                return False
    if p.startswith("*."):
        base = p[2:]
        return host.endswith("." + base)
    # bare domain: apex or any subdomain; or exact host
    return host == p or host.endswith("." + p)


def _is_cidr(rule):
    try:
        ipaddress.ip_network(rule, strict=False)
        return "/" in rule
    except ValueError:
        return False


def _wildcard_to_regex(host):
    """Mid-label wildcard host -> anchored regex, mirroring `cbh scope import`:
    `staging-*.example.com` -> `re:^staging\\-[a-z0-9.-]*\\.example\\.com$`."""
    return "re:^" + "[a-z0-9.-]*".join(re.escape(p) for p in host.split("*")) + "$"


def _strip_rule_note(rule):
    """Drop an annotation glued to the rule with no whitespace before it.

    Exports and hand-written notes write exclusions as
    `admin.example.com(internal)` or `10.0.0.0/16,corp`. None of `(`, `)`, `,`
    or `;` is valid in a host or CIDR, so text from the first one is a note, not
    part of the rule. Leaving it attached made the deny rule match nothing and
    the excluded host stayed testable (fail open). A leading `[` is the opening
    bracket of an IPv6 literal and is kept; a `[` after a host starts a note.
    """
    low = rule.strip()
    while low:
        before = low
        low = low.rstrip(".,; ").rstrip()
        for opener in ("(", "["):
            pos = low.find(opener)
            if pos > 0:                            # a leading '[' is an IPv6 literal
                low = low[:pos].rstrip()
        low = re.split(r"[,;]", low, maxsplit=1)[0].rstrip()
        if low == before:
            break
    return low


def _normalize_rule(rule, side="in"):
    """Reduce any rule-source form to a host (or keep re:/wildcard/CIDR as-is).

    `https://app.example.com:8443/login` -> `app.example.com`. Deny/allow rules are
    matched against the URL's host, so a rule carrying a scheme/port/path matched
    nothing and silently failed open — this is the one normalization point for every
    source (scope.md, scope.json, CLI flags, osint/recon helpers).
    """
    r = rule.strip().strip("`\"'").rstrip(".,; ").strip()
    if r[:3].lower() == "re:":
        return r                                   # re: pattern may legitimately contain '#'
    # A '#' is never valid in a host or CIDR, so a trailing inline comment
    # (`10.9.0.0/16 # lab`, `10.0.0.0/8#corp`) is dropped before classification —
    # otherwise the whole string was returned and a commented CIDR deny rule
    # failed to parse as a network, admitting the excluded host (#270).
    r = r.split("#", 1)[0].strip()
    low = r.lower()
    if "://" in low:
        low = low.split("://", 1)[1]
    # Drop userinfo only from the authority (before the first / ? #), never an '@'
    # that sits in a path or query (#277): `.../@internal`, `?u=a@evil.org` are not
    # userinfo and must not re-point the rule at the text after the '@'.
    authority = re.split(r"[/?#]", low, maxsplit=1)[0]
    low = authority.split("@")[-1] + low[len(authority):]
    tok = low.split()[0] if low.split() else low   # a trailing note ('(corp range)') is not the rule
    low = _strip_rule_note(tok)                     # ... even when no space precedes it (`host(corp)`)
    if _is_cidr(low):
        return low
    wild = low.startswith("*.")
    core = low[2:] if wild else low
    if "*" in core:                                # a '*' that is not a leading '*.'
        if side == "out":
            # An out-of-scope mid-label wildcard becomes an anchored regex so it
            # actually excludes (#298). In-scope keeps the '*' and so matches
            # nothing (fail closed) — which is the safe direction.
            return _wildcard_to_regex(("*." + core) if wild else core)
    bare = core.strip("[]").split("%")[0]          # IPv6 may be bracketed or %zone-scoped
    try:
        return str(ipaddress.ip_address(bare))     # literal IP (incl. unbracketed IPv6)
    except ValueError:
        pass
    try:
        host = urlparse("//" + core).hostname or ""
    except ValueError:
        host = ""
    host = (host or core.split("/")[0].split(":")[0]).rstrip(".")
    # Canonicalize IP literals extracted via urlparse too (e.g.
    # `https://[2001:0db8::1]:8443/admin` or `[2001:0db8::1]/`), otherwise an
    # uncanonicalized IPv6 URL deny rule fails to match `_host_of`'s canonical
    # form and fails open.
    if not wild:
        try:
            return str(ipaddress.ip_address(host.split("%")[0]))
        except ValueError:
            pass
    # Same A-label canonicalization as _host_of so a Unicode rule and a punycode
    # rule for the same host normalize to one form. Keep as-written on invalid IDNA.
    host = _to_alabel(host) or host
    return ("*." + host) if wild else host


class Scope:
    @staticmethod
    def _as_list(value, field):
        """Fail closed on a malformed scope field. A bare string is iterable, so a
        string where a list is expected was walked one character at a time and the
        deny list silently never matched (#279) — refuse it instead."""
        if value is None:
            return []
        if isinstance(value, str) or not isinstance(value, (list, tuple)):
            raise ValueError(f"scope field {field!r} must be a list of strings, got {type(value).__name__}")
        if any(not isinstance(p, str) for p in value):
            raise ValueError(f"scope field {field!r} must contain only strings")
        return value

    def __init__(self, in_scope, out_of_scope=None, seeds=None, name="engagement"):
        self.warnings = []
        self.in_scope = [self._norm(p) for p in self._as_list(in_scope, "in_scope") if p.strip()]
        self.out_of_scope = [self._validate_out_regex(self._norm(p, "out"))
                             for p in self._as_list(out_of_scope, "out_of_scope") if p.strip()]
        self.seeds = self._as_list(seeds, "seeds")
        self.name = name

    def _validate_out_regex(self, rule):
        """An out-of-scope deny rule must not fail open. A bad re: regex would match
        nothing silently, so warn loudly and re-admit it as a literal host rule — the
        run continues with scope still enforcing something (softer than hard-stopping)."""
        if rule[:3].lower() != "re:":
            return rule
        try:
            re.compile(rule[3:])
            return rule
        except re.error as err:
            literal = _normalize_rule(rule[3:])
            self.warnings.append(
                f"out-of-scope regex {rule!r} is invalid: {err} — treating as a literal "
                f"host rule {literal!r}; fix it to restore regex matching")
            return literal

    def _norm(self, rule, side="in"):
        normalized = _normalize_rule(rule, side)
        if normalized[:3].lower() == "re:":
            return normalized
        body = rule.strip().strip("`\"'").rstrip(".,; ").split("#", 1)[0].strip()
        body = body.split("://", 1)[-1].split("@")[-1]
        hostpart = body.split("/")[0]
        had_path = "/" in body and not _is_cidr(normalized)
        if hostpart.startswith("["):
            had_port = "]" in hostpart and ":" in hostpart.split("]", 1)[1]
        else:
            had_port = hostpart.count(":") == 1 and not _is_cidr(normalized)
        if had_path or had_port:
            self.warnings.append(
                f"scope rule {rule!r} widened to host {normalized!r} (scope is per-host)")
        return normalized

    @classmethod
    def load(cls, path):
        import json
        d = json.load(open(path, encoding="utf-8"))
        return cls(d.get("in_scope", []), d.get("out_of_scope", []),
                   d.get("seeds", []), d.get("name", "engagement"))

    def in_scope_host(self, target):
        host = _host_of(target)
        if not host:
            return False
        if any(_match(p, host) for p in self.out_of_scope):
            return False          # deny wins
        return any(_match(p, host) for p in self.in_scope)

    def reject_reason(self, target):
        """Return None if in scope, else a human reason (for logging)."""
        host = _host_of(target)
        if not host:
            return "could not parse host"
        if any(_match(p, host) for p in self.out_of_scope):
            return f"{host} matches an out-of-scope rule"
        if not any(_match(p, host) for p in self.in_scope):
            return f"{host} matches no in-scope rule (default deny)"
        return None


def _selftest():
    s = Scope(in_scope=["example.com", "*.test.example.com", "10.0.0.0/8",
                        "re:^lab[0-9]+\\.acme\\.io$"],
              out_of_scope=["admin.example.com", "internal.example.com",
                            "partner.example.com(lab)", "10.9.0.0/16(corp)"])
    ok = lambda t: s.in_scope_host(t)
    assert ok("https://example.com/login")           # apex
    assert ok("http://api.example.com/x")            # subdomain of bare domain
    assert ok("https://a.test.example.com")          # wildcard
    assert ok("https://10.1.2.3:8080/")              # CIDR
    assert ok("https://lab42.acme.io")               # regex
    assert not ok("https://admin.example.com")       # out-of-scope (deny wins)
    assert not ok("https://internal.example.com/x")  # out-of-scope
    assert not ok("https://partner.example.com")     # tight trailing note is a note
    assert not ok("https://10.9.1.1/")               # tight note on a CIDR deny rule
    assert ok("https://test.example.com")            # in scope via bare example.com rule
    assert not ok("https://evil.com")                # default deny
    assert not ok("https://notexample.com")          # suffix-confusion guard
    assert not ok("https://example.com.evil.com")    # suffix-confusion guard
    assert not ok("https://11.0.0.1")                # outside CIDR
    assert s.reject_reason("https://evil.com")
    assert s.reject_reason("https://example.com") is None
    # wildcard depth: *.test.example.com needs a label deeper than test.example.com
    s2 = Scope(in_scope=["*.test.example.com"])
    assert s2.in_scope_host("a.test.example.com")
    assert not s2.in_scope_host("test.example.com")
    print("scope.py self-test: PASS")


# "Not in scope" / "No longer in scope" end with the words "in scope", but they
# head an exclusion list: read as in scope, every host under them was allowed.
_NEGATED_IN_SCOPE = re.compile(
    r"^not[\s-]+in[\s-]+scope\b|"
    r"\b(?:not|never|no longer|isn't|aren't)[\s-]+(?:\w+[\s-]+)?in[\s-]+scope$")


def _section_of(heading):
    """Return 'in'/'out' only when the heading's label STARTS or ENDS with a scope
    phrase — not when it merely mentions one mid-sentence. A recon-seeded note
    heading ('... VERIFY in-scope before testing') must not open the in-scope section
    and silently promote passive recon hosts to scope rules (#198)."""
    label = heading.lstrip("#").strip().strip("*`").strip()
    label = re.sub(r"\s*\([^)]*\)\s*$", "", label)      # drop a trailing (note)
    label = label.rstrip(":").strip().lower()
    for phrase in ("out of scope", "out-of-scope"):
        if label.startswith(phrase) or label.endswith(phrase):
            return "out"
    if _NEGATED_IN_SCOPE.search(label):
        return "out"
    for phrase in ("in scope", "in-scope"):
        if label.startswith(phrase) or label.endswith(phrase):
            return "in"
    return None


def _bracketed_ipv6(token):
    """True when a scope bullet is a bracketed IPv6 literal, not a placeholder.

    `[2001:db8::1]` and `[2001:db8::1]:443` start with '[' but name a real host,
    so they must not be skipped as template text — skipping dropped the deny
    rule and left the address testable.
    """
    if not token.startswith("["):
        return False
    end = token.find("]")
    if end < 0:
        return False
    if "://" in token[end + 1:]:
        return False          # a markdown link target, not the asset label
    try:
        ipaddress.IPv6Address(token[1:end].split("%")[0])
        return True
    except ValueError:
        return False


_OUT_BULLET = re.compile(r"^(?:[-*+]|\d+[.)])\s+(\S.*)$")
_MD_LINK = re.compile(r"^\[([^\]]*)\]\(\s*<?([^)\s>]*)(?:[\s>][^)]*)?\)")
_HOST_RULE = re.compile(r"(\*\.)?[a-z0-9_.-]+")


def _out_bullet_rules(body):
    """Deny rules from one out-of-scope bullet (`(rules, problem)`).

    A deny rule that is dropped or mangled leaves the host in scope, so this
    reads the markdown forms people actually write for an exclusion: a link
    (`[host](https://host)`, the label if it is a host, else the target), `<host>`, `~~host~~`, `**host**`,
    `(host)`, a leading `//` or `scheme:/`, and comma lists (`a,b` or `a, b`).
    `problem` is set when something is skipped that was not a placeholder, so
    the caller can warn instead of dropping it silently.
    """
    link = _MD_LINK.match(body)
    if link:
        text = link.group(1).strip()      # the label if it names a host, else the target
        cands = [text if re.search(r"[.:]", text) and not re.search(r"\s", text) else link.group(2)]
    else:
        words = body.split()
        cands = words[:1]
        while cands[-1].endswith(",") and len(cands) < len(words):
            cands.append(words[len(cands)])

    def unwrap(text):
        c, paren = text.strip().rstrip(".,;"), False
        while c:
            before = c
            for a, b in (("**", "**"), ("~~", "~~"), ("<", ">"), ("`", "`"), ('"', '"'), ("'", "'"), ("(", ")")):
                if len(c) > len(a) + len(b) and c.startswith(a) and c.endswith(b):
                    c, paren = c[len(a):-len(b)].strip(), paren or a == "("
            if c == before:
                break
        return c, paren

    rules, problem = [], None
    for cand in cands:
        whole, wparen = unwrap(cand)          # unwrap first: a wrapped `re:` may hold a ','
        for part in ([whole] if whole[:3].lower() == "re:" else re.split(r"[,;]", whole)):
            c, paren = unwrap(part)
            paren = paren or wparen
            if not c or (c[0] in "([" and not _bracketed_ipv6(c)) or (paren and not re.search(r"[.:]", c)):
                continue                      # placeholder text ('(none)', '[TBD]'), not a rule
            if rules and not re.search(r"[.:*]", c):
                continue                      # a trailing word after the host ('10.0.0.0/16,corp')
            if "://" not in c:                # `//host` and `http:/host` are typos for a URL
                c = re.sub(r"^(?://+|[a-z][a-z0-9+.-]*:/)", "", c, flags=re.I)
            norm = _normalize_rule(c, "out")
            if norm[:3].lower() == "re:" or _is_cidr(norm) or _HOST_RULE.fullmatch(norm) \
                    or re.fullmatch(r"[0-9a-f:.]+", norm):
                if c not in rules:
                    rules.append(c)
            else:
                problem = problem or part
    return rules, problem


def _scope_from_md(path):
    """Build a Scope from a scaffolded scope.md (the `hunt` template).

    Collects bullet items under an '## In scope' / '## Out of scope' heading.
    Takes the first whitespace token of each bullet (so '- api.example.com — note'
    yields 'api.example.com'). Skips placeholder bullets like '(paste ... here)'.
    A token written as a URL (the common paste-from-program-page form,
    '- https://app.example.com/login — main app') is reduced to its host, because
    every rule is matched against the host anyway; leaving the scheme in made the
    rule match nothing and the whole engagement default-deny.
    """
    in_scope, out_scope, section = [], [], None
    recon_hits, recon_label, recon_count = [], None, 0
    skipped_out = []
    with open(path, encoding="utf-8") as fh:
        for line in fh:
            low = line.strip().lower()
            if low.startswith("#"):
                if recon_label and recon_count:
                    recon_hits.append((recon_label, recon_count))
                recon_label, recon_count = None, 0
                hashes = len(low) - len(low.lstrip("#"))
                sec = _section_of(line.strip())
                if sec is not None:
                    section = sec
                elif "scope" in low:
                    # mentions scope but isn't a scope label (recon-seeded note heading)
                    section, recon_label = None, line.strip().lstrip("#").strip()
                elif hashes <= 2:
                    section = None     # a peer-level section (## Focus areas, etc.)
                # deeper sub-headings (### Web, #### APIs) keep the current section
                continue
            s = line.strip()
            if section == "out":
                m = _OUT_BULLET.match(s)
                if m:
                    rules, problem = _out_bullet_rules(m.group(1))
                    out_scope.extend(rules)
                    if problem:
                        skipped_out.append(problem)
                continue
            if not (s.startswith("- ") or s.startswith("* ")):
                continue
            if not section:
                if recon_label:
                    recon_count += 1      # a host listed under a recon-seeded note heading
                continue
            tok = s[2:].strip().split()[0:1]
            if not tok:
                continue
            pat = tok[0].strip("`\"'")
            if pat.startswith("**") and pat.endswith("**") and len(pat) > 4:
                pat = pat[2:-2]   # bullet written in bold, e.g. '**api.example.com**'
            if not pat or pat.startswith("(") \
                    or (pat.startswith("[") and not _bracketed_ipv6(pat)):
                continue          # placeholder text, not a real pattern
            in_scope.append(pat)
    if recon_label and recon_count:
        recon_hits.append((recon_label, recon_count))
    scope = Scope(in_scope=in_scope, out_of_scope=out_scope, name=path)
    for item in skipped_out:
        scope.warnings.append(
            f"out-of-scope bullet {item!r} is not a host, URL, CIDR or regex — "
            f"no deny rule was made for it; rewrite it as a plain host")
    for label, n in recon_hits:
        scope.warnings.append(
            f"{n} recon-seeded host(s) found under {label!r} — "
            f"add them to '## In scope' to test them.")
    return scope


def _main(argv=None):
    import argparse
    ap = argparse.ArgumentParser(
        prog="scope.py",
        description="Deterministic in-scope check (deny wins, default deny).")
    ap.add_argument("targets", nargs="*", help="hosts/URLs to check")
    ap.add_argument("--md", help="path to a scaffolded scope.md")
    ap.add_argument("--scope-file", help="path to an engagement scope.json")
    ap.add_argument("--in-scope", action="append", default=[], metavar="PATTERN",
                    help="in-scope pattern (repeatable)")
    ap.add_argument("--out-of-scope", action="append", default=[], metavar="PATTERN",
                    help="out-of-scope pattern (repeatable)")
    ap.add_argument("--selftest", action="store_true", help="run the built-in self-test")
    args = ap.parse_args(argv)

    if args.selftest:
        _selftest()
        return 0

    if args.md:
        scope = _scope_from_md(args.md)
    elif args.scope_file:
        scope = Scope.load(args.scope_file)
    elif args.in_scope or args.out_of_scope:
        scope = Scope(in_scope=args.in_scope, out_of_scope=args.out_of_scope)
    else:
        ap.error("provide --md, --scope-file, or --in-scope/--out-of-scope patterns")

    if not args.targets:
        ap.error("no targets given")

    import sys
    for w in getattr(scope, "warnings", []):
        print(f"scope: warning: {w}", file=sys.stderr)

    worst = 0
    for t in args.targets:
        reason = scope.reject_reason(t)
        if reason is None:
            print(f"IN-SCOPE   {t}")
        else:
            print(f"OUT-OF-SCOPE  {t}  ({reason})")
            worst = 1
    return worst


if __name__ == "__main__":
    import sys
    sys.exit(_main())
