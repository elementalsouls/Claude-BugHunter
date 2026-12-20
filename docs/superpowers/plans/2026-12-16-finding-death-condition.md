# Finding Death-Condition Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A memory-carried "confirmed" finding stops being carried forward as live once it ages past a TTL or is contradicted by a later re-verification — so a patched bug can never ride stale memory into a bounty report.

**Architecture:** `engine/memory.py` stays stdlib-only and strictly append-only. `findings.jsonl` is never mutated. Death is expressed by a new append-only event log `verifications.jsonl`. A finding's liveness is reconciled by timestamp: live only if its newest confirmation is strictly newer than its newest contradiction, and within TTL. All doubt (malformed ts, tie) fails safe to *re-verify*, never to blind-carry. The verifier stays the only judge — memory only decides whether to re-test and records the outcome the engine already produced.

**Tech Stack:** Python 3 stdlib, `unittest` (no pytest), existing engine harness.

**Spec:** This plan is its own spec — derived from the LoupeFactory "a fact dies when a later run contradicts it" principle, mapped onto `memory.py`'s current `skip_decision` carry-forward (`engine/memory.py:266-293`).

## Global Constraints

- `memory.py` imports nothing from sibling engine modules; stdlib only.
- All ledgers append-only via the existing `_append()` lock discipline; never rewrite `findings.jsonl` rows.
- Memory writes stay gated: off in mock mode and without `--use-memory` (`self.use_memory` / `getattr(self,"mock",True)`), matching `record_finding`/`_record_plants`.
- No new skill or slash command → skill/command counts unchanged. The 5 doc/skill gates must still pass untouched.
- `verifier.py` never becomes a judge. Memory records a verdict the engine already has; it does not evaluate evidence.
- Backward compatible: an existing ledger with no `verifications.jsonl` behaves by age alone; old `findings.jsonl` rows still resolve.

## Review Focus

The foolproof set — each is a test in Task 1 or Task 2:

- A fresh confirmed finding (age ≤ TTL, no contradiction) still carries as `known-confirmed`. Regression guard on the token-saving path. → Task 1
- A re-verify that returns `real=True` refreshes freshness, so the NEXT run carries it again (resurrection by re-confirmation). → Task 1
- A re-verify that returns `real=False` invalidates: the finding is not carried, and a later run re-hunts it. Death condition. → Task 1
- A `real=True` strictly newer than a prior invalidation makes it live again — no permanent tombstone (regressed/reopened bug). A same-second tie fails safe to invalidated. → Task 1
- Malformed/unparseable timestamp is treated as `live-stale` (re-verify), never `live-fresh`, and never raises. Bad `BUGHUNTER_FINDING_TTL_DAYS` falls back to default, never raises. → Task 1
- Re-verify never runs when `use_memory` is off. The dead-class (negatives) branch is untouched. → Task 1, Task 2

---

### Task 1: Finding lifecycle in memory.py

**Files:**
- Modify: `engine/memory.py` (add constants, `_finding_ttl_days`, `record_verification`, `_finding_status`; change the known-confirmed branch of `skip_decision`; extend `_selftest`)
- Test: `engine/test_finding_lifecycle.py` (new)

**Interfaces:**
- Consumes: existing `_root`, `_paths`, `_read`, `_append`, `_now`, `_host`.
- Produces:
  - `FINDING_TTL_DAYS: int = 14` (module constant, default).
  - `record_verification(host: str, url: str, param: str, vuln_class: str, real: bool, reason: str = "") -> bool` — appends one row to `verifications.jsonl`; returns True on write.
  - `_finding_status(root: str, host: str, url: str, param: str, vuln_class: str, now: datetime | None = None) -> str` — one of `"live-fresh"`, `"live-stale"`, `"invalidated"`, `"absent"`.
  - `skip_decision` return may now include `"reverify": True` with `skip=False` and `carry=None`.

`verifications.jsonl` row:
`{"schema_version":1,"ts":<iso-Z>,"host":..,"url":..,"param":..,"vuln_class":..,"real":<bool>,"reason":..}`

