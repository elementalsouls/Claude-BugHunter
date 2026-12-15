---
name: second-pass-qc
description: "Independent adversarial second-pass quality control (QC) for High and Critical findings before submission. Run in a fresh context—ideally on a different model or by an independent reviewer—with minimal disclosure of the original researcher's conclusions, actively seeking reasons to reject or downgrade rather than confirm. Audits the vulnerability claim, reproduction evidence, impact, severity calibration, and chain completeness while separating verified facts from assumptions, missing evidence, and unsupported claims. Outputs structured verdicts: PASS, NEEDS-RETEST, DOWNGRADE, or RETRACT. Optional for Low/Medium findings. Composes with triage-validation, bb-methodology, and evidence-hygiene."
sources: community, operator_experience
---

# SECOND-PASS QC — Independent Adversarial Review

First-pass researchers suffer from confirmation bias: you know what you *meant* to prove, so you read ambiguous responses generously. **Second-pass QC flips the burden of proof.** Treat every High or Critical candidate as **presumptively unproven** until raw artifacts establish the claim without narration.

> **Core rule:** Your job is to find **why the finding would be rejected, N/A'd, or downgraded** — never to rescue or rationalize it.

---

## 1. Scope & When to Run

- **Target:** **High** and **Critical** findings before filing on a bug-bounty platform or finalizing a client deliverable.
- **Optional for Low / Medium:** Do **not** treat this skill as mandatory for Low or Medium findings (`triage-validation` is sufficient there). Run it on Low/Medium only when a claim relies on an inference or a contested edge case.
- **Do NOT use this skill to:**
  - Replace initial reportability filtering (`triage-validation`)
  - Debug a failing payload loop (`exploit-completion`)
  - Redact screenshots or HARs (`evidence-hygiene`)

---

## 2. Independence & Context-Isolation Protocol

A second pass performed inside the same dirty session with the same model reading its own conclusions is theater, not QC. Enforce three isolation rules:

### 2.1 Reviewer / Model Separation
- **Preferred:** Run QC on a **different model** (different family or provider) or hand the packet to an **independent human reviewer** who did not discover the bug.
- **Fallback (same model / single reviewer):** If no separate model or reviewer is available, you **must** still open a **fresh context** and explicitly record `independence: single-model fresh-context self-QC (not independently verified)`. **Same-model, fresh-context self-QC is bias reduction, not independent validation.** Any `PASS` issued under self-QC **must** disclose this limitation and **must not** be presented in reports, handoffs, or summaries as independently verified.

### 2.2 Fresh Context (Mandatory)
- Start a **brand-new session or subagent** with zero discovery history. Stale variables, earlier dead-end hypotheses, and the excitement of a long hunt distort judgment.

### 2.3 Minimal Disclosure (Blind Input Packet)
Give the QC reviewer **only** the minimal packet below — **strip** the researcher's persuasion narrative, chain rationale, and "why this matters" commentary:

```markdown
- Engagement mode & scope rules: [bug-bounty | red-team | pentest] + [in-scope / excluded rules]
- Claim (1 sentence) + proposed severity: [e.g., "Critical: Auth bypass on POST /api/admin/export"]
- Target & exact reproduction steps: [copy-paste HTTP requests / curl / script]
- Evidence artifacts (sanitized): [full status, headers, body excerpts, OOB logs, with secrets/PII labeled & redacted]
```

**Blind-packet privacy rules:**
- **Preserve originals** untouched inside the engagement's authorized evidence store.
- **Redact before sharing** any reviewer packet: mask credentials, session cookies, personal data (PII), and secrets (per `evidence-hygiene`).
- **Label redactions explicitly** (e.g., `[REDACTED-COOKIE]`, `[REDACTED-TOKEN]`, `[REDACTED-PII]`) and **never alter evidence in a way that changes the technical result** — preserve header names, JSON keys, status codes, and structural cues so the reviewer can still verify auth state and impact.

If a claim collapses when stripped of the author's prose, it will collapse in front of a triager.

---

## 3. Adversarial Audit Axes

Review the blind packet skeptically across five axes. Do **not** infer unstated setup steps, hidden headers, or unseen server behavior.

### Axis 1 — Vulnerability Claim Integrity
Ask: *What benign or non-security behavior could produce this exact response?*
- Check for common false-positive signatures already cataloged in `bb-methodology` and `triage-validation`: soft-404 catch-alls, pre-auth parser/sanitizer `400`s, URL echoing without outbound HTTP fetch, server-policy blocklists mistaken for existence oracles, natural word-collision reflection, single-sample timing jitter, or documented intended behavior.
- If the packet lacks a negative/baseline control to rule out lookalikes, the claim is **unproven**.

