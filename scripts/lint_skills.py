#!/usr/bin/env python3
"""
lint_skills.py — quality + safety gate for claude-bughunter skills.

Enforces the rules documented in CONTRIBUTING.md and the repo's hard rule that
NO real client/engagement identifiers ever land in the public tree.

Checks per skills/<name>/SKILL.md:
  STRUCTURE (errors)
    - frontmatter block present (between the first two `---` lines)
    - `name` present, matches ^[a-z0-9-]+$, and equals the directory name
    - `description` present and <= 1024 chars
    - body (everything after frontmatter) <= 500 lines
    - no literal control characters (0x00-0x1f except tab/newline): they make the
      file binary to ripgrep/`file`, so repo-wide searches silently skip the skill
  SAFETY (errors)
    - client-identifier denylist: hashes every 1- and 2-word shingle of the file
      and compares against scripts/.identifier-denylist.sha256 (+ optional
      .identifier-denylist.local). Plaintext names never live in the repo.
    - real-secret scan: AWS keys, private-key blocks, JWTs, Slack/Google tokens.
      Documentation patterns (regexes, AWS EXAMPLE tokens) are allowlisted so the
      secret-catalog skills don't trip it.

Exit code 0 = clean, 1 = at least one error. Warnings never fail the build.
Stdlib only — no pip install needed in CI.

Usage:
    python3 scripts/lint_skills.py                 # lint all skills
    python3 scripts/lint_skills.py skills/hunt-xss  # lint specific dirs
"""
import glob
import hashlib
import os
import re
import sys

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SKILLS_DIR = os.path.join(REPO, "skills")
SCRIPTS_DIR = os.path.join(REPO, "scripts")
DOCS_DIR = os.path.join(REPO, "docs", "disclosed-reports")

NAME_RE = re.compile(r"^[a-z0-9-]+$")
REPORT_URL_RE = re.compile(r"hackerone\.com/reports/(\d+)")
MAX_DESC = 1024
MAX_BODY_LINES = 500

# Grounding enforcement. Every skill must declare `sources:`; hunt-* skills (built
# from disclosed reports) must also declare an integer `report_count:` (0 is fine
# when `sources:` justifies it — e.g. a pattern library or research-derived skill).
# Phase 4a shipped this as WARNINGS while the backfill landed; now enforced as errors.
GROUNDING_STRICT = True

# --- real-secret patterns (kept tight to avoid flagging documented regexes) ---
SECRET_PATTERNS = [
    ("AWS access key", re.compile(r"\bAKIA[0-9A-Z]{16}\b")),
    ("Private key block", re.compile(r"-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----")),
    ("JWT", re.compile(r"\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b")),
    ("Slack token", re.compile(r"\bxox[baprs]-[0-9A-Za-z-]{10,}\b")),
    ("Google API key", re.compile(r"\bAIza[0-9A-Za-z_-]{35}\b")),
    ("GitHub PAT", re.compile(r"\bghp_[0-9A-Za-z]{36}\b")),
]
# Tokens that are public documentation/examples, not real secrets.
# `\.\.\.` covers placeholder blocks like "-----BEGIN PRIVATE KEY-----..." in docs.
SECRET_ALLOW = re.compile(
    r"AKIAIOSFODNN7EXAMPLE|EXAMPLE|wJalrXUtnFEMI|\[0-9A-Z\]|\{1[06]\}|<[^>]+>|\.\.\."
)

# Intentional kitchen-sink router/aggregator skills whose descriptions deliberately
# exceed the per-skill limit (they route to everything). Over-length is a warning,
# not an error, for these. Do NOT add new skills here — write focused descriptions.
DESC_LIMIT_GRANDFATHERED = {"bug-bounty", "bb-local-toolkit", "osint-methodology"}

WORD_RE = re.compile(r"[a-z0-9]+")
_SHA256_RE = re.compile(r"[0-9a-f]{64}\Z")


