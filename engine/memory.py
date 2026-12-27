#!/usr/bin/env python3
"""
memory.py — autopilot ledger: cross-engagement capture + skip decisions.

Lets the autonomous hunt loop skip provably-wasteful agent calls: re-confirming a
fresh finding, or re-testing a vuln_class that never pays off on this tech stack.
Capture is harvested from the engine's own state; skip is gated (off unless the
engine passes use_memory, i.e. token-saving modes only).

Storage (~/.claude/bughunter/memory/, override BUGHUNTER_MEMORY_DIR):
  findings.jsonl       one row per confirmed finding (cross-target)
  verifications.jsonl  subsequent confirmations and invalidations (append-only)
  negatives.jsonl      (host, stack_sig, vuln_class) hunted -> not confirmed
  targets/<host>.json  per-target rollup for /pickup
  plants.jsonl         one row per planted blind-XSS OOB canary (survives runs)
  callbacks.jsonl      one row per correlated callback (append-only fired-state)

stdlib-only; imports nothing from sibling engine modules. Correlation is
deterministic and network-free: observed callbacks are passed in as data
(mirrors verifier's injected fetch_once), never fetched here.
"""
try:
    import fcntl
except ImportError:
    fcntl = None

try:
    import msvcrt
except ImportError:
    msvcrt = None
import json
import os
import re
import sys
from datetime import datetime, timedelta, timezone
from urllib.parse import quote, urlparse

SCHEMA_VERSION = 1
MAX_BYTES = 10 * 1024 * 1024        # rotate a JSONL past 10 MB
KEEP = 3                            # backups kept: .1 (newest) .. .3
DEAD_CLASS_THRESHOLD = 5           # negatives before a (stack,class) is "dead"
FINDING_TTL_DAYS = 14
_MIN_TS = datetime.min.replace(tzinfo=timezone.utc)


def _finding_ttl_days():
    try:
        days = int(os.environ.get("BUGHUNTER_FINDING_TTL_DAYS", FINDING_TTL_DAYS))
    except ValueError:
        return FINDING_TTL_DAYS
    return days if days >= 0 else FINDING_TTL_DAYS


def _root():
    return os.path.expanduser(os.environ.get("BUGHUNTER_MEMORY_DIR", "~/.claude/bughunter/memory"))


def _paths():
    root = _root()
    os.makedirs(os.path.join(root, "targets"), exist_ok=True)
    return root


def _now():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _host(url):
    u = url or ""
    if "://" not in u:
        u = "//" + u
    return (urlparse(u).hostname or "").lower().rstrip(".")


def _rollup_path(root, host):
    """targets/<host>.json, with the host made safe to use as a file name.

    Ordinary hostnames map to themselves (a.com -> a.com.json), so existing
    ledgers still resolve. Anything else is percent-encoded: an IPv6 literal
    ('::1') cannot be a Windows file name, and a host given by hand (/pickup)
    must not reach a separator or '..' that leaves the targets folder.
    Returns None for a host that names no file.
    """
    h = (host or "").strip().lower()
    if h.startswith("[") and h.endswith("]"):
        h = h[1:-1]
    h = h.rstrip(".")
    if not h:
        return None
    return os.path.join(root, "targets", quote(h, safe="") + ".json")


# Recon stores tech as raw fingerprints that carry versions: header values
# ("nginx/1.18.0", "Apache/2.4.41 (Ubuntu)") and httpx -td names
# ("Next.js:13.4.12"). The name ends at the first "/", ":" or "(", or at a space
# before a version number (same split as attack_metrics._tech_token).
_TECH_NAME_END = re.compile(r"[/:(]|\s+v?\d")


def _tech_name(raw):
    return _TECH_NAME_END.split(str(raw), 1)[0].strip().lower()


def _stack_sig(tech_stack):
    """Version-free stack signature: ["Nginx:1.18.0", "Next.js:13.4.12"] ->
    "next.js|nginx". With the versions in it, two engagements on the same stack
    one patch release apart never shared a signature, so dead-class negatives
    never accumulated across them."""
    return "|".join(sorted({n for n in (_tech_name(t) for t in (tech_stack or []) if t) if n}))


def _norm_sig(sig):
    """A stack_sig read back from negatives.jsonl, in today's version-free form.
    Rows written before versions were stripped still count toward a dead class."""
    return _stack_sig(sig.split("|")) if isinstance(sig, str) else ""


