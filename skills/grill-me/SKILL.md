---
name: grill-me
description: "Engagement-intake interrogation — grill the operator one question at a time until the work is fully specified BEFORE any probe fires. Closes the gap where a vague scope or goal burns the engagement on out-of-scope assets and produces N/A submissions. Two intents: engagement-intake (bug-bounty or red-team — drives scope rules, accepted-impact list, crown-jewel/goal, auth material held, time budget, stop-conditions, and known out-of-scope traps into a complete scope.md + engagement brief, refusing to exit while a required field is blank) and skill-spec (interrogate a proposed new skill's trigger, in/out boundaries, provenance, and acceptance criteria before any SKILL.md is written). Pre-engagement only: it sets up the hunt, it does not stall the DO-NOT-STOP loop. Use at the very start of an engagement, before scaffolding or recon, or when an engagement or a skill idea feels underspecified. Hands off to recon/hunt or to skill authoring."
sources: operator_experience, public_research
---

# GRILL-ME — specify the work before you touch the target

A vague engagement is the most expensive failure in both bug bounty and red
team. It does not crash loudly — it quietly burns the window on assets that
were never in scope, and it ends in N/A submissions that wreck your validity
ratio. The fix is not another checklist to skim. It is an interrogator that
asks one question at a time, builds each question on the last answer, and
**refuses to finish while a required field is still blank.**

> **Mechanism (the whole point):**
> - **One question at a time.** Never a wall of questions. Ask, read the
>   answer, ask the next — shaped by what they just said.
> - **Conditioned, not scripted.** "Partner portal in scope?" → yes → "Do you
>   have partner-tier credentials, or only external?" The branches below are a
>   map, not a form.
> - **Completeness gate.** Each intent has a required-field set. You do not
>   emit the deliverable, and you do not hand off, until every required field
>   is filled. A field the operator genuinely cannot answer is recorded as an
>   explicit `UNKNOWN (reason)` — a named gap, never a silent blank.
> - **Stop when, and only when, the gate passes.** Then write the artifact and
>   hand off.

## When this fires

- The very start of an engagement, before `hunt <target>` scaffolding or recon.
- A one-line ask with no spec: "test acme.com", "look at this program", "hunt
  their API".
- A new-skill idea that is not yet sharp enough to author.
- Any moment the scope, the goal, or a skill idea feels underspecified.

## When this does NOT fire (hard boundary)

**Pre-engagement only.** Once the hunt loop is running, `redteam-mindset` is
explicit: a mid-loop `AskUserQuestion` is a *stall*, not a check. grill-me runs
*before* that loop starts — it produces the spec the loop then executes without
interruption. If you are already testing, you are past this skill; do not
re-open it to ask permission. It also never asks for anything it can derive
itself (tech stack from recon, scope rules from a published program page — use
`cbh scope import` first and grill only the gaps that leaves).

---

## Intent 1 — engagement-intake

The deliverable is a complete `scope.md` plus a short **engagement brief**. The
battery below diverges by engagement type, because the goal diverges: a bounty
hunter is paid for a *reportable bug*; a red-teamer is paid for *proven access
and impact*. Ask the type first; it changes almost everything after.

### Question battery (ask in order, branch on answers)

1. **Type & authority.** Bug bounty, or authorized red team? Where is the
   authorization — program page, SOW/RoE, or written client go-ahead? (No
   authorization → stop; nothing else matters.)
2. **Scope rules.** Which hosts / wildcards / IPs / CIDRs are in scope, and
   what is explicitly out? Paste the program page or point at it; `cbh scope
   import` parses it, and `recon-scope-triage` clears namespace-collision noise
   — grill only what those leave ambiguous.
3. **Accepted-impact list (bounty) / objective (red team).** Bounty: what
   impact classes does the program actually pay, and what is listed as out of
   scope or known-issue? Red team: what is the crown jewel — domain admin, a
   named data store, a specific business action? "Winning" must be one sentence.
4. **Starting position.** Black-box, or are credentials / a test account /
   partner-tier access / an assumed-breach foothold provided? What identities
   do you hold, and whose data may you touch?
5. **Auth material & identities.** API keys, cookies, JWTs, test users — which
   are in hand, which must be requested? (Second identity available for
   cross-user / IDOR proof?)
6. **Time budget & cadence.** Engagement window, hours available, and the pace
   the target tolerates (rate limits, WAF, detection sensitivity).
