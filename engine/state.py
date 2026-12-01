#!/usr/bin/env python3
"""
state.py — persistent, resumable engagement state.

Everything the engine learns lives on disk so a long run is auditable and can be
killed/resumed without losing progress. Layout:

  <base>/<name>/
    state.json      surface items, worklist, tested set, candidate + confirmed findings, phase
    engine.log      append-only run log
    evidence/       per-finding evidence files
    report.md       generated at the end
"""
import json
import os
from datetime import datetime, timezone


def _now():
    return datetime.now(timezone.utc).isoformat()


class Engagement:
    def __init__(self, base, name):
        # Fail closed on a name that would escape <base>: it is joined onto the
        # base dir, so `../escaped`, `a/b`, a drive/NUL char, or `.`/`..` write
        # state.json and evidence/ outside the engagement (#279).
        if not isinstance(name, str) or not name or name in (".", "..") \
                or any(c in name for c in "/\\:\x00"):
            raise ValueError(f"invalid engagement name {name!r} (no separators, not empty, not . or ..)")
        self.dir = os.path.join(os.path.expanduser(base), name)
        self.name = name
        os.makedirs(os.path.join(self.dir, "evidence"), exist_ok=True)
        self.state_path = os.path.join(self.dir, "state.json")
        self.log_path = os.path.join(self.dir, "engine.log")
        self.state = self._load()
        self.state.setdefault("rejected", [])

    DEFAULTS = {"targets": [], "surface": [], "tested": [], "candidates": [], "confirmed": [],
                "coverage": {}, "coverage_by_item": {}, "identities": []}

    def _fresh_defaults(self):
        # Fresh copies — never alias the mutable class-level DEFAULTS into instance state.
        return {k: (dict(v) if isinstance(v, dict) else list(v)) for k, v in self.DEFAULTS.items()}

    def _load(self):
        if os.path.isfile(self.state_path):
            s = json.load(open(self.state_path, encoding="utf-8"))
            for k, v in self._fresh_defaults().items():   # forward-compat with pre-ledger engagements
                s.setdefault(k, v)
            return s
        return {"name": self.name, "created": _now(), "phase": "init", **self._fresh_defaults()}

    def save(self):
        tmp = self.state_path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(self.state, f, indent=2)
            f.flush()
            os.fsync(f.fileno())   # durable before rename: a crash mid-save can't leave truncated state (#292)
        os.replace(tmp, self.state_path)

    def log(self, msg):
        line = f"{_now()}  {msg}"
        with open(self.log_path, "a", encoding="utf-8") as f:
            f.write(line + "\n")
        try:
            print("  " + msg, flush=True)
        except UnicodeEncodeError:
            # A non-UTF-8 console (Windows cp1252) must not crash the run; the
            # full line is already in the UTF-8 log file.
            print("  " + msg.encode("ascii", "replace").decode("ascii"), flush=True)

    # ---- phase ----
    def set_phase(self, phase):
        self.state["phase"] = phase
        self.save()

    # ---- surface (discovered, scope-checked endpoints/params) ----
    def add_surface(self, items):
        # The identity dimension is part of the dedup tuple: the SAME endpoint
        # re-queued under a new credential (identity != "anon") is a distinct work
        # item, not a collapsed "already seen". Absent identity normalises to "anon".
        seen = {(s["url"], s.get("param", ""), s.get("vuln_class", ""), s.get("identity") or "anon")
                for s in self.state["surface"]}
        added = 0
        for it in items:
            key = (it["url"], it.get("param", ""), it.get("vuln_class", ""), it.get("identity") or "anon")
            if key not in seen:
                self.state["surface"].append(it)
                seen.add(key)
                added += 1
        self.save()
        return added

    def worklist(self):
        """Ranked, not-yet-tested surface items."""
        tested = set(self.state["tested"])
        items = [s for s in self.state["surface"] if self._key(s) not in tested]
        return sorted(items, key=lambda s: -s.get("priority", 0))

    @staticmethod
    def _key(s):
        # Identity-aware, but backward compatible: an anonymous/identity-less item
        # keeps its historical `url|param|class` key byte-for-byte (so persisted
        # state, the legacy coverage dict, and memory._parse_key all still resolve).
        # Only a non-anon identity appends a 4th field.
        base = f"{s['url']}|{s.get('param','')}|{s.get('vuln_class','')}"
        ident = s.get("identity") or ""
        return f"{base}|{ident}" if ident and ident != "anon" else base

    def mark_tested(self, item, candidate=None, coverage=None, note=""):
        k = self._key(item)
        if k not in self.state["tested"]:
            if candidate is not None:
                candidate["ts"] = _now()
                self.state["candidates"].append(candidate)
            self.state["tested"].append(k)
            if coverage is not None:
                self._set_item_coverage(item, coverage, note)
            self.save()

    # ---- findings ----
    def add_candidate(self, finding):
        finding["ts"] = _now()
        self.state["candidates"].append(finding)
        self.save()

    def confirm(self, finding, verdict):
        finding = {**finding, "verdict": verdict, "confirmed_ts": _now()}
        self.state["confirmed"].append(finding)
        self.save()

    # ---- capability ledger (the engine's answer to chain-discipline Mechanic 1) ----
    # A credential/token/role captured mid-engagement is a NEW vantage point, not a
    # result. The ledger records that it exists so the re-scan phase can act on it;
    # without a field to represent "a new identity now exists", the state machine
    # could never re-test a 403 under it (the gap Track B closes).
    def add_identity(self, name, source="", note=""):
        """Record a captured identity. Dedup by name; returns True if newly added."""
        if not name or name == "anon":
            return False
        if any(i.get("name") == name for i in self.state["identities"]):
            return False
        self.state["identities"].append(
            {"name": name, "source": source, "note": note, "captured_at": _now()})
        self.save()
        return True

    def identity_names(self):
        return [i.get("name") for i in self.state["identities"] if i.get("name")]

    def mark_auth_gated(self, item, status):
        """Tag a surface item as auth-denied (401/403) so re-scan can find it later.
        Stored on the item itself — the dedup key is unchanged, this is a side-note."""
        for s in self.state["surface"]:
            if self._key(s) == self._key(item):
                s["last_status"] = status
        self.save()

    def auth_gated_items(self):
        """Anon-identity surface items that came back auth-denied — the re-scan targets.
        An item already blocked (coverage verdict) counts too."""
        by_item = self.state.get("coverage_by_item", {})
        out = []
        for s in self.state["surface"]:
            if (s.get("identity") or "anon") != "anon":
                continue   # only re-queue from the anonymous baseline
            gated = s.get("last_status") in (401, 403)
            if not gated:
                rec = by_item.get(self._key(s)) or {}
                gated = rec.get("verdict") == "blocked"
            if gated:
                out.append(s)
        return out

    def requeue_under_identity(self, name):
        """Clone every auth-gated baseline item under `name` so the worklist re-tests
        it with the new credential. Returns the number of new work items added."""
        clones = []
        for s in self.auth_gated_items():
            clone = {"url": s["url"], "param": s.get("param", ""),
                     "vuln_class": s.get("vuln_class", ""), "identity": name,
                     "source": s.get("source", ""),
                     "note": f"re-scan under '{name}' (was {s.get('last_status', 'blocked')} as anon)",
                     # bias re-scans high: a previously-closed door now openable is prime
                     "priority": s.get("priority", 0) + 30}
            clones.append(clone)
        return self.add_surface(clones) if clones else 0

    # ---- coverage ledger (writer: hunt) ----
    # A count of tested items cannot answer "which classes were never tried on
    # host X". This can, and the report renders its caveats from it.
    def _set_item_coverage(self, item, verdict, note):
        from closure import VERDICTS
        if verdict not in VERDICTS:
            raise ValueError(f"unknown coverage verdict {verdict!r}; expected one of {sorted(VERDICTS)}")
        self.state["coverage_by_item"][self._key(item)] = {
            "verdict": verdict, "note": note, "ts": _now()}

    def record_coverage(self, item, verdict, note=""):
        self._set_item_coverage(item, verdict, note)
        self.save()

    def evidence_path(self, fname):
        return os.path.join(self.dir, "evidence", fname)

    # ---- progress ----
    def summary(self):
        return {"surface": len(self.state["surface"]), "tested": len(self.state["tested"]),
                "candidates": len(self.state["candidates"]), "confirmed": len(self.state["confirmed"]),
                "phase": self.state["phase"]}