def _rotate_if_needed(path, max_bytes=MAX_BYTES, keep=KEEP):
    try:
        if os.path.getsize(path) < max_bytes:
            return
    except FileNotFoundError:
        return
    oldest = f"{path}.{keep}"
    if os.path.exists(oldest):
        os.remove(oldest)
    for i in range(keep - 1, 0, -1):
        s, d = f"{path}.{i}", f"{path}.{i + 1}"
        if os.path.exists(s):
            os.replace(s, d)
    os.replace(path, f"{path}.1")


def _append(path, obj):
    line = json.dumps(obj, separators=(",", ":")) + "\n"
    lock = str(path) + ".lock"
    lfd = os.open(lock, os.O_WRONLY | os.O_CREAT, 0o644)
    try:
        if fcntl:
            fcntl.flock(lfd, fcntl.LOCK_EX)
        elif msvcrt:
            try:
                msvcrt.locking(lfd, msvcrt.LK_LOCK, 1)
            except OSError:
                pass
        _rotate_if_needed(path)                      # now inside the lock: no cross-process rename race
        with open(path, "ab") as f:
            f.write(line.encode("utf-8"))
    finally:
        if fcntl:
            fcntl.flock(lfd, fcntl.LOCK_UN)
        elif msvcrt:
            try:
                msvcrt.locking(lfd, msvcrt.LK_UNLCK, 1)
            except OSError:
                pass
        os.close(lfd)


def _read(path):
    out = []
    if not os.path.exists(path):
        return out
    with open(path, encoding="utf-8") as f:
        for ln in f:
            ln = ln.strip()
            if not ln:
                continue
            try:
                record = json.loads(ln)
            except json.JSONDecodeError:
                continue
            if isinstance(record, dict):
                out.append(record)
    return out


def _valid_finding(e):
    if not (e.get("host") and e.get("url") and e.get("vuln_class")):
        return False
    try:
        datetime.fromisoformat(e["ts"].replace("Z", "+00:00"))
    except Exception:
        return False
    return isinstance(e.get("tech_stack", []), list)


def _finding_id(f):
    return f.get("url"), f.get("param", ""), f.get("vuln_class")


def record_finding(engagement, host, tech_stack, finding, verdict):
    """Capture one confirmed finding. Dedup on (host,url,param,vuln_class)."""
    root = _paths()
    fp = os.path.join(root, "findings.jsonl")
    entry = {
        "schema_version": SCHEMA_VERSION, "ts": _now(), "engagement": engagement,
        "host": host or _host(finding.get("url", "")), "url": finding.get("url", ""),
        "param": finding.get("param", ""), "vuln_class": finding.get("vuln_class", ""),
        "technique": finding.get("technique", ""),
        "severity": (verdict or {}).get("severity") or finding.get("severity", ""),
        "verdict_reason": (verdict or {}).get("reason", ""),
        "tech_stack": list(tech_stack or []),
        "evidence_ref": finding.get("evidence_ref", ""),
    }
    if not _valid_finding(entry):
        print(f"memory: skipping invalid finding {entry.get('url')!r}", file=sys.stderr)
        return False
    key = (entry["host"], *_finding_id(entry))
    for e in _read(fp):
        if (e.get("host"), *_finding_id(e)) == key:
            return False
    _append(fp, entry)
    return True


def record_verification(host: str, url: str, param: str, vuln_class: str, real: bool,
                        reason: str = "", severity: str = "") -> bool:
    """Append a recheck verdict without changing the original finding."""
    root = _paths()
    host = host or _host(url)
    row = {"schema_version": SCHEMA_VERSION, "ts": _now(), "host": host, "url": url,
           "param": param, "vuln_class": vuln_class, "real": bool(real), "reason": reason}
    if severity:
        row["severity"] = severity
    _append(os.path.join(root, "verifications.jsonl"), row)
    try:
        _prune_invalidated(root, row)
    except (OSError, ValueError) as e:
        print(f"memory: rollup update skipped ({e})", file=sys.stderr)
    return True


