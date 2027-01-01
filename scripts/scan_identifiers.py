#!/usr/bin/env python3
"""
scan_identifiers.py — repo-wide client/engagement-identifier leak guard.

The skill linter (scripts/lint_skills.py) only scans skills/. A real client name
once leaked through README.md and tests/ — files that linter never saw. This
scanner closes that gap: it hashes every 1- and 2-word shingle of EVERY
tracked text file and compares against scripts/.identifier-denylist.sha256 (plus an
optional gitignored scripts/.identifier-denylist.local), the same mechanism and
same denylist file lint_skills.py uses. Plaintext names never live in the repo.

FAILS CLOSED: a missing or empty denylist is an error (exit 2), not a silent pass —
unlike lint_skills.py, which prints a NOTE and exits 0 when the denylist is absent.

Exit codes:
  0  clean
  1  one or more banned identifiers found
  2  fail-closed: invalid or unavailable denylist, or scan could not complete

Stdlib only — no pip install needed in CI.

Usage:
    python3 scripts/scan_identifiers.py            # scan all tracked text files
    python3 scripts/scan_identifiers.py a.md b.md  # scan specific working-tree files
    python3 scripts/scan_identifiers.py --staged   # scan changed Git index blobs
"""
import hashlib
import io
import os
import re
import subprocess
import sys

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SCRIPTS_DIR = os.path.join(REPO, "scripts")
_SHA256_RE = re.compile(r"[0-9a-f]{64}\Z")
WORD_RE = re.compile(r"[a-z0-9]+")

# Binary / non-text extensions we never scan (denylist shingles are text-only).
BINARY_EXT = {
    ".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".bmp", ".pdf",
    ".zip", ".gz", ".tar", ".tgz", ".woff", ".woff2", ".ttf", ".eot", ".otf",
    ".mp4", ".mov", ".mp3", ".wav", ".jar", ".class", ".so", ".dylib", ".exe",
}


def load_denylist():
    """Return a set of sha256 hex digests of banned identifiers.

    Mirrors lint_skills.load_denylist(): hex hashes from the committed .sha256 file,
    plus runtime hashes of any plaintext in the gitignored .local override.
    """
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
                    # A non-digest entry silently matches nothing — a fail-open in a
                    # leak guard. Stop and name the line, never printing its content.
                    msg = (f"scan_identifiers: FAIL-CLOSED — malformed denylist entry at "
                           f"{sha_file}:{line_no} (not a sha256 digest). Fix that line.")
                    print(f"::error:: {msg}" if os.environ.get("GITHUB_ACTIONS")
                          else f"ERROR {msg}", file=sys.stderr)
                    raise SystemExit(2)
                hashes.add(low)
    local = os.path.join(SCRIPTS_DIR, ".identifier-denylist.local")
    if os.path.exists(local):
        with open(local, encoding="utf-8") as fh:
            for line_no, line in enumerate(fh, 1):
                stripped = line.strip()
                if not stripped or stripped.startswith("#"):
                    continue
                # Tokenize the entry exactly as the scanner shingles text (WORD_RE),
                # so a name with punctuation (`Example-Corp`, `example.io`) hashes to
                # a shingle the scan can actually produce (#267). A plain lowercase
                # kept the punctuation and could never match a `[a-z0-9]+` shingle.
                words = WORD_RE.findall(stripped.lower())
                if not words:
                    continue
                if len(words) > 2:
                    # The scanner only emits 1- and 2-word shingles, so a 3+ word
                    # entry can never match as a unit — fail CLOSED, never silently
                    # pass. Split it into ≤2-word names or add a .sha256 digest.
                    msg = (f"scan_identifiers: FAIL-CLOSED — denylist entry at "
                           f"{local}:{line_no} has more than two words; a 3+ word "
                           f"name cannot be matched. Split it or add its sha256.")
                    print(f"::error:: {msg}" if os.environ.get("GITHUB_ACTIONS")
                          else f"ERROR {msg}", file=sys.stderr)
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
    """Yield normalized 1- and 2-word shingles from text (matches lint_skills)."""
    words = WORD_RE.findall(text.lower())
    for i, w in enumerate(words):
        yield w
        if i + 1 < len(words):
            yield w + " " + words[i + 1]
            yield w + words[i + 1]


