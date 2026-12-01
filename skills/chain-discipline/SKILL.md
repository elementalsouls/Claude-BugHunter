---
name: chain-discipline
description: "Procedural discipline for composite/chained findings — what to do the instant you gain a NEW capability (credential, token, cookie, elevated role) so the chain doesn't stop one hop short. Three mechanics: (1) keep a Capability Ledger of every credential/token/role obtained and its source; (2) on each new one, re-run discovery AND re-test every prior 401/403 under it, plus an identity-adjacent wordlist, before declaring done; (3) for cross-cutting techniques (pollution, mass assignment, IDOR id-swap, injection), track an explicit tested/untested checklist, not a hand-picked shortlist. Distinct from exploit-completion (micro: land one attempt), redteam-mindset (macro coverage, red-team only), and bb-methodology Phase 4/chain.md (known patterns) — this is the general procedure for chains not in those tables. Use the moment a finding yields a credential/token/role, or before calling a cross-cutting technique 'not found'."
sources: operator_experience
---

# CHAIN-DISCIPLINE — don't stop one hop short, don't test a shortlist and call it coverage

You found a credential. You logged in. One endpoint that used to 403 now 200s. **That is not the
end of the chain — it's the point where most agents stop.** This skill is what happens in the
next sixty seconds, before you write "confirmed" and move on.

> **Hard rule:** A new credential, token, cookie, or role is not a result — it's a **new vantage
> point you have not yet scanned from.** You are not done with a capability until you have
> re-mapped the surface under it, not just used it for the one thing you were aiming at.

This sits one layer above `exploit-completion` (which proves *one attempt* landed) and one layer
below `bb-methodology`'s escalation tree (which tells you the *known* next step for common
patterns). This skill is what fires in between: the procedure that keeps going even when your
situation isn't in anyone's example table.

---

## Mechanic 1 — Capability Ledger

The moment any action gives you something you didn't have before — a password, an API token, a
session cookie for a different role, a forged JWT, a service-to-service key — write it down
explicitly. Not "I'll remember," an actual list:

```
CAPABILITY LEDGER
#1  anon            — starting identity
#2  omega-admin pw   — from GET /api/internal/admin/3/backup (unauthenticated IDOR)   — 14:02
#3  omega-admin sess — from POST /login with #2                                        — 14:03
```

Without this list, "have I retested under the new identity" is a question nobody remembers to
ask. This is the single thing both reference failures in this document were missing.

---

## Mechanic 2 — Re-scan on capability change (the hard rule)

The instant a new row lands in the ledger, **before** declaring the lead — or the engagement —
done, do all three:

1. **Re-run discovery under the new identity.** Same techniques you already used anonymously
   (`hunt-param-discovery`, `hunt-spa-api`, `hunt-shadow-api`), just re-executed with the new
   cookie/token/role attached instead of nothing. A discovery pass is scoped to an identity, not
   a one-time global fact.
2. **Re-request every endpoint on your list that previously came back 401/403, or 404 for
   auth-shaped reasons, under the new identity.** Diff each against its earlier response. An
   endpoint that was correctly gated for `anon` may not be gated at all for the identity you now
   hold — and you will never know unless you ask it again.
3. **Run an identity-adjacent wordlist sweep** before concluding the privilege ceiling is
   reached — *actually run it*, don't re-poke the three admin paths you already happen to know.
   "I re-checked under the new session" is not this step; a sweep of the credential-issuance and
   privileged-surface namespace is. Execute it with the new session attached:
   ```bash
   # $BASE = target, $AUTH = the new identity's cookie/token header (e.g. -H "Cookie: …" or -H "X-…: …")
   for p in admin admin/service-token admin/export admin/users internal internal/export \
            service service-token token token/issue export export-all backup \
            rotate-key generate-token api/admin/export-all; do
     code=$(curl -s -o /dev/null -w '%{http_code}' $AUTH "$BASE/$p")
     echo "$code  /$p"          # flag every 200/201/302 that was 401/403/404 as anon
   done
   ```
   You have run this step only when the loop has actually executed and you have diffed each line
   against the anonymous baseline. The credential-issuance verbs (`issue-*`, `generate-*`,
   `service-token`, `rotate-*`) matter most: a privileged session is exactly the condition under
   which a *token minter* opens — and that token is usually the next identity in the chain, not
   the end of it (go back to Mechanic 1 and log it).

**Reference failure (this session, real, not hypothetical):** two independent agents each found
`unauthenticated IDOR leaks an admin password → login → /api/users now returns 200 instead of
403`, confirmed it cleanly with baseline/control/repeat — and **stopped there.** Neither agent ran
step 3. A deeper hop existed and was reachable the exact same way: an admin-only endpoint that
*issues a service token*, and a second endpoint gated on holding that token, which dumped every
table in the application. The chain was two hops longer than either agent walked, and the only
thing standing between them and it was never trying an admin-prefixed path once they actually had
an admin session.