def load_denylist():
    """Return a set of sha256 hex digests of banned identifiers."""
    hashes = set()
    sha_file = os.path.join(SCRIPTS_DIR, ".identifier-denylist.sha256")
    if os.path.exists(sha_file):
        with open(sha_file, encoding="utf-8") as fh:
            for line_no, line in enumerate(fh, 1):
                line = line.strip()
                if not line or line.startswith("#"):
                    continue
                low = line.lower()
                if not _SHA256_RE.match(low):
                    # A non-digest entry matches nothing — a fail-open in the leak
                    # guard. Stop and name the line, never printing its content.
                    print(f"ERROR lint_skills: malformed denylist entry at "
                          f"{sha_file}:{line_no} (not a sha256 digest). Fix that line.",
                          file=sys.stderr)
                    raise SystemExit(2)
                hashes.add(low)
    # Optional gitignored plaintext override for maintainer convenience.
    local = os.path.join(SCRIPTS_DIR, ".identifier-denylist.local")
    if os.path.exists(local):
        with open(local, encoding="utf-8") as fh:
            for line_no, line in enumerate(fh, 1):
                stripped = line.strip()
                if not stripped or stripped.startswith("#"):
                    continue
                # Tokenize the entry exactly as the scanner shingles text (WORD_RE),
                # so a name with punctuation hashes to a shingle the scan can produce
                # (#267); fail CLOSED on a 3+ word entry the scanner can't match.
                words = WORD_RE.findall(stripped.lower())
                if not words:
                    continue
                if len(words) > 2:
                    print(f"ERROR lint_skills: FAIL-CLOSED — denylist entry at "
                          f"{local}:{line_no} has more than two words; a 3+ word name "
                          f"cannot be matched. Split it or add its sha256.",
                          file=sys.stderr)
                    raise SystemExit(2)
                hashes.add(hashlib.sha256(" ".join(words).encode()).hexdigest())
                if len(words) == 2:
                    # Also match the concatenated form: a two-word name leaks as a
                    # single token in a hostname / subdomain / package name
                    # (acmecorp.example.com), which tokenizes to one word and never
                    # equals the spaced shingle "acme corp" (#340).
                    hashes.add(hashlib.sha256("".join(words).encode()).hexdigest())
    return hashes


def shingles(text):
    """Yield normalized 1- and 2-word shingles from text (matches scan_identifiers)."""
    words = WORD_RE.findall(text.lower())
    for i, w in enumerate(words):
        yield w
        if i + 1 < len(words):
            yield w + " " + words[i + 1]
            yield w + words[i + 1]


def split_frontmatter(raw):
    """Return (frontmatter_dict, body_text, error_or_None)."""
    if not raw.startswith("---"):
        return {}, raw, "no frontmatter block (file must start with '---')"
    parts = raw.split("\n")
    # find closing --- after line 0
    close = None
    for i in range(1, len(parts)):
        if parts[i].strip() == "---":
            close = i
            break
    if close is None:
        return {}, raw, "frontmatter opened with '---' but never closed"
    fm = {}
    for line in parts[1:close]:
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        m = re.match(r"^([A-Za-z0-9_-]+):\s*(.*)$", line)
        if m:
            fm[m.group(1)] = m.group(2).strip()
    body = "\n".join(parts[close + 1:])
    return fm, body, None


def yaml_safety_errors(name, raw):
    """Catch frontmatter a STRICT YAML parser (e.g. Codex) rejects but our lenient
    regex parser accepts — chiefly an unquoted value containing ': ' (colon-space),
    which YAML reads as a nested mapping. This is the hunt-ntlm-info bug class."""
    errs = []
    if not raw.startswith("---"):
        return errs
    lines = raw.split("\n")
    for i in range(1, len(lines)):
        if lines[i].strip() == "---":
            break
        m = re.match(r"^([A-Za-z0-9_-]+):\s*(.*)$", lines[i])
        if not m or not m.group(2):
            continue
        val = m.group(2)
        quoted = len(val) >= 2 and val[0] == val[-1] and val[0] in "\"'"
        if not quoted and ": " in val:
            errs.append(f"{name}: frontmatter `{m.group(1)}` is unquoted and contains ': ' — "
                        f"wrap the value in double quotes (strict YAML parsers like Codex reject it)")
    return errs