def _selftest():
    import tempfile, shutil
    d = tempfile.mkdtemp()
    try:
        e = Engagement(d, "demo")
        assert e.add_surface([{"url": "http://t/a", "param": "id", "vuln_class": "idor", "priority": 5},
                              {"url": "http://t/a", "param": "id", "vuln_class": "idor"}]) == 1  # dedup
        e.add_surface([{"url": "http://t/b", "param": "q", "vuln_class": "xss", "priority": 9}])
        wl = e.worklist()
        assert wl[0]["url"] == "http://t/b"            # higher priority first
        e.mark_tested(wl[0])
        assert all(s["url"] != "http://t/b" or s.get("param") != "q" for s in e.worklist())
        e.add_candidate({"url": "http://t/a", "vuln_class": "idor", "evidence": "x"})
        e.confirm(e.state["candidates"][0], {"real": True})
        # resume: a fresh handle on the same dir sees persisted state
        e2 = Engagement(d, "demo")
        assert e2.summary() == {"surface": 2, "tested": 1, "candidates": 1, "confirmed": 1, "phase": "init"}

        # --- identity dimension (Track B) ---
        gated = {"url": "http://t/admin", "param": "", "vuln_class": "idor", "priority": 7}
        e2.add_surface([gated])
        e2.mark_tested(gated, coverage="clean")           # anon: tested, came back denied
        e2.mark_auth_gated(gated, 403)
        assert e2.auth_gated_items() and e2.auth_gated_items()[0]["url"] == "http://t/admin"
        assert e2.add_identity("admin", source="idor@/leak") is True
        assert e2.add_identity("admin") is False          # dedup by name
        assert e2.identity_names() == ["admin"]
        assert e2.requeue_under_identity("admin") == 1     # the 403 item, re-queued
        # the anon item and its admin re-scan are DISTINCT keys, not collapsed
        anon_key = Engagement._key(gated)
        admin_key = Engagement._key({**gated, "identity": "admin"})
        assert anon_key != admin_key
        assert anon_key in e2.state["tested"] and admin_key not in e2.state["tested"]
        assert admin_key in {Engagement._key(s) for s in e2.worklist()}   # re-scan is pending work
        assert e2.requeue_under_identity("admin") == 0     # idempotent — already queued
        print("state.py self-test: PASS")
    finally:
        shutil.rmtree(d)


if __name__ == "__main__":
    _selftest()
