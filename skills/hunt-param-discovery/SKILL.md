---
name: hunt-param-discovery
description: "Hunt hidden / undocumented parameters — query-string, JSON/form body, and header parameters that change a KNOWN endpoint's behavior but are never referenced in any visible form, link, or JS bundle (debug flags, includeArchived-style filters, role/isAdmin overrides, output-format switches). Distinct from hunt-shadow-api (undiscovered ENDPOINTS/versions) and hunt-source-leak (grepping shipped JS for literal references); this skill owns the PARAMETER axis on an endpoint you already have. Works with curl alone via the embedded wordlist; arjun/paramspider (bb-local-toolkit) are optional accelerators, not a hard dependency. Use when a response looks filtered/truncated, an error looks swallowed, or a field shown to one role might be promotable."
sources: portswigger_research, public_research
report_count: 0
---

## Hidden Parameters — the Axis Nobody Automates for You

A parameter nobody documented is not the same bug class as an endpoint nobody linked
(`hunt-shadow-api`) or a secret sitting in a JS bundle (`hunt-source-leak`). It is a *behavioral
toggle* on a route you already know is live — `includeDeleted`, `debug`, `format`, `role`,
`admin`, `verbose` — that the current UI never sends because the UI was never built to send it,
not because the server rejects it. Passive discovery (crawling, historical URL mining) only
surfaces parameters *someone else already used somewhere*; a parameter that was never linked,
never crawled, and never archived is invisible to every passive technique. The only way to find
it is to ask the endpoint directly and read the differential response.

### When to use

Trigger when:
- An endpoint returns what looks like a *filtered* or *truncated* view (a product list that's
  suspiciously short next to an admin total count elsewhere, a search that silently drops some
  rows) — filters imply an unexposed flag to lift them.
- A generic/swallowed error message appears (`"Query error."`, `"Something went wrong"`) where a
  more detailed one would plausibly exist behind a debug switch.
- You already have an endpoint confirmed in scope from recon (`hunt-shadow-api`, `hunt-spa-api`,
  or plain crawling) and want to check whether it does more than the UI exercises.
- A JS bundle grep (`hunt-source-leak`) turns up a fetch/axios call with query params the *current*
  UI flow doesn't set for every value — the unset/commented values are discovery candidates, not
  just confirmation of ones you already typed.

DO NOT use this to re-discover endpoints themselves — that's `hunt-shadow-api` (versioned paths)
or plain crawling. This skill assumes the endpoint is already known; it hunts for what you can
*add* to the request, not where else to send it.

---

## Stage 0 — Check the Cheap Sources First

Before guessing, check whether the parameter name is already sitting in something you can read:
- Run `hunt-spa-api` Step 2's object-literal / `URLSearchParams` / template-literal extraction
  against any JS bundle you've already pulled — it surfaces candidate parameter NAMES directly
  from `fetch`/`axios` call-site arguments (including ones hardcoded `false`/`null` or only set
  inside a feature-flag branch the live UI never reaches). That is strictly cheaper than guessing
  and should run before Stage 2 below.
- Re-check any leaked OpenAPI/Swagger spec (`hunt-shadow-api` Stage 2 / `hunt-source-leak` Phase 3)
  — `jq '.paths["/the/endpoint"].get.parameters'` lists documented-but-UI-unused parameters
  directly; this is strictly cheaper than guessing and should always run first.
- Check `robots.txt`, HTML comments, and any `?debug=`/`?test=` style links in archived crawl data
  (`gau`/Wayback) even for a *different* endpoint on the same app — app-wide debug conventions
  (e.g. every internal tool uses `?trace=1`) usually repeat across routes.

Only fall through to Stage 1 once these are exhausted.

---

## Stage 1 — Baseline

```bash
# Capture the endpoint's normal shape with NO extra params
curl -s -o /tmp/baseline.json -w '%{http_code} %{size_download}\n' "https://$TARGET/the/endpoint"
cat /tmp/baseline.json | jq -S . > /tmp/baseline.sorted.json   # or just eyeball it for non-JSON
```
Record: status code, byte size, and (for JSON) the sorted key set. This is what every Stage 2
probe gets diffed against.

---

## Stage 2 — Embedded Wordlist Probe (no external tool required)

Send each candidate **one at a time** against the SAME endpoint and diff against baseline. Keep
every other part of the request identical (same session/cookie, same method).

```bash
PARAMS=(debug verbose trace internal admin test raw dump export full all preview source
        includeArchived includeDeleted includeHidden includeInactive includeDisabled
        show_all showAll show_deleted showDeleted
        role isAdmin is_admin admin_mode superuser impersonate as_user sudo
        format output type callback jsonp
        redirect next return_url returnUrl url continue
        limit offset page per_page pageSize sort order
        filter where query q search)

for p in "${PARAMS[@]}"; do
  for val in 1 true; do
    code_size=$(curl -s -o /tmp/probe.out -w '%{http_code} %{size_download}' \
                "https://$TARGET/the/endpoint?${p}=${val}")
    base=$(cat /tmp/probe.out)
    echo "$p=$val -> $code_size"
  done
done
```