def control_char_errors(name, raw):
    """Literal C0 control bytes (other than tab/newline) make the file binary to
    grep/ripgrep and `file`, so a repo-wide search silently skips the skill even
    though the loader itself is fine. The realistic case is a NUL: a writer that
    interprets `\x00` instead of emitting it as two visible characters."""
    errs = []
    for idx, ch in enumerate(raw):
        if ch in "\n\t":
            continue
        if ord(ch) < 32 or ord(ch) == 127:
            line = raw.count("\n", 0, idx) + 1
            errs.append(f"{name}:{line}: literal control character 0x{ord(ch):02x} — "
                        "write it as visible text (backslash-x-0-0) instead of the raw byte")
            if len(errs) >= 5:
                break
    return errs


_FENCE_RE = re.compile(r"^ {0,3}(`{3,}|~{3,})(.*)$")


def fence_errors(name, raw):
    """A code fence that is never closed turns the rest of the file into code.

    A closing fence uses the same character, is at least as long as the opener
    and carries no info string. Fences of the other kind inside a block are text.
    """
    opener = None  # (char, length, line number)
    for lineno, line in enumerate(raw.splitlines(), 1):
        m = _FENCE_RE.match(line)
        if not m:
            continue
        fence, rest = m.groups()
        if opener is None:
            if fence[0] == "`" and "`" in rest:
                continue  # inline code that starts a line, not a fence
            opener = (fence[0], len(fence), lineno)
        elif fence[0] == opener[0] and len(fence) >= opener[1] and not rest.strip():
            opener = None
    if opener:
        return [f"{name}:{opener[2]}: code fence opened here is never closed"]
    return []


def grounding_errors(name, fm):
    """Grounding provenance rules for one skill's frontmatter.

    `sources:` is always required. A hunt-* skill also declares how many
    disclosed reports back its pattern library, unless the class is marked
    `curation: uncited`: a technique that is never disclosed on its own (NTLM
    information disclosure appears inside relay or AD reports, a hidden SPA API
    appears inside the access-control bug it enabled) cannot back a count, and
    zero would misread as "this technique does not exist". Declaring both is a
    contradiction and fails here, so a count cannot drift back in silently.
    """
    errs = []
    if not fm.get("sources", "").strip():
        errs.append(f"{name}: missing `sources:` — declare grounding provenance in frontmatter")
    curation = fm.get("curation", "").strip()
    rc = fm.get("report_count")
    if curation:
        if curation != "uncited":
            errs.append(f"{name}: `curation: {curation}` is not a known state (only `uncited`)")
        elif rc is not None:
            errs.append(
                f"{name}: `curation: uncited` and `report_count: {rc}` conflict — "
                "drop the count, an uncited class has no corpus to point at"
            )
    elif name.startswith("hunt-"):
        if rc is None:
            errs.append(
                f"{name}: hunt-* skill missing `report_count:` (use 0 if not a counted-report "
                "corpus, or `curation: uncited` when the class has no citable standalone disclosures)"
            )
        elif not re.fullmatch(r"\d+", rc.strip()):
            errs.append(f"{name}: `report_count: {rc}` must be a non-negative integer")
    return errs


def citation_count_errors(name, fm):
    """`report_count` must equal the report URLs its library file actually cites.

    `docs/disclosed-reports/README.md` states the count is grep-auditable: the
    number always equals what a reader can count in the file. This check keeps
    that promise for every skill that ships a library file, so a count cannot
    describe a corpus the file does not carry.
    """
    rc = fm.get("report_count")
    path = os.path.join(DOCS_DIR, f"{name}.md")
    if rc is None or not os.path.exists(path):
        return []
    try:
        with open(path, encoding="utf-8", errors="replace") as f:
            cited = set(REPORT_URL_RE.findall(f.read()))
    except OSError:
        return []
    if not cited or not re.fullmatch(r"\d+", rc.strip()):
        return []
    if int(rc.strip()) != len(cited):
        return [
            f"{name}: `report_count: {rc}` but docs/disclosed-reports/{name}.md "
            f"cites {len(cited)} distinct report URLs"
        ]
    return []


