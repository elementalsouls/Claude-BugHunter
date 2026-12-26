#!/usr/bin/env python3
"""
check_doc_counts.py — verify skill/command counts in docs match what's on disk.

The bundle's skill/command counts have grown several times (skills: 51 -> 71 ->
82; hunt-* skills: 24 -> 48 -> 57) and each time, at least one doc's hardcoded
number didn't get updated along with the rest (see the 71/48/24 stale-count
fixes). This script computes the real counts from skills/ and commands/ on
disk, then checks every doc location that asserts one of those numbers in
prose, plus two places where a count is derived by summing a table/section
breakdown.

It deliberately does NOT try to reconcile every document's bespoke
sub-categorization (e.g. docs/architecture.md's narrower "enterprise-platform"
grouping vs. docs/skills.md's generated one) — only the three ground-truth
totals: all skills, hunt-* skills, and slash commands.

If a doc's wording changes, update CHECKS to match — a "pattern not found"
error is a prompt to update this script, not necessarily a doc bug.

Exit code 0 = all counts match, 1 = at least one mismatch.
Stdlib only — no pip install needed in CI.

Usage:
    python3 scripts/check_doc_counts.py
"""
import hashlib
import os
import re
import sys

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SKILLS_DIR = os.path.join(REPO, "skills")
COMMANDS_DIR = os.path.join(REPO, "commands")

# The banner rasters (PNG/JPG) are rendered from banner-v2.svg but carry the
# counts as pixels, so the text checks above cannot read them. A count bump edits
# the SVG; GitHub's social/app preview uses the raster, which then silently shows
# the old number. The sidecar hash records which SVG the rasters were rendered
# from; scripts/render_banner.py re-renders them and rewrites it.
BANNER_SVG = "assets/banner-v2.svg"
BANNER_RASTERS = ("assets/banner-v2.png", "assets/banner-v2.jpg")
BANNER_SIDECAR = "assets/banner-v2.svg.sha256"


def count_skills():
    total = 0
    hunt = 0
    for d in sorted(os.listdir(SKILLS_DIR)):
        if os.path.isfile(os.path.join(SKILLS_DIR, d, "SKILL.md")):
            total += 1
            if d.startswith("hunt-"):
                hunt += 1
    return total, hunt


def count_commands():
    return len([f for f in os.listdir(COMMANDS_DIR) if f.endswith(".md")])


def read(path):
    with open(os.path.join(REPO, path), encoding="utf-8") as fh:
        return fh.read()


