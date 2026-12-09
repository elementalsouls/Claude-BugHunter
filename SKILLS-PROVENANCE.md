# Skill provenance

`skills/` contains two groups of content.

## 1. Original Claude-BugHunter skills

The 85 skills that predate the 2026-12 import are original work, licensed under
the MIT License (code) and CC BY 4.0 (skill content) — see `LICENSE`,
`LICENSE-CONTENT`, and `docs/credits.md`.

## 2. Imported Phenom.ai skill library (391 skills)

The remaining skills were imported from Phenom.ai's vendored skill library,
which combines:

- **Strix** — <https://github.com/usestrix/strix> at commit
  `06015506625a78b981ae0b34be40239fc1b389be`, Apache License 2.0,
  Copyright 2025 OmniSecure Inc. Full license text:
  [`LICENSES/Apache-2.0.txt`](LICENSES/Apache-2.0.txt).
- **ARTEX**, **claude-red**, and custom Phenom.ai skill content.

### Modifications made during the import

- converted from Phenom.ai's JSON catalog into
  `skills/<slug>/SKILL.md` with YAML frontmatter (`name`, `description`,
  `category`, `sources`);
- skill names normalised to `^[a-z0-9-]+$`;
- bodies longer than 450 lines split into `references/part-N.md`, with a
  continuation note in `SKILL.md`;
- control characters stripped, descriptions normalised;
- one name (`offensive-osint`) skipped because the repository already ships
  its own curated version;
- `custom/carl-doctrina` excluded: it contained a personal environment dump with
  credential values, which must never be published.

Imported skills remain under their upstream licenses and are **not** relicensed
under CC BY 4.0. Where an upstream file carried its own notice, it is preserved.