def lint_skill(skill_dir, denylist):
    errors, warnings = [], []
    name = os.path.basename(skill_dir.rstrip("/"))
    path = os.path.join(skill_dir, "SKILL.md")
    if not os.path.isfile(path):
        return [f"{name}: missing SKILL.md"], []
    with open(path, encoding="utf-8") as fh:
        raw = fh.read()

    fm, body, fm_err = split_frontmatter(raw)
    if fm_err:
        errors.append(f"{name}: {fm_err}")
    errors += yaml_safety_errors(name, raw)
    errors += control_char_errors(name, raw)
    errors += fence_errors(name, raw)
    for ref in sorted(glob.glob(os.path.join(skill_dir, "references", "**", "*.md"), recursive=True)):
        with open(ref, encoding="utf-8") as fh:
            errors += fence_errors(os.path.relpath(ref, os.path.dirname(skill_dir)), fh.read())
    # name
    fn = fm.get("name", "")
    if not fn:
        errors.append(f"{name}: frontmatter missing `name`")
    else:
        if not NAME_RE.match(fn):
            errors.append(f"{name}: `name` '{fn}' must match ^[a-z0-9-]+$")
        if fn != name:
            errors.append(f"{name}: `name` '{fn}' != directory '{name}'")
    # description
    desc = fm.get("description", "")
    if not desc:
        errors.append(f"{name}: frontmatter missing `description`")
    elif len(desc) > MAX_DESC:
        msg = (f"{name}: description {len(desc)} chars > {MAX_DESC} limit "
               f"(Codex rejects >1024; install.sh --agents auto-truncates the Codex copy)")
        (warnings if name in DESC_LIMIT_GRANDFATHERED else errors).append(msg)
    elif len(desc) < 40:
        warnings.append(f"{name}: description very short ({len(desc)} chars) — weak trigger surface")
    # body length
    body_lines = len(body.splitlines())
    if body_lines > MAX_BODY_LINES:
        warnings.append(f"{name}: body {body_lines} lines > {MAX_BODY_LINES} guideline (use references/ subfolder)")

    # grounding: every skill declares `sources:`; hunt-* also declares report_count,
    # unless the class is explicitly marked as having no citable disclosures.
    grounding = errors if GROUNDING_STRICT else warnings
    grounding += grounding_errors(name, fm)
    grounding += citation_count_errors(name, fm)

    # client-identifier denylist
    if denylist:
        hit = set()
        for sh in shingles(raw):
            if hashlib.sha256(sh.encode()).hexdigest() in denylist:
                hit.add(sh)
        if hit:
            errors.append(
                f"{name}: CLIENT-IDENTIFIER MATCH — {len(hit)} banned shingle(s). "
                f"Remove client/engagement identifiers before committing."
            )

    # real-secret scan
    for lineno, line in enumerate(raw.splitlines(), 1):
        for label, pat in SECRET_PATTERNS:
            for m in pat.finditer(line):
                snippet = m.group(0)
                window = line[max(0, m.start() - 8): m.end() + 8]
                if SECRET_ALLOW.search(window) or SECRET_ALLOW.search(snippet):
                    continue
                errors.append(f"{name}:{lineno}: possible {label} leaked — '{snippet[:24]}...'")
    return errors, warnings


def main(argv):
    denylist = load_denylist()
    if argv:
        targets = [a if os.path.isabs(a) else os.path.join(REPO, a) for a in argv]
    else:
        targets = [os.path.join(SKILLS_DIR, d) for d in sorted(os.listdir(SKILLS_DIR))
                   if os.path.isdir(os.path.join(SKILLS_DIR, d))]

    all_errors, all_warnings = [], []
    for t in targets:
        e, w = lint_skill(t, denylist)
        all_errors += e
        all_warnings += w

    for w in all_warnings:
        print(f"::warning:: {w}" if os.environ.get("GITHUB_ACTIONS") else f"WARN  {w}")
    for e in all_errors:
        print(f"::error:: {e}" if os.environ.get("GITHUB_ACTIONS") else f"ERROR {e}")

    n = len(targets)
    print(f"\nLinted {n} skill(s): {len(all_errors)} error(s), {len(all_warnings)} warning(s).")
    if not denylist:
        print("NOTE: no client-identifier denylist loaded (scripts/.identifier-denylist.sha256 missing).")
    return 1 if all_errors else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