# (file, regex with one capture group per checked number, key or tuple of keys
# into the `actual` dict, human label for error messages)
CHECKS = [
    ("README.md", r"\*\*(\d+) skills\*\* · \d+ slash commands", "total", "hero line skill count"),
    ("README.md", r"skills\*\* · (\d+) slash commands ·", "commands", "hero line command count"),
    ("README.md", r"\| (\d+) skills \+ (\d+) slash commands \|", ("total", "commands"), "install-path comparison table"),
    ("README.md", r"\*\*(\d+) skills\*\*, auto-loaded", "total", "'What's inside' intro"),
    ("README.md", r"(\d+) `hunt-\*` skills curated from", "hunt", "'Hunt webapps' bullet"),
    ("README.md", r"Also ships \*\*(\d+) slash commands\*\*", "commands", "documentation table footer"),
    ("README.md", r"\(8 of (\d+) skills \+ (\d+) slash commands\)", ("total", "commands"), "vendored-foundation credit"),
    ("README.md", r"All (\d+) skills \+ (\d+) commands load namespaced", ("total", "commands"), "plugin-install note"),
    ("SECURITY.md", r"installing (\d+) `SKILL\.md` files", "total", "supply-chain-trust intro"),
    ("USAGE.md", r"the (\d+)-skill Claude-BugHunter bundle", "total", "doc intro"),
    ("USAGE.md", r"collection of (\d+) markdown files", "total", "plain-English bundle intro"),
    ("USAGE.md", r"read all (\d+) skills", "total", "what-you-don't-need list"),
    ("USAGE.md", r"## 2\. Skill inventory \((\d+) skills total\)", "total", "skill-inventory heading"),
    ("USAGE.md", r"copies (\d+) skills \+ (\d+) commands into Claude Code", ("total", "commands"), "quickstart code block"),
    ("USAGE.md", r"(\d+) `hunt-\*` skills \+ \d+ enterprise-platform skills", "hunt", "phase-3 architecture table row"),
    ("USAGE.md", r"### Hunt — (\d+) per-class web skills", "hunt", "skill-inventory section header"),
    ("USAGE.md", r"installs all (\d+) skills, (\d+) commands", ("total", "commands"), "setup-for-someone-new summary"),
    ("INSTALL.md", r"All (\d+) skills →", "total", "what-gets-installed list"),
    ("docs/skills.md", r"All \*\*(\d+) skills\*\* in the bundle", "total", "catalog intro"),
    ("docs/skills.md", r"## Hunt — web app vuln classes \((\d+)\)", "hunt", "catalog Hunt section header"),
    ("docs/credits.md", r"\| \*\*Total\*\* \| (\d+) skills \+ (\d+) commands \|", ("total", "commands"), "credits breakdown total row"),
    ("docs/credits.md", r"copies all (\d+) skills, (\d+) commands", ("total", "commands"), "credits packaging bullet"),
    ("docs/architecture.md", r"(\d+) skills mapped to 6 phases", "total", "doc intro"),
    ("docs/architecture.md", r"a (\d+)-skill `hunt-\*` sub-stack", "hunt", "doc intro"),
    ("docs/architecture.md", r"The same (\d+) skills, regrouped", "total", "capability-stack intro"),
    ("docs/architecture.md", r"Of (\d+) skills: \d+ original", "total", "source-breakdown sentence"),
    ("docs/architecture.md", r"### Per-class hunt skills \((\d+)\)", "hunt", "per-class hunt list header"),
    ("docs/architecture.md", r"\*\*(\d+) `hunt-\*` skills\*\* \| original \+ community", "hunt", "phase-3 detail table"),
    # --- plugin manifests, banner, and the Pages site: these assert the counts too,
    #     and used to drift silently because nothing checked them (banner COMMANDS
    #     stat was stale at 15 while the rest said 16). Added so a count bump that
    #     misses any of them fails CI instead of becoming a bug report. ---
    (".claude-plugin/marketplace.json", r'"(\d+)-skill bug-hunting', "total", "marketplace.json description skill count"),
    (".claude-plugin/marketplace.json", r"(\d+) hunt-\* web/vuln-class", "hunt", "marketplace.json hunt count"),
    (".claude-plugin/marketplace.json", r"(\d+) slash commands", "commands", "marketplace.json command count"),
    (".claude-plugin/plugin.json", r'"(\d+)-skill bug-hunting', "total", "plugin.json description skill count"),
    (".claude-plugin/plugin.json", r"(\d+) hunt-\* web/vuln-class", "hunt", "plugin.json hunt count"),
    (".claude-plugin/plugin.json", r"(\d+) slash commands included", "commands", "plugin.json command count"),
    ("docs/_config.yml", r"operator\. (\d+) skills,", "total", "_config.yml site-description skill count"),
    ("docs/index.md", r"\*\*(\d+) skills\*\* across recon", "total", "docs/index.md intro skill count"),
    ("docs/index.md", r"across recon, (\d+) web-app vuln-class", "hunt", "docs/index.md hunt count"),
    ("docs/multi-harness.md", r"The (\d+) skills are plain", "total", "multi-harness.md intro skill count"),
    ("docs/multi-harness.md", r"The \*\*(\d+) skills\*\* \(payloads", "total", "multi-harness.md port-note skill count"),
    ("docs/multi-harness.md", r"all (\d+) skills still work", "total", "multi-harness.md caveat skill count"),
    ("assets/banner-v2.svg", r">(\d+) Agent Skills for bug hunting", "total", "banner subtitle skill count"),
    ("assets/banner-v2.svg", r'x="147"[^>]*class="red">(\d+)</text>', "total", "banner SKILLS stat"),
    ("assets/banner-v2.svg", r'x="440"[^>]*class="red">(\d+)</text>', "commands", "banner COMMANDS stat"),
    ("assets/banner-v2.svg", r'x="733"[^>]*class="red">(\d+)</text>', "hunt", "banner HUNT MODULES stat"),
    ("assets/banner-v2.svg", r"# (\d+) skills across", "total", "banner terminal skill count"),
    # The architecture diagrams (README/docs copies) sat at 82 skills / 57 hunt-* through
    # two count bumps because nothing checked them.
    *[(f"{d}/architecture-overview.svg", pattern, key, f"{d} architecture-overview {label}")
      for d in ("assets", "docs/assets")
      for pattern, key, label in (
          (r"with (\d+) skills mapped to phases", "total", "desc skill count"),
          (r"Claude-BugHunter — (\d+) skills, 6-phase workflow", "total", "title skill count"),
          (r">(\d+) hunt-\* skills<", "hunt", "hunt column count"))],
    *[(f"{d}/capability-map.svg", pattern, "total", f"{d} capability-map {label}")
      for d in ("assets", "docs/assets")
      for pattern, label in (
          (r"3-layer architecture with (\d+) skills", "aria-label skill count"),
          (r"· (\d+) SKILLS · 3 LAYERS", "header skill count"))],
    ("docs/_layouts/home.html", r"operator\. (\d+) skills,", "total", "home.html meta skill count"),
    ("docs/_layouts/home.html", r"Browse (\d+) skills", "total", "home.html browse-button skill count"),
    ("docs/_layouts/home.html", r'data-to="(\d+)">(\d+)</div><div class="l">Skills</div>', ("total", "total"), "home.html count-up Skills tile"),
    ("docs/_layouts/home.html", r'data-to="(\d+)">(\d+)</div><div class="l">Hunt modules</div>', ("hunt", "hunt"), "home.html count-up Hunt-modules tile"),
    ("docs/_layouts/home.html", r'data-to="(\d+)">(\d+)</div><div class="l">Slash commands</div>', ("commands", "commands"), "home.html count-up Slash-commands tile"),
    ("docs/_layouts/home.html", r'<p class="sub">(\d+) skills auto-loading', "total", "home.html closing skill count"),
    ("docs/_layouts/home.html", r"<h3>(\d+) vuln-class skills</h3>", "hunt", "home.html web capability card hunt count"),
]


