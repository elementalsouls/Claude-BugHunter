---
name: grill-me
description: "Interrogate an engagement (or a new-skill idea) one question at a time until it is fully specified, before any probe fires. Drives scope, accepted-impact/crown-jewel, auth material, time budget and stop-conditions into a complete scope.md + engagement brief; refuses to exit on a blank required field. Routes to the grill-me skill. Usage: /grill-me [target-or-idea]"
---

# /grill-me

Front door to the `grill-me` skill — pre-engagement intake interrogation.

Two intents, auto-selected from what you pass:

- **engagement-intake** (default) — `/grill-me acme.com` or `/grill-me` with a
  program link. Grills you one question at a time for type/authorization, scope
  rules, accepted-impact or crown-jewel, starting position, auth material, time
  budget, out-of-scope traps, stop-conditions, and deliverable shape. Emits a
  complete `scope.md` + engagement brief, then hands off to recon/`/hunt`.
- **skill-spec** — `/grill-me new skill: <idea>`. Interrogates the gap, trigger
  phrases, in/out boundaries, provenance, acceptance, and placement before any
  `SKILL.md` is written.

Pre-engagement only. Once the hunt loop is running it does not re-open — per
`redteam-mindset`, a mid-loop question is a stall. Run `cbh scope import` and
`recon-scope-triage` first; `/grill-me` grills only the gaps those leave.
