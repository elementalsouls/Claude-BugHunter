"""Read the small frontmatter subset used by skill descriptions.

This is not a general YAML parser. Keep extraction inside the opening and
closing delimiters so Markdown examples cannot become skill metadata.
"""
import re
from typing import Optional


def frontmatter_text(raw: str) -> Optional[str]:
    lines = raw.splitlines()
    if not lines or lines[0].rstrip(" \t") != "---":
        return None
    for i, line in enumerate(lines[1:], 1):
        if line.rstrip(" \t") == "---":
            return "\n".join(lines[1:i])
    return None


_DESCRIPTION = re.compile(r"^description:[ \t]*([^\n]*(?:\n[ \t]+[^\n]*)*)", re.M)


def skill_description(raw: str) -> Optional[str]:
    """Extract a top-level description, or None for absent/empty metadata."""
    frontmatter = frontmatter_text(raw)
    if frontmatter is None:
        return None
    matches = list(_DESCRIPTION.finditer(frontmatter))
    if len(matches) != 1:
        return None
    value = matches[0].group(1).strip()
    if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
        value = value[1:-1].strip()
    return value or None