def _prune_invalidated(root, row):
    """Keep /pickup in sync without counting a session or changing other entries."""
    host, key = row["host"], _finding_id(row)
    doc = rollup(host)
    if not isinstance(doc, dict) or not isinstance(doc.get("confirmed"), list):
        return
    keep = [f for f in doc["confirmed"] if not isinstance(f, dict) or _finding_id(f) != key]
    if len(keep) == len(doc["confirmed"]):
        return
    # A simultaneous confirmation can have just re-added an invalidated key.
    status = _finding_status(root, host, *key)
    if status == "invalidated" or (status == "absent" and not row["real"]):
        doc["confirmed"] = keep
        _save_rollup(_rollup_path(root, host), doc)


def _finding_ts(row):
    try:
        ts = datetime.fromisoformat(row["ts"].replace("Z", "+00:00"))
        return ts.astimezone(timezone.utc) if ts.tzinfo else _MIN_TS
    except (KeyError, AttributeError, TypeError, ValueError, OverflowError):
        return _MIN_TS


def _finding_state(root, key, now=None):
    """Resolve status and carry data from the same read of each ledger."""
    matches = (f for f in _read(os.path.join(root, "findings.jsonl"))
               if (f.get("host"), *_finding_id(f)) == key)
    finding = max(matches, key=_finding_ts, default=None)
    if finding is None:
        return "absent", None

    confirmed, invalidated = _finding_ts(finding), None
    severity, severity_ts = finding.get("severity", ""), confirmed
    for v in _read(os.path.join(root, "verifications.jsonl")):
        if (v.get("host"), *_finding_id(v)) != key:
            continue
        ts = _finding_ts(v)
        if v.get("real") is True:
            if ts >= confirmed:
                confirmed = ts
            v_sev = v.get("severity")
            if isinstance(v_sev, str) and v_sev and ts >= severity_ts:
                severity_ts = ts
                severity = v_sev
        elif v.get("real") is False and (invalidated is None or ts > invalidated):
            invalidated = ts
    if invalidated is not None and invalidated >= confirmed:
        return "invalidated", None
    ttl = _finding_ttl_days()
    now = now or datetime.now(timezone.utc)
    if now.tzinfo is None:
        now = now.replace(tzinfo=timezone.utc)
    if confirmed == _MIN_TS or not ttl or (now - confirmed).total_seconds() > ttl * 86400:
        return "live-stale", None
    return "live-fresh", dict(finding, severity=severity)


def _finding_status(root, host, url, param, vuln_class, now=None):
    return _finding_state(root, (host, url, param, vuln_class), now)[0]


def _parse_key(k):
    """state 'url|param|class' -> (host, vuln_class)."""
    head, _, cls = k.rpartition("|")   # class is the last field, so a '|' in the url can't shift it
    if "|" not in head:                # fewer than 3 fields: no class
        head, cls = k, ""
    return _host(head.partition("|")[0]), cls


def _write_rollup(host, tech_stack, tested, confirmed):
    root = _paths()
    p = _rollup_path(root, host)
    if p is None:
        return
    try:
        prev = rollup(host)
    except (OSError, ValueError):
        prev = {}
    if not isinstance(prev, dict):
        prev = {}
    hc_conf = [f for f in confirmed if _host(f.get("url", "")) == host]
    # The rollup is the host's history across sessions (/pickup reads it), so
    # this run's tested items and findings are added to the earlier ones. A run
    # that only touches part of the host must not erase what earlier runs found.
    old_tested = [k for k in (prev.get("tested") or []) if isinstance(k, str)]
    tested_here = list(dict.fromkeys(old_tested + [k for k in tested if _parse_key(k)[0] == host]))
    confirmed_here = {}    # one row per finding; a re-confirmation updates its severity
    for f in [c for c in (prev.get("confirmed") or []) if isinstance(c, dict)] + hc_conf:
        key = _finding_id(f)
        confirmed_here[key] = {"url": f.get("url"), "param": f.get("param", ""),
                               "vuln_class": f.get("vuln_class"), "severity": f.get("severity", "")}
    doc = {
        "schema_version": SCHEMA_VERSION, "host": host,
        "first_seen": prev.get("first_seen", _now()), "last_seen": _now(),
        "sessions": prev.get("sessions", 0) + 1, "tech_stack": list(tech_stack or []),
        "tested": tested_here,
        "confirmed": list(confirmed_here.values()),
    }
    _save_rollup(p, doc)


def _save_rollup(p, doc):
    tmp = p + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(doc, f, indent=2)
        f.flush()
        os.fsync(f.fileno())   # durable before rename (#292)
    os.replace(tmp, p)