7. **Out-of-scope traps.** Production vs staging, third-party/vendor-managed
   SaaS on corp subdomains, customer/fourth-party data, destructive actions,
   social engineering / phishing / DoS — in or out?
8. **Stop-conditions & escalation.** What forces a pause and a call to the
   client (a confirmed Critical, data exposure, a production-affecting bug)?
   What is the minimum-necessary-extraction line (prove the missing check, do
   not dump the table)?
9. **Deliverable shape.** Platform report (H1/Bugcrowd/Intigriti/Immunefi) or a
   client red-team DOCX? That decides `report-writing` vs `redteam-report-template`.

### Completeness gate (required before exit)

type · authorization · in/out scope rules · accepted-impact OR crown-jewel ·
starting position · auth material held · time budget · stop-conditions ·
deliverable target. Each either answered or marked `UNKNOWN (reason)`.

### Output + handoff

Write/refresh `scope.md` (deterministic rules) and an **engagement brief**
(everything above, one screen). Then hand off: `recon-scope-triage` →
`offensive-osint` / recon → `/hunt`. The DO-NOT-STOP loop owns it from there.

---

## Intent 2 — skill-spec

Before any `SKILL.md` is written, interrogate the idea until its spec is sharp.
A skill lives or dies on its triggering description and its boundaries; this
intent catches the under-specification that otherwise surfaces as a weak
trigger or a late `lint_skills` warning.

### Question battery

1. **Gap.** What does the bundle not do today that it should? Prove the gap —
   grep the repo, name the closest existing skill and why it does not cover it.
2. **Trigger.** In the operator's own words, what situation should auto-load
   this skill? (Becomes the `description` trigger phrases.)
3. **In/out boundaries.** What does it own, and what does it explicitly NOT own
   (which neighbouring skill owns that instead)? Overlap is the top cause of
   mis-triggering.
4. **Provenance.** Where does the content come from — disclosed reports,
   operator experience, public research, a vendor matrix? (Becomes `sources`;
   a `hunt-*` skill also needs a `report_count`.)
5. **Acceptance.** What must a reader be able to DO after loading it, and what
   is the false-positive discipline / validation gate?
6. **Placement.** `hunt-*` or methodology/recon/reporting? Which
   `gen_skill_catalog.py` group? Does it need a slash command?

### Completeness gate

gap (evidenced) · trigger phrases · in/out boundaries · provenance · acceptance
criteria · placement. Then hand the spec to the skill-authoring flow.

---

## Red team vs bug bounty — why the questions diverge

| Axis | Bug bounty | Red team |
|---|---|---|
| Goal | a reportable, in-scope, paid bug | proven access + impact to a crown jewel |
| Scope | program's published scope + accepted-impact list | SOW/RoE; assume-breach and sister-brand pivots often in |
| "Done" | valid finding passes the 7-Question Gate | objective reached, or window expired with coverage proven |
| Class focus | what the program pays; skip known-issues | access-yielding classes; skip WAPT-class noise (see redteam-mindset #3) |
| Deliverable | platform report | client DOCX (redteam-report-template) |

Grill for the column that matches. Asking a bounty hunter for a "crown jewel"
or a red-teamer for an "accepted-impact list" is the wrong form.

## Anti-patterns to refuse

- **A wall of questions.** One at a time, or the operator pattern-matches and
  skims. The friction is the feature.
- **Exiting with a blank.** A silent blank becomes a mid-engagement surprise.
  Fill it or name it `UNKNOWN (reason)`.
- **Asking what recon answers.** Derive tech stack, live hosts, and parsed
  scope first; grill only the real gaps.
- **Re-opening mid-hunt.** This is setup. Once the loop runs, it runs.

## Related skills

- **`recon-scope-triage`** — run it on the parsed scope before grilling, so you
  interrogate only genuine ambiguity, not namespace-collision noise.
- **`redteam-mindset`** — the engagement brief feeds its pre-engagement
  checklist and its DO-NOT-STOP loop; grill-me is the driver that checklist lacked.
- **`bug-bounty` / `bb-methodology`** — the workflow the brief hands off into.
- **`triage-validation`** — the accepted-impact answers here prevent the N/A
  submissions its 7-Question Gate otherwise catches late.
- **`redteam-report-template` / `report-writing`** — the deliverable-shape
  answer routes to the right one.