**Reconciliation rule (`_finding_status`):**
- `key = (host,url,param,vuln_class)`.
- If no `findings.jsonl` row matches `key` → `"absent"` (caller falls through to dead-class logic).
- `confirm_ts` = max ts over matching `findings.jsonl` rows, and matching `verifications.jsonl` rows with `real=True`.
- `invalid_ts` = max ts over matching `verifications.jsonl` rows with `real=False`.
- A row whose ts fails to parse contributes `datetime.min` (can never look fresh).
- If `invalid_ts >= confirm_ts` → `"invalidated"` (tie fails safe to invalidated).
- Else if `confirm_ts` unparseable/min → `"live-stale"` (fail safe to re-verify).
- Else if `now - confirm_ts <= TTL days` → `"live-fresh"`; else `"live-stale"`.

- [ ] **Step 1: Write failing tests** in `engine/test_finding_lifecycle.py`, each setting `BUGHUNTER_MEMORY_DIR` to a tempdir:

```python
# fresh confirmed carries
def test_fresh_confirmed_carries(self):
    # record_finding now; skip_decision -> skip True, reason known-confirmed
# stale confirmed re-verifies
def test_stale_confirmed_reverifies(self):
    # write a findings row with ts = now - (TTL+1) days; skip_decision ->
    # skip False, reverify True, carry None
# real=True refresh resets freshness
def test_reverify_true_refreshes(self):
    # stale finding + record_verification(real=True, ts=now) -> status live-fresh
# real=False invalidates
def test_reverify_false_invalidates(self):
    # confirmed + record_verification(real=False, ts>confirm) ->
    # status invalidated; skip_decision skip False reverify True carry None
# resurrection: newer confirm beats older invalidation
def test_resurrection_newer_confirm_wins(self):
    # invalidation then a real=True strictly newer -> status live-fresh
# same-second tie fails safe to invalidated
def test_tie_fails_safe_invalidated(self):
# malformed ts -> live-stale, never raises
def test_malformed_ts_is_stale(self):
# bad TTL env -> default, never raises
def test_bad_ttl_env_falls_back(self):
# absent key -> dead-class branch still reachable (unchanged)
def test_absent_key_falls_through_to_dead_class(self):
```

- [ ] **Step 2: Run tests, verify they fail** — `PYTHONPATH=".:engine" python3 -m unittest engine.test_finding_lifecycle -v`. Expected: FAIL / AttributeError (`_finding_status`, `record_verification` undefined).

- [ ] **Step 3: Implement** the constant, `_finding_ttl_days()` (reads `BUGHUNTER_FINDING_TTL_DAYS`, `int`, fail-safe to `FINDING_TTL_DAYS` on `ValueError`/absent/negative), `record_verification`, `_finding_status`, and rewrite the known-confirmed branch of `skip_decision`:

```
status = _finding_status(root, host, url, param, cls)
if status == "live-fresh":   return {"skip": True,  "reason": "known-confirmed", "carry": carry}
if status != "absent":       return {"skip": False, "reason": f"re-verify:{status}", "carry": None, "reverify": True}
# absent -> existing dead-class logic, unchanged
```

- [ ] **Step 4: Run tests, verify pass** — same command. Expected: PASS.

- [ ] **Step 5: Extend `_selftest`** with a stale→reverify→refresh→invalidate→resurrect sequence; run `PYTHONPATH=".:engine" python3 engine/memory.py`. Expected: `memory.py self-test: PASS`.

- [ ] **Step 6: Commit** — `fix(memory): age/contradiction death-condition for carried findings`.

---

### Task 2: Engine records re-verify outcomes

**Files:**
- Modify: `engine/engine.py` (track reverify keys in `hunt()`; record outcome at end-of-run, in the existing `use_memory` block near `record_run`, `engine/engine.py:505-507`)
- Test: `engine/test_finding_lifecycle.py` (add an engine-hook test, mirroring the `EngineHookTests` pattern in `engine/test_plant_persistence.py`)