def check_assertions(actual):
    errors = []
    for file, pattern, key, label in CHECKS:
        text = read(file)
        m = re.search(pattern, text)
        if not m:
            errors.append(
                f"{file}: pattern not found for '{label}' ({pattern}) — "
                f"doc wording changed, update scripts/check_doc_counts.py"
            )
            continue
        keys = key if isinstance(key, tuple) else (key,)
        for i, k in enumerate(keys):
            got = int(m.group(i + 1))
            want = actual[k]
            if got != want:
                errors.append(f"{file}: '{label}' says {got} but actual {k} count is {want}")
    return errors


def check_readme_table_sum(errors, actual):
    """README's 'What's inside' category table must sum to the total skill count."""
    text = read("README.md")
    m = re.search(r"\| Category \| # \| Examples \|\n\|[-| ]+\n((?:\|.*\n)+)", text)
    if not m:
        errors.append("README.md: could not locate 'What's inside' category table to sum")
        return
    total = 0
    for row in m.group(1).strip("\n").split("\n"):
        cells = [c.strip() for c in row.strip("|").split("|")]
        if len(cells) >= 2 and cells[1].isdigit():
            total += int(cells[1])
    if total != actual["total"]:
        errors.append(f"README.md: 'What's inside' category table sums to {total}, actual total is {actual['total']}")


def check_catalog_section_sum(errors, actual):
    """docs/skills.md's generated section headers ('## Name (N)') must sum to the total."""
    text = read("docs/skills.md")
    counts = [int(n) for n in re.findall(r"^## .+\((\d+)\)\s*$", text, re.MULTILINE)]
    total = sum(counts)
    if total != actual["total"]:
        errors.append(f"docs/skills.md: section headers sum to {total}, actual total is {actual['total']}")


def check_banner_rasters(errors):
    """The PNG/JPG banners are rendered from banner-v2.svg; the count checks only
    read the SVG's text. Enforce that the rasters were re-rendered after the last
    SVG change, by comparing the sidecar hash to the current SVG hash. This is why
    a count bump cannot land with a stale banner preview (it happened once)."""
    svg_path = os.path.join(REPO, BANNER_SVG)
    if not os.path.exists(svg_path):
        return
    for r in BANNER_RASTERS:
        if not os.path.exists(os.path.join(REPO, r)):
            errors.append(f"{r}: banner raster missing — run `python3 scripts/render_banner.py`")
    sidecar = os.path.join(REPO, BANNER_SIDECAR)
    if not os.path.exists(sidecar):
        errors.append(f"{BANNER_SIDECAR}: missing — run `python3 scripts/render_banner.py` "
                      "to render the rasters and record the SVG hash")
        return
    with open(svg_path, "rb") as f:
        current = hashlib.sha256(f.read()).hexdigest()
    with open(sidecar, encoding="utf-8") as f:
        parts = f.read().split()
    stored = parts[0] if parts else ""
    if stored != current:
        errors.append(
            f"banner rasters are stale: {BANNER_SVG} changed since the PNG/JPG were rendered "
            f"(sidecar {stored[:12]}… != svg {current[:12]}…) — run `python3 scripts/render_banner.py`"
        )


def main():
    total, hunt = count_skills()
    commands = count_commands()
    actual = {"total": total, "hunt": hunt, "commands": commands}

    errors = check_assertions(actual)
    check_readme_table_sum(errors, actual)
    check_catalog_section_sum(errors, actual)
    check_banner_rasters(errors)

    for e in errors:
        print(f"::error:: {e}" if os.environ.get("GITHUB_ACTIONS") else f"ERROR {e}")

    print(f"\nGround truth: {total} skills ({hunt} hunt-*), {commands} slash commands.")
    print(f"Checked {len(CHECKS)} doc assertions + 2 structural sums + banner raster freshness: "
          f"{len(errors)} error(s).")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