### Axis 2 — Reproduction Evidence Sufficiency
Ask: *Can an outsider reproduce this cold from the packet alone?*
- Verify requests are concrete, self-contained, and match the raw responses shown (no missing auth headers, undisclosed cookies, or truncated payloads).
- For **High / Critical** claims, verify whether the packet includes cross-tool confirmation meeting `bb-methodology`'s **Multi-Tool Reproduction Bar** (already recorded by the researcher across 2+ independent HTTP stacks) — check that the evidence exists without repeating the bar's mechanics here.

### Axis 3 — Actual vs. Inferred Impact
Ask: *What concrete harm is directly visible in the raw output?*
- Reject claims resting on `"200 OK"`, `"DNS ping only"`, `"error message leaked"`, or `"could allow"` phrasing.
- For cross-user / access-control High/Critical claims, verify the packet demonstrates **two separate identities** with the victim's actual data or state mutation visible in the attacker's response (not self-to-self, not echoed IDs).
- Confirm harm aligns with the engagement's active mode (`bb-methodology` PART 0: bug-bounty impact-only vs. red-team/pentest rules).

### Axis 4 — Severity Calibration
Ask: *What is the strongest argument to cut this severity by one or two tiers?*
- Check whether CVSS / VRT inputs match **demonstrated** reality:
  - Does `PR:N` hold, or was a session cookie / API key actually sent?
  - Does `UI:N` hold, or must a victim click, log in, or trigger an admin action?
  - Does `S:C` hold with cross-boundary proof, or is impact contained?
  - Are race windows, rate limits, IP allowlists, or admin-only preconditions hidden in the setup?

### Axis 5 — Chain Completeness
Ask: *Where does the chain break if link N+1 is assumed rather than proved?*
- Inspect every transition (`A -> B -> C`) in chained findings. Every bridge (token extraction, XSS-to-action past `HttpOnly`/CSP/CORS, SSRF-to-IAM, redirect-to-OAuth-code-theft) must have its **own** observed request/response in the packet.
- One unproved bridge caps the finding at the highest **independently completed** link.

---

## 4. Evidence Classification Ledger

Before assigning a verdict, sort every statement in the finding into these four mutually exclusive buckets. Do not blur them.

| Bucket | Definition | Allowed Basis |
|---|---|---|
| **Verified Facts** | Directly observed in raw packet artifacts | Exact HTTP status, headers, body fields, timestamps, OOB log entries |
| **Assumptions** | Unverified premises the claim relies on | Unchecked preconditions (e.g., "token is valid for other tenants", "WAF only blocks on staging") |
| **Missing Evidence** | Artifacts needed to prove the claim that are absent | Missing baseline control, missing victim-B response, missing second-tool log, missing OOB hit |
| **Unsupported Claims** | Assertions contradicting artifacts or exceeding proof | Claimed ATO without session/credential capture; Critical severity on an unchained primitive |

**Hard rule:** Anything sitting in **Assumptions** or **Missing Evidence** carries **zero weight** toward `PASS`.

---

## 5. Structured Verdicts

End every second-pass QC review with **exactly one** verdict:

| Verdict | Criteria | Required Next Action |
|---|---|---|
| **`PASS`** | Every material claim is supported by verified evidence; zero unsupported claims; all chain links proved end-to-end; severity matches demonstrated impact; High/Critical bar satisfied; any remaining gaps explicitly disclosed (never inflating severity) | If same-model self-QC, disclose that it is **not independently verified**. Hand off to `evidence-hygiene` (redaction check) then reporting (`report-writing` / `redteam-report-template`) |
| **`NEEDS-RETEST`** | Plausible defect, but test is inconclusive or required evidence is missing (e.g., missing baseline diff, missing 2nd-account proof, absent/unverified OOB test, unbridged chain step, or single-tool only) | List the exact **1–3 concrete probes** needed; route to `exploit-completion` or re-run in discovery session; **do not draft report** |
| **`DOWNGRADE`** | Vulnerability is proved at a lower tier, but High/Critical claim overreaches (primitive without full chain, unproved preconditions, or technical-possibility cap) | State the exact justified severity and the specific gap blocking High/Critical; re-scope report accordingly |
| **`RETRACT`** | Adequate testing disproves the claim or establishes it is unsupported / indistinguishable from false positive (soft-404, pre-auth sanitizer, jitter, out-of-scope/third-party, or intended behavior) | Do not submit. If a previously confirmed bug stopped reproducing, check `mid-engagement-ir-detection` first; otherwise log via `triage-validation` Retraction Discipline |

**Gap disclosure rule:** Do not treat any missing evidence as silently ignorable. If an immaterial gap remains on a `PASS` (for example, an optional secondary metadata check), disclose it explicitly in the verdict and ensure it does not inflate the claimed severity.

### Verdict Output Template

