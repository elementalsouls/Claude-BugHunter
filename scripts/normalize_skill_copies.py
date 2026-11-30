#!/usr/bin/env python3
"""Normalize this bundle's Codex skill copies; never edit unrelated skills."""
import json
import re
import sys
from pathlib import Path

LIMIT = 1024


def normalize(raw, strip_extra):
    lines = raw.split("\n")
    if not lines or lines[0] != "---":
        return raw
    try:
        end = lines.index("---", 1)
    except ValueError:
        return raw

    result = []
    for i, line in enumerate(lines):
        if 0 < i < end:
            if strip_extra and re.match(r"^(sources|report_count|curation):", line):
                continue
            match = re.match(r"^description:[ \t]*(.*)$", line)
            if match:
                value = match.group(1)
                if len(value) >= 2 and value[0] == value[-1] == '"':
                    try:
                        value = json.loads(value)
                    except ValueError:
                        value = value[1:-1]
                elif len(value) >= 2 and value[0] == value[-1] == "'":
                    value = value[1:-1].replace("''", "'")
                if len(value) > LIMIT:
                    cut = value[:LIMIT - 1]
                    if len(value) > LIMIT and " " in cut:
                        cut = cut.rsplit(" ", 1)[0]
                    cut = cut.rstrip(" ,;:-")
                    # JSON double-quoted strings are valid YAML quoted scalars.
                    line = "description: " + json.dumps(cut + "\u2026", ensure_ascii=False)
        result.append(line)
    return "\n".join(result)


def main(argv=None):
    args = sys.argv[1:] if argv is None else argv
    root, strip_extra, source = Path(args[0]), args[1] == "1", Path(args[2])
    for skill in sorted(source.iterdir()):
        if not skill.is_dir() or not (skill / "SKILL.md").is_file():
            continue
        folder = root / skill.name
        path = folder / "SKILL.md"
        if folder.is_symlink() or path.is_symlink() or not path.is_file():
            continue
        raw = path.read_text(encoding="utf-8")
        updated = normalize(raw, strip_extra)
        if updated != raw:
            path.write_text(updated, encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main())