def record_run(engagement, tech_stack, tested, confirmed):
    """End-of-run capture: negatives for tested-but-unconfirmed classes + per-host rollup."""
    root = _paths()
    sig = _stack_sig(tech_stack)
    tested_hc = {_parse_key(k) for k in tested}
    confirmed_hc = {(_host(f.get("url", "")), f.get("vuln_class", "")) for f in confirmed}
    neg = os.path.join(root, "negatives.jsonl")
    for host, cls in tested_hc:
        if cls and (host, cls) not in confirmed_hc:
            _append(neg, {"schema_version": SCHEMA_VERSION, "ts": _now(),
                          "host": host, "stack_sig": sig, "vuln_class": cls,
                          "engagement": engagement})
    for host in {h for h, _ in tested_hc} | {h for h, _ in confirmed_hc}:
        if host:
            _write_rollup(host, tech_stack, tested, confirmed)


def skip_decision(host, tech_stack, item):
    """Should the hunt loop skip this worklist item? Off-path returns skip=False."""
    root = _paths()
    url, param, cls = item.get("url", ""), item.get("param", ""), item.get("vuln_class", "")
    # 1) Only a fresh, uncontradicted finding can be carried forward.
    status, finding = _finding_state(root, (host, url, param, cls))
    if status == "live-fresh":
        reason = finding.get("verdict_reason", "")
        carry = {"url": url, "param": param, "vuln_class": cls,
                 "severity": finding["severity"], "evidence": reason, "verdict_reason": reason,
                 "verdict": {"real": True, "severity": finding["severity"],
                             "reason": reason, "from_memory": True}}
        return {"skip": True, "reason": "known-confirmed", "carry": carry}
    if status != "absent":
        return {"skip": False, "reason": f"re-verify:{status}", "carry": None, "reverify": True}
    # 2) dead-class: >= threshold negatives for (stack_sig, cls) AND zero confirmations for it
    sig = _stack_sig(tech_stack)
    negatives = _read(os.path.join(root, "negatives.jsonl"))
    distinct = {
        (entry.get("engagement") or index, entry.get("host"))
        for index, entry in enumerate(negatives)
        if _norm_sig(entry.get("stack_sig")) == sig and entry.get("vuln_class") == cls
    }
    negs = len(distinct)
    if negs >= DEAD_CLASS_THRESHOLD:
        confirmed_here = any(_stack_sig(e.get("tech_stack", [])) == sig and e.get("vuln_class") == cls
                             for e in _read(os.path.join(root, "findings.jsonl")))
        if not confirmed_here:
            return {"skip": True, "reason": f"dead-class ({negs} negatives, 0 confirmed)", "carry": None}
    return {"skip": False, "reason": "", "carry": None}


def rollup(host):
    p = _rollup_path(_root(), host)
    if p and os.path.exists(p):
        with open(p, encoding="utf-8") as f:
            return json.load(f)
    return None


# --- Blind-XSS OOB callback persistence ------------------------------------
# A beacon fires hours/days after it is planted, often on a later run after the
# planting worker/domain has rotated away. These stores survive that rotation:
# plants.jsonl records every planted canary; correlate_callbacks() matches an
# externally-observed callback token back to its plant and emits a finding.

def _canary(token):
    return str(token or "").strip()


def record_plant(engagement, host, canary, vuln_class="xss", sink="", url=""):
    """Capture one planted blind-XSS canary. Dedup on the canary token."""
    tok = _canary(canary)
    if not tok:
        return False
    root = _paths()
    pp = os.path.join(root, "plants.jsonl")
    for e in _read(pp):
        if _canary(e.get("canary")) == tok:
            return False
    _append(pp, {
        "schema_version": SCHEMA_VERSION, "ts": _now(), "engagement": engagement,
        "host": (host or _host(url)), "canary": tok,
        "vuln_class": vuln_class or "xss", "sink": sink or "", "url": url or "",
    })
    return True


def _fired_canaries(root):
    return {_canary(e.get("canary")) for e in _read(os.path.join(root, "callbacks.jsonl"))}


def _observed_tokens(observed):
    """Normalize observed callbacks (tokens or dicts carrying `canary`) to a set."""
    toks = set()
    for o in (observed or []):
        tok = _canary(o.get("canary")) if isinstance(o, dict) else _canary(o)
        if tok:
            toks.add(tok)
    return toks