Also probe the same names as **JSON body keys** (`{"debug":true}`) when the endpoint takes a body,
and as **headers** (`X-Debug: 1`, `X-Internal: true`) — a surprising number of hidden switches are
header-gated rather than query-gated because nobody expects a tester to try headers.

### What counts as a signal

- **New JSON key(s)** appear that baseline didn't have (not just a new value for an existing key).
- **Byte size jumps** meaningfully (a few bytes of value-length noise is not a signal; a few hundred
  bytes of new array entries or a stack trace is).
- **Status code flips** (`404`→`200`, generic `500`→detailed `500`, `200` empty→`200` populated).
- **Array/list length changes** — more rows returned than the baseline's filtered view.
- **Error message verbosity changes** — a generic message becomes a stack trace, SQL error, or
  file path.

A parameter that's merely *echoed back unchanged* with no other effect is not a finding here —
that's reflection, and belongs to `hunt-xss`/`hunt-html-injection` if unescaped, not this skill.

---

## Stage 3 — Confirm Before Reporting

- **Repeat the exact same request 2 more times.** A diff that doesn't reproduce is cache/timing
  noise, not a hidden parameter.
- **Negative control:** send a nonsense parameter name of the same shape (`xk19qz=1`) against the
  same endpoint. If the nonsense name produces the *same* diff as your candidate, the diff is
  unrelated to the parameter name (e.g. the endpoint is simply non-deterministic) — reject it.
- **Isolate the variable:** if multiple candidates showed signal, re-test each alone (not combined)
  to attribute the effect correctly.

---

## Stage 4 — Classify the Impact and Chain

A confirmed hidden parameter is not itself a severity — its *effect* is. Route it:

| Observed effect | Chain to |
|---|---|
| Returns extra records / bypasses a filter you can't reach via the UI | `hunt-idor` (if scoped to another user/tenant) or treat as direct info-leak |
| Flips a generic error into a stack trace / SQL error / file path | `hunt-source-leak`; **also re-run any injection probe on this same endpoint WITH the parameter set** — blind injection becomes confirmable once errors are verbose |
| Changes role / admin / ownership fields in the response or a later request | `hunt-auth-bypass`, `hunt-api-misconfig` (mass assignment) |
| Redirects or changes a redirect target | `hunt-open-redirect` |
| Returns raw/internal fields (cost basis, internal notes, other tenants' rows) not shown anywhere in the UI | Direct info-leak finding; check whether the same field is writable too (escalate to `hunt-idor`/`hunt-api-misconfig`) |
| Enables an admin/debug UI or action path | `hunt-auth-bypass` |

---

## False-Positive Gate

- Pagination/sort parameters (`limit`, `offset`, `sort`) changing output in an *expected*,
  non-privileged way are normal API ergonomics, not findings — only report them if they let you
  cross an ownership/tenant boundary (e.g. `limit=9999` plus no per-user scoping reveals other
  users' rows).
- A size/byte diff must be attributable to **new or different data**, not response jitter (ETags,
  timestamps, nonces). Diff the parsed structure, not the raw bytes, whenever the response is JSON.
- Don't claim a parameter is "hidden" if it's actually documented in a spec, visible in a form's
  `<input type="hidden">`, or set by JS you haven't grepped yet — check Stage 0 again before
  reporting discovery as the finding; the finding is the *impact*, not the fact that you guessed a
  name correctly.

---

## Severity Table

| Finding | Severity |
|---|---|
| Hidden parameter bypasses tenant/user scoping (cross-account data) | High–Critical |
| Hidden parameter reveals internal-only fields (cost basis, internal notes, PII) app-wide | Medium–High |
| Hidden parameter flips error verbosity, enabling blind injection confirmation elsewhere | High (severity of the chained injection class) |
| Hidden parameter grants a role/admin view without a corresponding write-side check | High (chain to `hunt-api-misconfig`) |
| Hidden parameter changes only cosmetic output (format=xml) with no privilege/data change | Informational |

---

## Related Skills & Chains

- **`hunt-shadow-api`** — owns the endpoint/version axis; run its Stage 2 (leaked spec) and Stage 4
  (JS-bundle grep) *before* this skill's Stage 2, since both can hand you the parameter name
  directly instead of requiring a guess.
- **`hunt-source-leak`** — JS-bundle and spec grep; this skill's Stage 0 reuses it directly.
- **`hunt-idor`** — chain target when a hidden parameter crosses an ownership boundary.
- **`hunt-api-misconfig`** — chain target when the parameter sets a privilege/role field (mass
  assignment via an unlisted field name is the same root cause, discovered the other direction).
- **`hunt-open-redirect`**, **`hunt-auth-bypass`** — chain targets per the Stage 4 table.
- **`bb-local-toolkit`** — `arjun`/`paramspider` install instructions; run them for breadth once
  this skill's embedded list has already proven the technique is worth the setup cost on this
  target. `scripts/endpointshunter_gui.py` (bundled, stdlib-only) is a no-install alternative that
  also covers Stage 0's passive sources (Wayback/CommonCrawl/OTX/VirusTotal/GitHub code search,
  JS-file mining, robots/sitemap) plus a 900+-path active fuzz wordlist in one pass.
