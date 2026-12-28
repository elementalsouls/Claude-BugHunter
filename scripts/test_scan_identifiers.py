#!/usr/bin/env python3
"""Self-check for scan_identifiers.py. Stdlib and local Git only. No network.

Run: python3 scripts/test_scan_identifiers.py   (exit 0 = pass)

Loads the scanner as a module, points its denylist path at a temp dir, and
asserts the three behaviors that matter:
  1. a planted identifier is caught  -> main() returns 1
  2. a clean file is not caught       -> main() returns 0
  3. an empty/missing denylist fails CLOSED -> main() returns 2
"""
from contextlib import redirect_stderr, redirect_stdout
import hashlib
import importlib.util
from io import StringIO
import os
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))


def load_module():
    spec = importlib.util.spec_from_file_location(
        "scan_identifiers", os.path.join(HERE, "scan_identifiers.py"))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def main():
    mod = load_module()
    with tempfile.TemporaryDirectory() as tmp:
        scripts = os.path.join(tmp, "scripts")
        os.makedirs(scripts)
        mod.SCRIPTS_DIR = scripts            # redirect denylist lookup
        mod.REPO = tmp
        deny = os.path.join(scripts, ".identifier-denylist.sha256")

        # Denylist with the hash of a fake identifier "acmecorp".
        banned = hashlib.sha256("acmecorp".encode()).hexdigest()
        with open(deny, "w") as fh:
            fh.write("# test denylist\n" + banned + "\n")

        leak = os.path.join(tmp, "leak.md")
        with open(leak, "w") as fh:
            fh.write("The target was AcmeCorp Ltd, an internal engagement.\n")
        clean = os.path.join(tmp, "clean.md")
        with open(clean, "w") as fh:
            fh.write("Generic methodology, no client names here.\n")

        # 1. planted identifier caught
        assert mod.main([leak]) == 1, "expected hit (exit 1) on planted identifier"
        # 2. clean file passes
        assert mod.main([clean]) == 0, "expected clean (exit 0) on benign file"

        missing = os.path.join(tmp, "missing.md")
        for path in (scripts, missing):
            err = StringIO()
            with redirect_stderr(err):
                rc = mod.main([path])
            assert rc == 2, "expected a read failure for an unscannable explicit path"
            assert os.path.basename(path) in err.getvalue(), "error must identify the path"

        # The staged snapshot can differ from the current working tree.
        subprocess.run(["git", "init", "-q", tmp], check=True)
        subprocess.run(["git", "-C", tmp, "add", "--", leak], check=True)

        os.remove(leak)
        out = StringIO()
        with redirect_stdout(out):
            rc = mod.main([])
        assert rc == 0, "working-tree scan should tolerate unstaged deletions"
        assert "scanned 0 file(s)" in out.getvalue(), "missing paths are not scanned"
        os.mkdir(leak)
        with redirect_stderr(StringIO()):
            assert mod.main([]) == 2, "working-tree read errors must fail the scan"
        os.rmdir(leak)
        with open(leak, "w", encoding="utf-8") as fh:
            fh.write("Working copy is clean.\n")
        assert mod.main([]) == 0, "working-tree scan should see the clean file"
        assert mod.main(["--staged"]) == 1, "staged scan must detect the staged identifier"

        subprocess.run(["git", "-C", tmp, "add", "--", leak], check=True)
        with open(leak, "w", encoding="utf-8") as fh:
            fh.write("AcmeCorp only in the working copy.\n")
        assert mod.main(["--staged"]) == 0, "unstaged identifiers must not block a clean commit"

        # 3. case-insensitive: "ACMECORP" also caught
        loud = os.path.join(tmp, "loud.md")
        with open(loud, "w") as fh:
            fh.write("ACMECORP everywhere\n")
        assert mod.main([loud]) == 1, "expected case-insensitive hit"

        # Test default tracked-path discovery; Git quotes non-ASCII by default.
        unicode_leak = os.path.join(tmp, "notes-café.md")
        with open(unicode_leak, "w", encoding="utf-8") as fh:
            fh.write("An AcmeCorp synthetic fixture.\n")
        subprocess.run(["git", "init", "-q", tmp], check=True)
        subprocess.run(["git", "-C", tmp, "config", "core.quotePath", "true"], check=True)
        subprocess.run(["git", "-C", tmp, "add", "--", unicode_leak], check=True)
        assert mod.main([]) == 1, "expected tracked scan to inspect Unicode filename"

        # 3b. a .local entry is tokenized the SAME way the scanner shingles text, so
        # an entry with punctuation matches where it appears (#267). Restore deny.
        with open(deny, "w") as fh:
            fh.write("# test denylist\n" + banned + "\n")
        local = os.path.join(scripts, ".identifier-denylist.local")
        with open(local, "w", encoding="utf-8") as fh:
            fh.write("Example-Corp\nexample.io\n")
        hyphen = os.path.join(tmp, "hyphen.md")
        with open(hyphen, "w") as fh:
            fh.write("Engagement for Example-Corp (prod)\n")
        assert mod.main([hyphen]) == 1, "hyphenated .local entry must be caught (#267)"
        dotted = os.path.join(tmp, "dotted.md")
        with open(dotted, "w") as fh:
            fh.write("see example.io/admin for the panel\n")
        assert mod.main([dotted]) == 1, "dotted .local entry must be caught (#267)"

        # 3c. a 3+ word .local entry can never match as a unit (scanner emits only
        # 1- and 2-word shingles) -> fail CLOSED, don't silently pass.
        with open(local, "w", encoding="utf-8") as fh:
            fh.write("Big Example Bank\n")
        err3 = io.StringIO() if (io := __import__("io")) else None
        import contextlib as _ctx
        try:
            with _ctx.redirect_stderr(err3):
                rc3 = mod.main([clean])
        except SystemExit as e:
            rc3 = e.code
        assert rc3 == 2, "a 3+ word .local entry must FAIL CLOSED (#267)"
        os.remove(local)

        # 3d. concatenated/spaced symmetry (#340): a two-word name leaks both as
        # "acme corp" and as a single token "acmecorp" (hostname/subdomain/package).
        with open(deny, "w") as fh:
            fh.write("# test denylist\n" + banned + "\n")   # hash of "acmecorp"
        spaced = os.path.join(tmp, "spaced.md")
        with open(spaced, "w") as fh:
            fh.write("The acme corp staging box answered on 8080\n")
        assert mod.main([spaced]) == 1, "spaced form of a concatenated name must be caught (#340)"
        with open(local, "w", encoding="utf-8") as fh:
            fh.write("Acme Corp\n")
        concat = os.path.join(tmp, "concat.md")
        with open(concat, "w") as fh:
            fh.write("recon turned up acmecorp.example.com in the ASN\n")
        assert mod.main([concat]) == 1, "concatenated two-word name must be caught (#340)"
        os.remove(local)

        # 3e. a two-word name wrapped across a line break is still the name:
        # prose wraps at ~80 cols, so "acme\ncorp" must hit like "acme corp"
        # (lint_skills shingles the whole file and already catches this form).
        wrapped = os.path.join(tmp, "wrapped.md")
        with open(wrapped, "w") as fh:
            fh.write("The staging box belonged to acme\ncorp internal tooling.\n")
        assert mod.main([wrapped]) == 1, "line-wrapped two-word name must be caught"
        with open(deny, "w") as fh:
            fh.write(hashlib.sha256("acme corp".encode()).hexdigest() + "\n")
        assert mod.main([wrapped]) == 1, "wrapped spaced-hash name must be caught"
        unwrapped_clean = os.path.join(tmp, "wrapped-clean.md")
        with open(unwrapped_clean, "w") as fh:
            fh.write("The staging box belonged to acme\nwidget internal tooling.\n")
        assert mod.main([unwrapped_clean]) == 0, "wrapped non-name must stay clean"

        # 4. fail-closed on empty denylist
        with open(deny, "w") as fh:
            fh.write("# comments only, no hashes\n")
        assert mod.main([clean]) == 2, "expected FAIL-CLOSED (exit 2) on empty denylist"
        # 5. fail-closed on missing denylist
        os.remove(deny)
        assert mod.main([clean]) == 2, "expected FAIL-CLOSED (exit 2) on missing denylist"

        # 6. a malformed denylist entry fails CLOSED (exit 2), names the line, not its content
        import io
        import contextlib
        bad_token = "not-a-sha256-hash"
        with open(deny, "w") as fh:
            fh.write("# header\n" + banned + "\n" + bad_token + "\n")
        err = io.StringIO()
        try:
            with contextlib.redirect_stderr(err):
                rc = mod.main([clean])
        except SystemExit as e:
            rc = e.code
        assert rc == 2, "expected FAIL-CLOSED (exit 2) on malformed denylist entry"
        assert ":3" in err.getvalue(), "error must point to the offending line (3)"
        assert bad_token not in err.getvalue(), "must not print the offending content"

    print("PASS: scan_identifiers self-check (catch, clean, case-insensitive, fail-closed)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