def correlate_callbacks(observed):
    """Match observed OOB callbacks to planted canaries; emit new findings.

    `observed` is injected data — a list of canary tokens or dicts carrying a
    `canary` key (plus optional source_ip / user_agent / ts). For each planted
    canary seen in `observed` that has not already fired (callbacks.jsonl), a
    callback row is appended and a finding-shaped dict is returned. Idempotent:
    an already-fired canary is skipped, so a callback is never reported twice
    across runs.
    """
    root = _paths()
    toks = _observed_tokens(observed)
    if not toks:
        return []
    by_canary = {}
    for o in (observed or []):
        if isinstance(o, dict) and _canary(o.get("canary")) in toks:
            by_canary.setdefault(_canary(o["canary"]), o)
    fired = _fired_canaries(root)
    out = []
    for plant in _read(os.path.join(root, "plants.jsonl")):
        tok = _canary(plant.get("canary"))
        if tok not in toks or tok in fired:
            continue
        fired.add(tok)                       # guard against duplicate canary rows in one call
        meta = by_canary.get(tok, {})
        _append(os.path.join(root, "callbacks.jsonl"), {
            "schema_version": SCHEMA_VERSION, "ts": _now(), "canary": tok,
            "host": plant.get("host", ""), "engagement": plant.get("engagement", ""),
            "source_ip": meta.get("source_ip", "") if isinstance(meta, dict) else "",
            "user_agent": meta.get("user_agent", "") if isinstance(meta, dict) else "",
        })
        sink = plant.get("sink", "")
        out.append({
            "host": plant.get("host", ""), "url": plant.get("url", ""),
            "param": sink, "vuln_class": plant.get("vuln_class", "xss"),
            "severity": "high", "technique": "blind-xss-oob-callback",
            "canary": tok, "engagement": plant.get("engagement", ""),
            "evidence": f"OOB callback received for planted canary {tok}"
                        + (f" (sink: {sink})" if sink else ""),
            "evidence_ref": tok,
        })
    return out


def pending_plants(host=None):
    """Planted canaries with no recorded callback yet. Filter by host if given."""
    root = _paths()
    fired = _fired_canaries(root)
    want = (host or "").strip().lower().rstrip(".")
    out = []
    for plant in _read(os.path.join(root, "plants.jsonl")):
        if _canary(plant.get("canary")) in fired:
            continue
        if want and (plant.get("host", "") or "").lower().rstrip(".") != want:
            continue
        out.append(plant)
    return out


def gc(action="report", max_mb=10, keep=KEEP, root=None):
    """report | rotate | purge-backups over every *.jsonl in the ledger dir."""
    base = root or _root()
    rows = []
    for dirpath, _dirs, names in os.walk(base):
        for n in sorted(names):
            if not n.endswith(".jsonl"):
                continue
            live = os.path.join(dirpath, n)
            backups = [f"{live}.{i}" for i in range(1, keep + 1) if os.path.exists(f"{live}.{i}")]
            live_sz = os.path.getsize(live) if os.path.exists(live) else 0
            total = live_sz + sum(os.path.getsize(b) for b in backups)
            if action == "rotate" and live_sz >= max_mb * 1024 * 1024:
                _rotate_if_needed(live, max_bytes=max_mb * 1024 * 1024, keep=keep)
            if action == "purge-backups":
                for b in backups:
                    os.remove(b)
            rows.append({"file": live, "live_bytes": live_sz, "total_bytes": total,
                         "backups": len(backups)})
    return rows