```markdown
## Second-Pass QC Verdict: [PASS | NEEDS-RETEST | DOWNGRADE | RETRACT]

- **Claim Reviewed:** <1-line claim + proposed severity>
- **Reviewer Context:** <different model / independent reviewer used, OR "single-model fresh-context self-QC (not independently verified — do not present as independently validated)">
- **Recommended Severity:** <Critical | High | Medium | Low | N/A>
- **Disclosed Gaps / Limitations:** <"None" or explicit list of any remaining gaps and self-QC limitation; must not inflate severity>

### Evidence Classification
- **Verified Facts:**
  - ...
- **Assumptions:**
  - ...
- **Missing Evidence:**
  - ...
- **Unsupported Claims:**
  - ...

### Rejection / Downgrade Risks Identified
1. <Specific reason a triager would reject or downgrade this packet>

### Required Next Step
- <Exact probes to run (if NEEDS-RETEST), severity adjustment (if DOWNGRADE), retraction handoff (if RETRACT), or handoff to `evidence-hygiene` + reporting (if PASS)>
```

---

## 6. Worked Example — Blind QC Catching an Inflated Critical

**Blind input packet:**
- **Mode/Scope:** Bug bounty (`*.target.example` in scope; third-party SaaS out of scope).
- **Claim:** `Critical — Unauthenticated SSRF to AWS IMDS via POST /api/import/preview`.
- **Packet contents:**
  - Request: `POST /api/import/preview` with `{"url":"http://169.254.169.254/latest/meta-data/"}` (includes `Authorization: Bearer <userA_token>`).
  - Response: `502 Bad Gateway` `{"error":"Upstream fetch failed for http://169.254.169.254/latest/meta-data/"}`.

**Adversarial QC output:**
- **Verdict:** **`NEEDS-RETEST`** (cannot ship as Critical; required evidence is missing and the current test is inconclusive).
- **Verified Facts:**
  - Request included `Authorization: Bearer <userA_token>` (not unauthenticated).
  - Endpoint returned `502` echoing the submitted URL string.
- **Assumptions:**
  - Assumes the `502` came from an actual outbound HTTP connection attempt rather than an internal URL validator or blocked-IP rejector.
- **Missing Evidence:**
  - No OOB DNS/HTTP callback test against an attacker-controlled Collaborator/listener (`hunt-ssrf` OOB gate).
  - No IMDS response body, role name, or temporary credential fields returned.
  - No unauthenticated control request (omitting `Authorization`) and no control request with a benign public/unreachable URL to distinguish an actual outbound fetch failure from input formatting.
- **Unsupported Claims:**
  - `"Unauthenticated"` contradicts the `Authorization` header in the request.
  - `"Critical — SSRF to AWS IMDS"` is unsupported with zero internal metadata read and zero OOB proof.
- **Required Next Step:** Re-test without `Authorization`, run an OOB listener probe (checking for network/egress blockers or parser restrictions), and compare against a benign-URL control. Keep as **`NEEDS-RETEST`** while OOB/control testing is missing or inconclusive; issue **`RETRACT`** only if adequate controlled testing disproves outbound fetching and establishes the SSRF claim is unsupported (e.g., pure error-string echoing).

---

## 7. Related Skills & Handoffs

| Skill | Owns | Handoff with `second-pass-qc` |
|---|---|---|
| **`triage-validation`** | 7-Question Gate (Q1–Q7), 4 Pre-Submission Gates, Never Submit List, Retraction Appendix format | Run `triage-validation` to decide baseline reportability; run `second-pass-qc` before submission on **High/Critical** findings to adversarially audit the proof packet. `RETRACT` findings use `triage-validation` Retraction Discipline. |
| **`bb-methodology`** | PART 0 Mode-Confirmation Gate, PART 4 FP rules (Marker, Body-Diff, Statistical-Sample), Multi-Tool Reproduction Bar | `second-pass-qc` audits whether the raw packet satisfies those rules and the Multi-Tool Reproduction Bar without duplicating their definitions. |
| **`evidence-hygiene`** | Cookie/token redaction, PII black-bars, HAR/PCAP/Burp sanitization | Sanitize sensitive artifacts with `evidence-hygiene` before handing a blind packet to an external reviewer, and always run `evidence-hygiene` after `PASS` before attaching PoCs. |
| **`exploit-completion`** | Per-attempt proof mechanics (`-L` redirects, expected-outcome diff, `N=2` approach switch) | When `second-pass-qc` returns **`NEEDS-RETEST`**, use `exploit-completion` to close the missing proof link instead of looping. |
| **`mid-engagement-ir-detection`** | Detecting mid-test SOC patches or WAF deployments when an earlier PoC stops reproducing | Check here before issuing **`RETRACT`** if an originally valid PoC stopped working during a red-team engagement. |