def tracked_text_files():
    """Yield repo-relative paths of tracked, likely-text files."""
    out = subprocess.run(
        ["git", "-C", REPO, "ls-files", "-z"], capture_output=True
    )
    if out.returncode != 0:
        sys.exit(f"error: `git ls-files` failed: {os.fsdecode(out.stderr).strip()}")
    for raw_path in out.stdout.split(b"\0"):
        if not raw_path:
            continue
        rel = os.fsdecode(raw_path)
        ext = os.path.splitext(rel)[1].lower()
        if ext in BINARY_EXT:
            continue
        # Never scan the denylist itself (it holds hashes, not names — but skip anyway).
        if rel.endswith(".identifier-denylist.sha256"):
            continue
        yield rel


def staged_text_files():
    """Yield paths and immutable blob IDs for staged additions/modifications."""
    out = subprocess.check_output([
        "git", "-C", REPO, "diff", "--cached", "--raw", "-z",
        "--no-abbrev", "--no-renames", "--diff-filter=AMT",
    ])
    records = iter(out.split(b"\0"))
    for metadata, raw_path in zip(records, records):
        _, mode, _, oid, _ = metadata.split()
        rel = os.fsdecode(raw_path)
        if mode not in (b"100644", b"100755"):
            continue
        if os.path.splitext(rel)[1].lower() in BINARY_EXT or rel.endswith(".identifier-denylist.sha256"):
            continue
        yield rel, oid.decode("ascii")


def scan_file(rel, denylist):
    """Return list of (lineno, shingle) hits, located by the line each shingle
    completes on."""
    path = os.path.join(REPO, rel)
    with open(path, encoding="utf-8", errors="ignore") as fh:
        return scan_lines(fh, denylist)


def scan_lines(lines, denylist):
    # Shingle the word stream, not each line in isolation: prose wraps, so a
    # two-word name split by a line break ("acme\ncorp") produced neither the
    # spaced nor the concatenated shingle and passed this guard, while
    # lint_skills (which shingles the whole file) caught the same text in a
    # skill. Carrying the previous word across lines makes the two agree.
    hits = []
    prev = None
    for lineno, line in enumerate(lines, 1):
        for word in WORD_RE.findall(line.lower()):
            candidates = [word]
            if prev is not None:
                candidates += [prev + " " + word, prev + word]
            hits += [(lineno, shingle) for shingle in candidates
                     if hashlib.sha256(shingle.encode()).hexdigest() in denylist]
            prev = word
    return hits


def scan_staged_blob(oid, denylist):
    blob = subprocess.check_output(["git", "-C", REPO, "cat-file", "blob", oid])
    return scan_lines(io.StringIO(blob.decode("utf-8", errors="ignore"), newline=None), denylist)


def main(argv):
    denylist = load_denylist()
    if not denylist:
        msg = ("scan_identifiers: FAIL-CLOSED — no denylist loaded "
               "(scripts/.identifier-denylist.sha256 missing or empty). "
               "Refusing to pass without a guard.")
        print(f"::error:: {msg}" if os.environ.get("GITHUB_ACTIONS") else f"ERROR {msg}")
        return 2

    staged = argv == ["--staged"]
    try:
        if staged:
            files = list(staged_text_files())
        elif argv:
            files = [(a[len(REPO) + 1:] if a.startswith(REPO + os.sep) else a, None) for a in argv]
        else:
            files = [(path, None) for path in tracked_text_files()]

        scanned = 0
        total = 0
        for rel, oid in files:
            try:
                hits = scan_staged_blob(oid, denylist) if staged else scan_file(rel, denylist)
            except OSError as exc:
                if not argv and isinstance(exc, FileNotFoundError):
                    # A tracked path can be absent after an unstaged deletion.
                    continue
                print(f"ERROR scan_identifiers: could not read {rel!r}: {exc.strerror}",
                      file=sys.stderr)
                return 2
            scanned += 1
            for lineno, _ in hits:
                m = (f"{rel}:{lineno}: CLIENT-IDENTIFIER MATCH — banned shingle "
                     f"(hash matched). Remove client/engagement identifiers before committing.")
                print(f"::error:: {m}" if os.environ.get("GITHUB_ACTIONS") else f"ERROR {m}")
                total += 1
    except subprocess.CalledProcessError:
        print("ERROR scan_identifiers: failed to read the staged snapshot.", file=sys.stderr)
        return 2

    print(f"\nscan_identifiers: scanned {scanned} file(s), {total} match(es), "
          f"{len(denylist)} denylist entr(ies).")
    return 1 if total else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