def _selftest():
    import tempfile, shutil, uuid
    from unittest.mock import patch
    d = os.path.join(tempfile.gettempdir(), "memory-" + uuid.uuid4().hex)
    os.mkdir(d)
    old_ttl = os.environ.pop("BUGHUNTER_FINDING_TTL_DAYS", None)
    os.environ["BUGHUNTER_MEMORY_DIR"] = d
    try:
        f = {"url": "http://a.com/x", "param": "id", "vuln_class": "idor", "severity": "high"}
        assert record_finding("e1", "a.com", ["nextjs"], f, {"reason": "pii", "severity": "high"}) is True
        assert record_finding("e1", "a.com", ["nextjs"], f, {"reason": "pii"}) is False   # dedup
        record_run("e1", ["nextjs"], ["http://a.com/y|q|xss", "http://a.com/x|id|idor"],
                   [{"url": "http://a.com/x", "vuln_class": "idor"}])
        negs = _read(os.path.join(d, "negatives.jsonl"))
        assert any(n["vuln_class"] == "xss" for n in negs)          # xss tested, not confirmed -> negative
        assert not any(n["vuln_class"] == "idor" for n in negs)     # idor confirmed -> no negative
        assert rollup("a.com")["sessions"] == 1
        # skip_decision: known-confirmed carries the finding
        skip_res = skip_decision("a.com", ["nextjs"], {"url": "http://a.com/x", "param": "id", "vuln_class": "idor"})
        assert skip_res["skip"] and skip_res["reason"] == "known-confirmed" and skip_res["carry"]["verdict"]["real"] is True
        # Stale -> rechecked -> invalidated -> confirmed again, without sleeping.
        old = dict(f, url="http://a.com/old")
        key = ("a.com", *_finding_id(old))
        now = datetime.now(timezone.utc)
        dates = [(now - timedelta(days=n)).isoformat() for n in (FINDING_TTL_DAYS + 1, 2, 1, 0)]
        with patch.object(sys.modules[__name__], "_now", side_effect=dates):
            assert record_finding("e0", "a.com", [], old, {})
            assert skip_decision("a.com", [], old)["reason"] == "re-verify:live-stale"
            assert record_verification(*key, True, severity="low")
            assert skip_decision("a.com", [], old)["carry"]["severity"] == "low"
            assert record_verification(*key, False)
            assert _finding_status(d, *key) == "invalidated"
            assert record_verification(*key, True)
            assert _finding_status(d, *key) == "live-fresh"
        # unseen class is never skipped
        assert skip_decision("a.com", ["nextjs"], {"url": "http://a.com/x", "param": "id", "vuln_class": "rce"})["skip"] is False
        # dead-class only after >= threshold negatives with zero confirmations
        for index in range(DEAD_CLASS_THRESHOLD):
            record_run(f"e-{index}", ["django"], ["http://b.com/z|q|csrf"], [])
        assert skip_decision("b.com", ["django"], {"url": "http://b.com/z", "param": "q", "vuln_class": "csrf"})["skip"] is True
        # a confirmation on that (stack,class) revives it (not dead)
        record_finding("e", "b.com", ["django"], {"url": "http://b.com/z", "param": "q", "vuln_class": "csrf", "severity": "low"}, {"reason": "x"})
        assert skip_decision("b.com", ["django"], {"url": "http://b.com/z", "param": "q", "vuln_class": "csrf"})["reason"] == "known-confirmed"
        # blind-XSS plant persistence: record, dedup, correlate once, idempotent
        assert record_plant("e1", "c.com", "cbh-k1", sink="ErrorMessage", url="http://c.com/e") is True
        assert record_plant("e1", "c.com", "cbh-k1", url="http://c.com/e") is False       # dedup
        assert [p["canary"] for p in pending_plants("c.com")] == ["cbh-k1"]
        hits = correlate_callbacks(["cbh-k1", "unknown-token"])
        assert len(hits) == 1 and hits[0]["severity"] == "high" and hits[0]["host"] == "c.com"
        assert correlate_callbacks(["cbh-k1"]) == []                                       # idempotent
        assert pending_plants("c.com") == []                                               # fired -> not pending
        print("memory.py self-test: PASS")
    finally:
        shutil.rmtree(d)
        os.environ.pop("BUGHUNTER_MEMORY_DIR", None)
        if old_ttl is not None:
            os.environ["BUGHUNTER_FINDING_TTL_DAYS"] = old_ttl


if __name__ == "__main__":
    import argparse
    ap = argparse.ArgumentParser(description="autopilot ledger")
    ap.add_argument("--gc", action="store_true", help="run garbage-collection instead of the self-test")
    ap.add_argument("--rotate", action="store_true", help="with --gc: rotate files over the cap")
    ap.add_argument("--purge-backups", action="store_true", help="with --gc: delete all .1/.2/.3 backups")
    ap.add_argument("--dir", default=None, help="ledger dir (default ~/.claude/bughunter/memory)")
    ap.add_argument("--max-mb", type=int, default=10)
    a = ap.parse_args()
    if a.gc:
        act = "purge-backups" if a.purge_backups else ("rotate" if a.rotate else "report")
        for r in gc(act, a.max_mb, KEEP, a.dir):
            print(f"  {r['file']}: live={r['live_bytes']}B total={r['total_bytes']}B backups={r['backups']}")
    else:
        _selftest()