**Interfaces:**
- Consumes: `memory.record_verification`, `memory.skip_decision`'s new `reverify` flag.
- Produces: no new public signature; `self._reverify_keys: set` populated in `hunt()`, drained after `record_run`.

**Integration (end-of-run truth, not mid-hunt):** a reverify-flagged item flows through the normal hunt+verify path. Its final outcome is read from the run's `confirmed` set once, after `record_run`:

- [ ] **Step 1: Write failing engine-hook test** — build an engine stub (as `test_plant_persistence.py` does via `__new__`), seed a stale finding, run the hunt+record path with `use_memory=True`, assert `verifications.jsonl` gained exactly one row with the correct `real` value. Use `getattr` guards so the stub needs no full `__init__`.

- [ ] **Step 2: Run, verify fail** — `PYTHONPATH=".:engine" python3 -m unittest engine.test_finding_lifecycle -v`. Expected: FAIL (no verification row written).

- [ ] **Step 3: Implement.** In `__init__` add `self._reverify_keys = set()`. In `hunt()` at the skip branch (`engine/engine.py:293-302`), when `d.get("reverify")`, add `(host,url,param,vuln_class)` to `self._reverify_keys` before appending to `todo` (the item is NOT skipped — it joins `todo` and is hunted). In the `record_run` block (`engine/engine.py:505-507`, already `if not self.mock and self.use_memory:`), after `record_run`, for each reverify key compute `real = key in <confirmed keys this run>` and call `memory.record_verification(*key, real, reason)`; best-effort try/except so a capture failure never breaks the run.

- [ ] **Step 4: Run, verify pass** — same command. Expected: PASS.

- [ ] **Step 5: Commit** — `feat(engine): record re-verify outcome of memory-carried findings`.

---

### Task 3: Docs + changelog sync

**Files:**
- Modify: `CHANGELOG.md` (Unreleased/Added or Fixed)
- Modify: any doc describing the old "carried forward forever" memory behavior (grep first)

- [ ] **Step 1:** `grep -rniE "known-confirmed|carr(y|ied) forward|from_memory" docs/ skills/ README.md` — update prose that claims a confirmed finding is carried indefinitely; state the TTL/re-verify behavior and `BUGHUNTER_FINDING_TTL_DAYS`.
- [ ] **Step 2:** Add a CHANGELOG entry under Unreleased.
- [ ] **Step 3: Full gate + test sweep** (the completion contract for the branch):
  - `python3 scripts/check_doc_counts.py` → 0
  - `python3 scripts/lint_skills.py` → 0
  - `python3 scripts/scan_identifiers.py` → 0 (no client IDs)
  - `PYTHONPATH=".:engine" python3 -m unittest discover -s engine -q`
  - `PYTHONPATH=".:engine" python3 -m unittest discover -s tests -q`
  - `PYTHONPATH=".:engine" python3 -m unittest discover -s scripts -q`
  - Expected: all OK, total test count = prior total + the new lifecycle tests.
- [ ] **Step 4: Commit** — `docs: note finding TTL/re-verify in memory behavior + changelog`.

---

## Open decision for review

**TTL default (`FINDING_TTL_DAYS`).** 14 days proposed: long enough that back-to-back runs on one engagement still skip (token-saving intact), short enough that a bug patched within a sprint is re-verified before it can appear in a new report. `0` = always re-verify (max safety, no savings). Operator overrides via `BUGHUNTER_FINDING_TTL_DAYS`. Confirm 14, or pick another.

## Self-review

- **Spec coverage:** age-death (Task 1 stale), contradiction-death (Task 1 invalidate), resurrection (Task 1), engine wiring (Task 2), honesty of docs (Task 3). Covered.
- **Append-only preserved:** `findings.jsonl` never mutated; death is a new event log. Yes.
- **Verifier invariant:** memory records, does not judge. Yes.
- **Proportion:** ~60 lines memory, ~10 engine, ~150 test. Plan is design + signatures + test names, no transcribed bodies.
- **Type consistency:** `_finding_status` returns the 4 literals used by `skip_decision`; key tuple order `(host,url,param,vuln_class)` matches `record_finding`'s dedup key (`engine/memory.py:194`).