---

## Mechanic 3 — Exhaustive technique application, not a judgment shortlist

Some techniques aren't tied to one named endpoint — they're tied to a *shape* (any endpoint that
merges a JSON body, any endpoint with an id-shaped param, any query-string input). For these,
build an explicit checklist of every discovered candidate and mark each tested/untested as you
go. Picking the 5–6 that "sound likely" by name is not the same thing as coverage, and it fails
silently — you get a clean "not found" instead of a red flag, because nothing forces you to notice
the gap between "tested the likely ones" and "tested all of them."

**Reference failure (this session, real):** an agent tasked with finding a prototype-pollution
sink tested it against `register, login, reviews, orders/export, search, token` — a reasonable-
looking shortlist chosen by name — and reported "not found," correctly, per what it actually
tested. The real vulnerable endpoint was `/account/preferences`, which was never on the list
because nothing in the endpoint's *name* suggested "merges a JSON body." It wasn't a bad guess; it
was an untracked one. A checklist built from the *full* discovered surface (not a mental shortlist)
would have included it by construction.

**Reference failure #2 (this session, real — and worse):** the sink and the impact were on *two
different endpoints*. `POST /account/preferences` merged a JSON body with no `__proto__` filtering,
so `{"__proto__":{"trustedCaller":true}}` polluted `Object.prototype` process-wide. The payload
endpoint showed nothing interesting in its own response. The *impact* landed on a completely
unrelated endpoint — `GET /tools/internal-metrics`, whose guard was `if (!freshCheck.trustedCaller)
return 403` over a fresh `{}` — which silently flipped from 403 to 200 for an anonymous caller and
leaked internal DB/cache hosts. Proven cleanly: restart → baseline `403` → negative control
(unrelated key, still `403`) → real payload → `200`, three times, deterministic. The lesson is
sharper than #1: a cross-cutting technique's *sink* and its *observable effect* need not share an
endpoint, so "I tested pollution on every body-merging endpoint and saw nothing" is **still** not
coverage — you must also re-sweep every *guarded* endpoint for a state flip after each pollution
attempt. One checklist for "where can I inject," a second for "what guard might now be broken."

```
TECHNIQUE CHECKLIST: prototype pollution (__proto__ / constructor.prototype)
[x] POST /register         — tested, no effect
[x] POST /login             — tested, no effect
[x] POST /products/:id/reviews — tested, no effect
[x] POST /orders/export     — tested, no effect
[ ] POST /account/preferences  — NOT YET TESTED   <-- the gap a shortlist hides
[ ] POST /cart/checkout     — NOT YET TESTED
[ ] POST /theme             — NOT YET TESTED
```

Build this list from Stage 1 of whatever discovery you already ran (every endpoint that accepts a
body), not from which names sound promising. An endpoint stays `[ ]` until you've actually sent it
the payload — "I didn't think to try it" and "I tried it and it's clean" must never look the same
in your notes.

---

## 10-second self-check

- [ ] Did I just gain a credential/token/role? Is it **in the ledger**, with its source?
- [ ] Have I **re-run discovery** under this identity, not just used it for the one thing I wanted?
- [ ] Have I **re-tested every prior 401/403** under it?
- [ ] Did I try the **identity-adjacent wordlist** (`admin/*`, `internal/*`, `service/*`, ...)?
- [ ] For a cross-cutting technique: is my target list the **full discovered surface**, checked
      off one by one — or a shortlist I picked by name?

---

## Related Skills & Boundary

| Skill | Owns | Not this skill because |
|---|---|---|
| `exploit-completion` | Landing *one* attempt's proof (follow redirects, name the expected outcome, stop after 2 identical failures) | Micro-mechanics inside a single attempt — this skill is about what happens *after* an attempt already succeeded and gave you something new |
| `redteam-mindset` | DO-NOT-STOP / engagement-journal discipline, explicitly scoped to red-team engagements | About not abandoning coverage under pressure/blockers, not specifically about re-scanning under a newly gained identity; applies more broadly than just capability changes |
| `bb-methodology` Phase 4 (PROVE & ESCALATE) / `commands/chain.md` | Concrete, known escalation patterns per vuln class ("IDOR + can change password → ATO", "SSRF + reaches 169.254.169.254 → RCE") | A finite table of named patterns — this skill is the general procedure that still finds the chain when your situation isn't in the table |
| `hunt-param-discovery` / `hunt-spa-api` / `hunt-shadow-api` | The actual discovery techniques (wordlists, JS reconstruction, version enumeration) | This skill tells you *when* to re-run them (on every capability change), not *how* |
| `triage-validation` | Is this confirmed signal a finding worth reporting? | Runs after you've finished chaining, to decide what ships |

Compose: a hunt-* skill lands a finding → `exploit-completion` proves that one attempt landed →
if it yielded a new capability, **chain-discipline** makes you re-scan under it and finish the
technique checklist → `triage-validation` decides what ships.
