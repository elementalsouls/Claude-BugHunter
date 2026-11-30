#!/usr/bin/env bash
# #282: install.sh --uninstall must skip a manifest entry that would escape
# ~/.claude (`../precious`) and remove only safe skills/commands/scripts entries.
set -u
REPO="$(cd "$(dirname "$0")/.." && pwd)"
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
export HOME="$T"
mkdir -p "$T/.claude/.skill-manifests" "$T/.claude/skills/good"
printf 'secret\n' > "$T/precious"          # lives OUTSIDE ~/.claude
printf '../../precious\nskills/good' > "$T/.claude/.skill-manifests/claude-bughunter.txt"

out="$(bash "$REPO/scripts/install.sh" --uninstall 2>&1)"
fail=0
if [ ! -f "$T/precious" ]; then echo "FAIL: ../../precious was deleted"; fail=1; fi
echo "$out" | grep -q "skipping unsafe manifest entry" || { echo "FAIL: no skip message"; fail=1; }
if [ -d "$T/.claude/skills/good" ]; then echo "FAIL: safe entry not removed"; fail=1; fi
[ "$fail" = 0 ] && echo "PASS: uninstall skips unsafe entries and reads an unterminated final line"
exit "$fail"
