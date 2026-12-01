#!/usr/bin/env python3
"""
engine.py — autonomous engagement orchestrator.

Deterministic control flow (scope, state, dispatch, ranking, dedup, reporting);
LLM only for recon/hunt/validate. Phases:

  scope -> recon -> rank -> hunt -> validate -> report

Scope is enforced in code at every boundary: recon discoveries are filtered to
in-scope hosts, and no hunt agent is ever dispatched at an out-of-scope target.
State is persisted after every step, so a run is auditable and resumable.

  python3 engine/engine.py --scope engine/engagement.example.json --mock        # dry-run the flow (no agents)
  python3 engine/engine.py --scope my-engagement.json --max-hunts 8             # live (needs Burp + claude budget)
  python3 engine/engine.py --scope my-engagement.json --phases hunt,validate,report   # resume later phases
"""
import argparse
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from scope import Scope            # noqa: E402
from state import Engagement       # noqa: E402
import agent as A                  # noqa: E402
import memory                     # noqa: E402  (autopilot ledger; import-isolated)
import closure                    # noqa: E402  (coverage ledger / closure gate)
import verifier                   # noqa: E402  (deterministic evidence capture + corroboration; never gates)
import attack_metrics             # noqa: E402  (leak-proof generic metrics; opt-in, counters only)

# deterministic priority by class (impact-ish); used by rank. Keep in sync with
# skill_map.CLASS_SKILL so every routed class gets a sensible (non-default) weight.
CLASS_WEIGHT = {"rce": 100, "sqli": 90, "deserialization": 88, "ssti": 88,
                "jwt-crypto": 88, "ato": 88, "ssrf": 85, "auth-bypass": 85, "idor": 80,
                "lfi": 78, "k8s": 78, "xxe": 75, "forgot-password": 75, "cache-poison": 72,
                "cicd": 72, "host-header": 70, "http-smuggling": 70, "fintech-graphql": 70,
                "subdomain-takeover": 70, "llm-ai": 70, "mfa": 70, "nosqli": 68,
                "file-upload": 68, "cloud-misconfig": 65, "graphql": 65, "saml": 65,
                "oauth": 62, "websocket": 60, "brute-force": 60, "ldap": 60,
                "race-condition": 58, "business-logic": 58, "xss": 55, "spa-api": 55,
                "rag-vector": 55, "shadow-api": 52, "csrf": 50, "captcha-bypass": 48,
                "cors": 45, "open-redirect": 40, "clickjacking": 38, "secret": 35,
                "info-leak": 30, "tls-network": 30, "html-injection": 30,
                "exceptional-conditions": 30, "ntlm-info": 25}
# OSINT (subdomain/asset enum) is a SEPARATE concern (Claude-OSINT) — not in the engine flow.
# DEFAULT = recon -> rank -> map (deterministic, ~free): map the surface to the skill arsenal and
# SHOW it. The operator focuses their effort from there. hunt/validate/report are OPT-IN (--hunt).
ALL_PHASES = ["recon", "rank", "map", "hunt", "rescan", "validate", "report"]
DEFAULT_PHASES = ["recon", "rank", "map"]
# A finding can hand you a credential/token/role. These classes are the usual
# sources — advisory only: the engine re-scans on an EXPLICIT verdict `capability`
# field, never by guessing from the class (keeps the control flow deterministic).
CAPABILITY_CLASSES = {"auth-bypass", "idor", "jwt-crypto", "ato", "mfa",
                      "forgot-password", "shadow-api", "info-leak", "secret"}


class Engine:
    def __init__(self, scope_path, base, model, max_hunts, max_turns, timeout, mock=False,
                 allow_intrusive=False, parallel=3, expand=False, use_memory=False,
                 use_metrics=False):
        self.scope = Scope.load(scope_path)
        state_base = os.path.join(base, ".mock") if mock else base
        self.eng = Engagement(state_base, self.scope.name)
        self.model, self.max_hunts = model, max_hunts
        self.max_turns, self.timeout, self.mock = max_turns, timeout, mock
        self.allow_intrusive = allow_intrusive
        self.expand = expand
        self.parallel = max(1, parallel)
        self.use_memory = use_memory and not mock
        self.use_metrics = use_metrics and not mock
        self.eng.log(f"engine start | scope={self.scope.name} in={self.scope.in_scope} "
                     f"out={self.scope.out_of_scope} seeds={self.scope.seeds} mock={mock} "
                     f"intrusive={'ALLOWED' if allow_intrusive else 'READ-ONLY (default)'}")
        for w in getattr(self.scope, "warnings", []):
            self.eng.log(f"scope: warning: {w}")

    # ---------------- rules of engagement (injected into every agent) ----------------
    def _roe(self):
        hosts = ", ".join(self.scope.in_scope)
        roe = ("RULES OF ENGAGEMENT (mandatory — authorized SOW):\n"
               f"- SCOPE: ONLY these hosts are in scope: {hosts}. NEVER send a request to ANY other host "
               "(no third-party APIs / CDNs / SaaS such as emailjs, salesforce, google, etc.), even to 'prove' a "
               "finding. If proof would require touching an out-of-scope host/service, DO NOT do it — report the "
               "finding but set proof_note='would require out-of-scope action (NOT performed)'.\n"
               "- A bare domain rule (example.com) covers that domain AND all its subdomains; *.example.com "
               "covers subdomains only; re: rules are regexes matched against the host.\n")
        if self.scope.out_of_scope:
            # The code gate denies these (deny wins), but the agent follows links and builds its
            # own requests — it must be told the exclusions, or a host under an in-scope bare domain
            # (admin.example.com under example.com) looks fair game and is only caught after the fact.
            roe += (f"- EXCLUDED: these hosts are explicitly OUT of scope even when an in-scope rule above "
                    f"would cover them (exclusions win): {', '.join(self.scope.out_of_scope)}. "
                    "NEVER send any request to them.\n")
        if not self.allow_intrusive:
            roe += ("- READ-ONLY / NON-DESTRUCTIVE: do NOT perform any state-changing or intrusive action — no sending "
                    "emails, no writes/updates/deletes, no cache purge/revalidate, no account creation, no spam, no "
                    "flooding/DoS, and do NOT exercise exposed credentials. Demonstrate a finding with the minimum safe, "
                    "read-only evidence (SHOW that something is exposed; do NOT use it). A finding you cannot demonstrate "
                    "safely read-only -> report it with proof_note='requires intrusive validation (NOT performed)'.\n")
        else:
            roe += "- Intrusive actions are AUTHORIZED for this run; still prefer the least-impactful PoC and log what you did.\n"
        return roe

    def _scope_audit(self, f):
        """Deterministic safety net: which out-of-scope hosts did the agent's PoC touch?"""
        blob = " ".join([str(f.get("request", "")), str(f.get("evidence", "")),
                         " ".join(f.get("hosts_contacted") or [])])
        # Capture the whole authority (up to / ? # or whitespace), not just the
        # leading label run — a URL can hide its real connect host behind userinfo
        # (`inscope@evil.com`), a backslash, or an IPv6 literal, and the old
        # `[A-Za-z0-9.\-]+` pattern truncated there and missed it (#277). in_scope_host
        # resolves each authority the same way the request would (fails closed on a
        # host it cannot parse), so an unparseable or off-scope authority is flagged.
        hosts = set(re.findall(r'https?://([^\s/?#]+)', blob)) | set(f.get("hosts_contacted") or [])
        return sorted({h for h in hosts if h and not self.scope.in_scope_host(h)})

    # ---------------- osint (deterministic scope expansion) ----------------
    def osint(self):
        self.eng.set_phase("osint")
        if self.mock:
            self.eng.state["targets"] = [{"host": "localhost", "url": s, "status": 200, "tech": []}
                                         for s in self.scope.seeds]
            self.eng.save(); self.eng.log(f"osint(mock): {len(self.eng.state['targets'])} target(s)")
            return
        import osint as O  # subdomain/asset enum -> live-host + tech map (subfinder/assetfinder/crt.sh + curl)
        targets = O.osint(self.scope, log=self.eng.log)
        self.eng.state["targets"] = targets
        self.eng.save()
        self.eng.log(f"osint: {len(targets)} live in-scope target(s) -> recon")

    # ---------------- OSINT->recon bridge (opt-in --expand) ----------------
    def _expand_scope(self):
        """OPT-IN bridge: enumerate subdomains via the (separate) osint module, probe liveness,
        and set seeds to every LIVE in-scope host so recon runs on each. Off by default — OSINT is
        a separate concern (Claude-OSINT); this just ingests its result when you want one tool to do
        it. The apex alone is usually a marketing page; the real surface is on subdomains."""
        import osint as O
        from urllib.parse import urlparse
        subs = set()
        for apex in O.enumeration_roots(self.scope):
            subs |= O.enumerate_subdomains(apex, log=self.eng.log)
        in_scope = [s for s in sorted(subs) if self.scope.in_scope_host(s)]
        self.eng.log(f"expand: {len(subs)} subdomain(s) -> {len(in_scope)} in scope; probing liveness...")
        live, _ = O.probe_hosts(in_scope, log=self.eng.log, scope=self.scope)
        new_seeds = sorted({t["url"] for t in live if t.get("url")})
        if new_seeds:
            self.scope.seeds = new_seeds
            self.eng.log(f"expand: recon will run on {len(new_seeds)} live host(s): "
                         + ", ".join(urlparse(u).hostname for u in new_seeds[:10]))

    # ---------------- recon (deterministic, SPA-aware, per target) ----------------
    def recon(self):
        self.eng.set_phase("recon")
        if self.mock:
            items = []
            for seed in self.scope.seeds:
                items += [it for it in MOCK_RECON.get(seed, []) if self.scope.in_scope_host(it.get("url", ""))]
            self.eng.add_surface(items)
            self.eng.log(f"recon(mock): {len(items)} item(s)")
            return
        if self.expand:
            self._expand_scope()
        import recon as R, osint as O  # deterministic recon: service/tech + endpoints + secrets + params
        from urllib.parse import urlparse
        # service / tech fingerprint of the seed target(s) — per-target (NOT subdomain enum)
        seed_hosts = sorted({urlparse(s).hostname for s in self.scope.seeds if urlparse(s).hostname})
        seed_hosts = [h for h in seed_hosts if self.scope.in_scope_host(h)]   # don't probe out-of-scope seeds (#274)
        tech, _ = O.probe_hosts(seed_hosts, log=self.eng.log, scope=self.scope)
        self.eng.state["targets"] = tech
        self.eng.save()
        for t in tech:
            self.eng.log(f"recon: service {t.get('host')} [{t.get('status')}] · {', '.join(t.get('tech', [])) or 'tech?'}")
        plat = R.platform_recon(self.scope, log=self.eng.log)        # .well-known / Firebase / OAuth / robots
        api = R.openapi_recon(self.scope, log=self.eng.log, allow_intrusive=self.allow_intrusive)          # OpenAPI schema -> categorized + auth-sweep
        endpoints, oos = R.spa_recon(self.scope, log=self.eng.log)   # current API endpoints + JS secrets
        params = R.gather_params(self.scope, log=self.eng.log)       # all input parameters (gau historical)
        # categorize every (endpoint | param) into its applicable attack classes, expand to work units
        expanded = list(api) + list(plat)                            # api + platform items are already categorized
        for it in endpoints:
            for cls in R.classify_all(it):
                e = dict(it); e["vuln_class"] = cls; e.pop("vuln_classes", None); expanded.append(e)
        for it in params:
            for cls in R.classes_for_param(it.get("param", ""), it.get("url", "")):
                e = dict(it); e["vuln_class"] = cls; expanded.append(e)
        added = self.eng.add_surface(expanded)
        if oos:
            self.eng.log(f"recon: {len(oos)} out-of-scope host(s) seen, NOT tested: {', '.join(oos[:8])}")
        self.eng.log(f"recon: {len(api)} api + {len(plat)} platform + {len(endpoints)} endpoint + "
                     f"{len(params)} param -> {added} categorized (target,class) work unit(s)")

    # ---------------- rank ----------------
    def rank(self):
        self.eng.set_phase("rank")
        for s in self.eng.state["surface"]:
            base = CLASS_WEIGHT.get(s.get("vuln_class", ""), 20)
            s["priority"] = base + (5 if s.get("param") else 0) + (55 if s.get("source") == "secret" else 0)
        self.eng.save()
        wl = self.eng.worklist()
        self.eng.log(f"rank: {len(wl)} item(s) prioritized; top: "
                     + ", ".join(f"{s['vuln_class']}@{s['url']}" for s in wl[:3]))

    # ---------------- map (arsenal categorization — the default deliverable) ----------------
    def map(self):
        """Categorize the surface against the skill arsenal and SHOW it: per target ->
        applicable hunt-* skill(s) + first curl. This is where the operator focuses; the
        engine does NOT auto-test by default (run with --hunt to spend agents)."""
        self.eng.set_phase("map")
        import skill_map as SM
        from collections import OrderedDict
        tech = sorted({t for tg in self.eng.state.get("targets", []) for t in tg.get("tech", [])})
        groups = OrderedDict()
        for s in sorted(self.eng.state["surface"], key=lambda z: -z.get("priority", 0)):
            key = (s["url"], s.get("param", ""))
            g = groups.setdefault(key, {"classes": [], "src": s.get("source", "")})
            if s["vuln_class"] not in g["classes"]:
                g["classes"].append(s["vuln_class"])
        tech_sk = SM.tech_skills(tech)
        lines = [f"# Arsenal map — {self.scope.name}", "",
                 f"**Service / tech:** {', '.join(tech) or '?'}  ",
                 f"**Tech-wide skills:** {', '.join('`'+s+'`' for s in tech_sk) or 'none'}  ",
                 f"**Attack surface:** {len(groups)} target(s). For each: applicable skill(s) + the first curl.",
                 "", "> Active testing is curl-first; Burp MCP only for OOB/blind/fuzzing. "
                 "Run the engine with `--hunt` to auto-test these with agents (skills-off, parallel).", ""]
        self.eng.log(f"map: ARSENAL — tech-skills: {', '.join(tech_sk) or 'none'} | {len(groups)} target(s):")
        for (url, param), g in groups.items():
            label = param if param else "(endpoint)"
            per = "  ".join(f"{c}→{','.join(SM.skills_for(c))}" for c in g["classes"])
            self.eng.log(f"map:   {label:16.16s} {url[:42]:42.42s}  {per}")
            lines.append(f"## `{label}`  —  {', '.join(g['classes'])}")
            lines.append(f"- **URL:** `{url}`" + (f"  ·  source: {g['src']}" if g["src"] else ""))
            for c in g["classes"]:
                lines.append(f"- **{c}** → {', '.join('`'+s+'`' for s in SM.skills_for(c))}  ·  "
                             f"`{SM.probe_for(c, url, param)}`")
            lines.append("")
        # Advisory: rank classes by this stack's recorded hit-rate (opt-in, read-only).
        # It ranks hypotheses for the operator — it NEVER auto-fires, and scope, the
        # corroborator, and the 7-Q gate still apply downstream exactly as before.
        if self.use_metrics:
            try:
                ranked = attack_metrics.rank(attack_metrics._stack_sig(tech))
                if ranked:
                    lines += ["", "## Suggested focus — by past hit-rate on this stack (advisory, not auto-run)", ""]
                    for r in ranked[:10]:
                        tq = "" if r["technique"] in ("", "none") else f" / {r['technique']}"
                        lines.append(f"- **{r['vuln_class']}**{tq} — "
                                     f"hit-rate {r['hit_rate']:.0%} ({r['successes']}/{r['attempts']})")
                        self.eng.log(f"map: suggest {r['vuln_class']}{tq} "
                                     f"(hit-rate {r['hit_rate']:.0%}, {r['successes']}/{r['attempts']})")
            except Exception as e:
                self.eng.log(f"metrics: ranking skipped ({e})")
        path = os.path.join(self.eng.dir, "arsenal.md")
        open(path, "w", encoding="utf-8").write("\n".join(lines))
        self.eng.log(f"map: wrote arsenal map -> {path}  ← focus your 20% here (or run --hunt to auto-test)")

    # ---------------- parallel runner ----------------
    def _run_parallel(self, fn, items):
        """Run fn(item) across self.parallel workers; yield (item, result) as each finishes.
        Workers do only the slow agent call (NO state mutation); the caller serializes all
        state writes, so there's no race on state.json."""
        if self.parallel <= 1 or len(items) <= 1:
            for it in items:
                try:
                    result = fn(it)
                except Exception as e:
                    self.eng.log(f"  worker error on {it.get('url')}: {e}")
                    result = {}
                yield it, result
            return
        from concurrent.futures import ThreadPoolExecutor, as_completed
        with ThreadPoolExecutor(max_workers=self.parallel) as ex:
            futs = {ex.submit(fn, it): it for it in items}
            for fut in as_completed(futs):
                it = futs[fut]
                try:
                    yield it, fut.result()
                except Exception as e:
                    self.eng.log(f"  worker error on {it.get('url')}: {e}")
                    yield it, {}

    def _tech(self):
        """Sorted union of tech fingerprints across recon targets (the stack signature source)."""
        return sorted({t for tg in self.eng.state.get("targets", []) for t in tg.get("tech", [])})

    # ---------------- hunt ----------------
    def hunt(self):
        self.eng.set_phase("hunt")
        wl = self.eng.worklist()[: self.max_hunts]
        todo = []
        tech = self._tech()
        for it in wl:
            if not self.scope.in_scope_host(it["url"]):     # belt-and-suspenders scope gate
                self.eng.log(f"hunt: REFUSING out-of-scope {it['url']} ({self.scope.reject_reason(it['url'])})")
                self.eng.mark_tested(it, coverage="out_of_scope",
                                     note=self.scope.reject_reason(it["url"]))
                continue
            if self.use_memory:
                d = memory.skip_decision(memory._host(it["url"]), tech, it)
                if d["skip"]:
                    self.eng.log(f"hunt: skipped via ledger ({d['reason']}): "
                                 f"{it.get('vuln_class')}@{it['url']}")
                    if d["carry"]:
                        self.eng.confirm(d["carry"], d["carry"]["verdict"])
                    self.eng.mark_tested(it, coverage="finding" if d["carry"] else "clean")
                    continue
            todo.append(it)
        self.eng.log(f"hunt: testing {len(todo)} item(s), {self.parallel} at a time")
        caps = []
        for it, f in self._run_parallel(self._hunt_agent, todo):
            cap = self._record_result(it, f, phase="hunt")
            if cap:
                caps.append((it, cap))
        self._absorb_capabilities(caps)

    # ---------------- per-result handling (shared by hunt + rescan) ----------------
    def _record_result(self, it, f, phase="hunt"):
        """Record one (item, verdict) outcome into state. Returns a captured-identity
        dict {name, note} when the finding declares a new credential/token/role, else
        None. Identical coverage semantics for hunt and rescan — a re-scan finding is
        a finding like any other."""
        if f and f.get("rate_limited"):
            self.eng.log(f"{phase}: ⚠ claude usage limit hit — remaining results may be partial")
        if (not f) or f.get("errored"):
            # Not actually tested (agent hard error / worker exception): do NOT mark
            # tested, so the item stays on the worklist and is retried on the next run.
            reason = (f or {}).get("error", "worker-exception")
            self.eng.log(f"{phase}: ⚠ NOT tested ({reason}) — left on worklist: "
                         f"{it.get('vuln_class')}@{it.get('url')}")
            # blocked is NOT covered — it ships as a caveat until it is retried
            self.eng.record_coverage(it, "blocked", reason)
            return None
        if f.get("vulnerable"):
            oos = self._scope_audit(f)
            cand = {"url": it["url"], "param": it.get("param", ""), "vuln_class": it.get("vuln_class"),
                    "identity": it.get("identity") or "anon",
                    "severity": f.get("severity", "unknown"), "evidence": f.get("evidence", ""),
                    "request": f.get("request", ""), "proof_note": f.get("proof_note", ""),
                    "scope_warning": oos or None}
            self.eng.mark_tested(it, candidate=cand, coverage="finding")
            # Deterministic, read-only evidence capture (never gates promotion).
            # Best-effort: a capture failure must never break the hunt.
            if not getattr(self, "mock", True):
                try:
                    verifier.capture_exchange(cand, verifier.default_fetch, self.scope)
                    self.eng.save()
                except Exception as e:
                    self.eng.log(f"verifier: capture skipped ({e})")
            who = "" if (it.get("identity") or "anon") == "anon" else f" [as {it['identity']}]"
            self.eng.log((f"{phase}: ⚠ CANDIDATE {cand['vuln_class']} @ {it['url']}{who} — PoC touched OUT-OF-SCOPE "
                          f"host(s): {', '.join(oos)} (flagged)") if oos
                         else f"{phase}: CANDIDATE {cand['vuln_class']} @ {it['url']}{who}")
            return self._capability_from(f)
        # not vulnerable: mark clean, and remember an auth-denial so re-scan can target it
        self.eng.mark_tested(it, coverage="clean")
        status = f.get("status")
        if status in (401, 403) and (it.get("identity") or "anon") == "anon":
            self.eng.mark_auth_gated(it, status)
            self.eng.log(f"{phase}: {it.get('vuln_class')}@{it['url']} → {status} (auth-gated; a captured identity would re-scan it)")
        else:
            self.eng.log(f"{phase}: nothing on {it.get('vuln_class')}@{it['url']}")
        return None

    @staticmethod
    def _capability_from(f):
        """A finding yields a new identity ONLY when the agent explicitly declares one
        in its verdict (`capability`). The engine does not re-guess 'is this a credential?'
        from vuln_class — that semantic judgment lives with the hunting agent and the
        chain-discipline skill, and arrives here as data."""
        cap = f.get("capability")
        if isinstance(cap, str) and cap.strip():
            return {"name": cap.strip(), "note": ""}
        if isinstance(cap, dict):
            name = cap.get("identity") or cap.get("name") or cap.get("role")
            if name:
                return {"name": name, "note": cap.get("note", "")}
        return None

    def _absorb_capabilities(self, caps):
        """Log each newly-captured identity, then (re-)queue every auth-gated baseline
        item under every known identity. Requeue runs AFTER all results are recorded so
        every 401/403 seen this pass is visible to it."""
        for it, cap in caps:
            src = f"{it.get('vuln_class','')}@{it['url']}"
            if self.eng.add_identity(cap["name"], source=src, note=cap.get("note", "")):
                self.eng.log(f"hunt: ★ captured identity '{cap['name']}' from {src} — "
                             f"chain-discipline: re-scanning the gated surface under it")
        for name in self.eng.identity_names():
            n = self.eng.requeue_under_identity(name)
            if n:
                self.eng.log(f"rescan: queued {n} previously auth-gated item(s) under '{name}'")

    # ---------------- rescan (chain-discipline Mechanic 2 as a phase) ----------------
    def rescan(self):
        """Once an identity is captured, re-test the previously auth-gated surface under
        it — the step an agent 'means to do' but forgets. Loops so a credential found
        DURING a re-scan (a deeper hop) drives its own re-scan: real multi-hop chaining,
        bounded so it always terminates."""
        self.eng.set_phase("rescan")
        if not self.eng.identity_names():
            self.eng.log("rescan: no captured identities this run — nothing to re-scan")
            return
        MAX_ROUNDS = 6   # chain-depth bound: each round tests one wave of re-queued items
        for rnd in range(1, MAX_ROUNDS + 1):
            wl = [it for it in self.eng.worklist()
                  if (it.get("identity") or "anon") != "anon"][: self.max_hunts]
            if not wl:
                break
            self.eng.log(f"rescan: round {rnd} — {len(wl)} item(s) under identit(ies) "
                         f"{self.eng.identity_names()}")
            todo = []
            for it in wl:
                if self.scope.in_scope_host(it["url"]):
                    todo.append(it)
                else:
                    self.eng.mark_tested(it, coverage="out_of_scope",
                                         note=self.scope.reject_reason(it["url"]))
            caps = []
            for it, f in self._run_parallel(self._hunt_agent, todo):
                cap = self._record_result(it, f, phase="rescan")
                if cap:
                    caps.append((it, cap))
            self._absorb_capabilities(caps)
        else:
            self.eng.log(f"rescan: reached depth cap ({MAX_ROUNDS} rounds) — stopping")

    def _hunt_agent(self, it):
        if self.mock:
            ident = it.get("identity") or "anon"
            # identity-specific fixture wins; fall back to the anon (2-tuple) result
            return (MOCK_HUNT.get((it["url"], it.get("vuln_class"), ident))
                    or MOCK_HUNT.get((it["url"], it.get("vuln_class")), {"vulnerable": False}))
        import skill_map as SM
        tech = sorted({t for tg in self.eng.state.get("targets", []) for t in tg.get("tech", [])})
        skills = SM.skills_for(it.get("vuln_class", "")) + SM.tech_skills(tech)
        if it.get("identity") and it["identity"] != "anon":
            skills = skills + ["chain-discipline"]
        probe = SM.probe_for(it.get("vuln_class", ""), it["url"], it.get("param"))
        # Re-scan context: a previous finding handed us this identity. Tell the agent to
        # authenticate AS it (using the credential/token that finding produced) before re-testing.
        ident_note = ""
        if it.get("identity") and it["identity"] != "anon":
            src = next((i.get("source", "") for i in self.eng.state.get("identities", [])
                        if i.get("name") == it["identity"]), "")
            ident_note = (f"RE-SCAN under the captured identity `{it['identity']}` (obtained earlier from "
                          f"{src or 'a prior finding'}). First authenticate as that identity using the "
                          f"credential/token/cookie that finding produced, THEN re-test this endpoint — it "
                          f"was denied (401/403) anonymously, so the question is whether it opens up now. ")
        task = (self._roe() + "\n"
                f"TASK: Test {it['url']} (parameter `{it.get('param','')}`) for {it.get('vuln_class')}, strictly "
                f"within the rules of engagement above. {ident_note}Apply the methodology of: {', '.join(skills)}. "
                f"curl-FIRST: use curl for your requests; use the Burp MCP tools ONLY if you genuinely need "
                f"OOB/blind/fuzzing (e.g. Collaborator for blind SSRF/XXE). Starter probe: {probe} . "
                f"Only claim a vulnerability if you can DEMONSTRATE real, exploitable impact (not mere reflection, "
                f"an error, or a permissive header) using ONLY in-scope, read-only actions. "
                f"If your request was denied, report the HTTP status. If this finding hands you a NEW "
                f"credential/token/session/role (a capability the engagement did not already hold), declare it "
                f"so the engine re-scans the gated surface under it (chain-discipline). "
                f"End with a fenced ```json``` object: "
                f'{{"vulnerable":true|false,"severity":"low|medium|high|critical","evidence":"<what proves it>",'
                f'"request":"<the winning request>","hosts_contacted":["every host you sent a request to"],'
                f'"status":<http status of your decisive request, or null>,'
                f'"capability":{{"identity":"<short name if this yields a new credential/token/role, else omit>",'
                f'"note":"<what it is / how to re-auth>"}},'
                f'"proof_note":"<empty, or why proof was limited by scope/read-only>"}}.')
        r = A.run_agent(task, model=self.model, max_turns=self.max_turns, timeout=self.timeout)
        if r.get("error"):
            self.eng.log(f"hunt agent error ({it['url']}): {r['error']}")
            # Hard error (timeout / rate-limit / parse / missing CLI): the item was NOT
            # actually tested. Flag it so the caller leaves it on the worklist for retry.
            return {"vulnerable": False, "errored": True, "error": r["error"],
                    "rate_limited": r["error"] == "rate-limited"}
        verdict = A.extract_json(r["result"])
        if not isinstance(verdict, dict) or not isinstance(verdict.get("vulnerable"), bool):
            # Agent ran but produced no usable verdict — inconclusive, not a real negative.
            self.eng.log(f"hunt: no usable verdict for {it['url']} — inconclusive, left for retry")
            return {"vulnerable": False, "errored": True, "error": "no-verdict"}
        return verdict

    # ---------------- validate ----------------
    def validate(self):
        self.eng.set_phase("validate")
        confirmed_keys = {self.eng._key(finding) for finding in self.eng.state["confirmed"]}
        finished_keys = confirmed_keys | set(self.eng.state["rejected"])
        pending = [candidate for candidate in self.eng.state["candidates"]
                   if self.eng._key(candidate) not in finished_keys]
        in_scope = []
        for candidate in pending:
            reason = self.scope.reject_reason(candidate["url"])
            if reason is not None:
                self.eng.log(f"validate: REFUSING {candidate['url']} ({reason})")
                continue
            in_scope.append(candidate)
        self.eng.log(f"validate: {len(in_scope)} candidate(s) to adversarially verify, {self.parallel} at a time")
        for c, v in self._run_parallel(self._validate_agent, in_scope):
            if not v or v.get("errored"):
                self.eng.log(f"validate: inconclusive {c['vuln_class']} @ {c['url']} — "
                             f"{(v or {}).get('reason', 'worker error')}")
            elif v.get("real"):
                if v.get("severity"):
                    c["severity"] = v["severity"]  # use the validator's CALIBRATED severity, not the hunt's
                # Deterministic corroboration tag (EVIDENCE, not a gate): pure, no
                # network, no effect on this confirm() decision. Tag rides into the
                # stored finding via confirm()'s copy. Best-effort.
                try:
                    verifier.corroborate(c)
                except Exception as e:
                    self.eng.log(f"verifier: corroborate skipped ({e})")
                self.eng.confirm(c, v)
                # Cross-engagement capture persists host/url — gated behind use_memory
                # (symmetry with the skip/read side). Default = nothing pooled across
                # engagements. Opt-in --use-memory keeps the ledger working as before.
                if not self.mock and self.use_memory:
                    try:
                        memory.record_finding(self.scope.name, memory._host(c["url"]), self._tech(), c, v)
                    except Exception as e:
                        self.eng.log(f"memory: capture skipped ({e})")
                self.eng.log(f"validate: CONFIRMED {c['vuln_class']} @ {c['url']} ({v.get('severity','')})"
                             + (f" ⚠ scope-flagged: {', '.join(c['scope_warning'])}" if c.get('scope_warning') else ''))
            else:
                self.eng.state["rejected"].append(self.eng._key(c))
                self.eng.save()
                self.eng.log(f"validate: rejected (false positive) {c['vuln_class']} @ {c['url']} — "
                             f"{(v or {}).get('reason', 'no verdict')}")

    def _validate_agent(self, c):
        if self.mock:
            return MOCK_VALIDATE.get((c["url"], c["vuln_class"]), {"real": False, "reason": "mock-default"})
        task = (self._roe() + "\n"
                f"Adversarially verify a claimed finding (be skeptical — default to false positive if unproven). "
                f"Claim: {c['vuln_class']} at {c['url']} (param `{c.get('param','')}`). "
                f"Reported evidence: {c.get('evidence','')[:400]}. "
                f"Independently re-test it WITHIN the rules of engagement above (in-scope + read-only only). If the only "
                f"proof would require an out-of-scope host or an intrusive action, treat the impact as UNPROVEN and lower "
                f"the severity. Is it a REAL, exploitable vulnerability or a false positive? "
                f"End with a fenced ```json``` object: "
                f'{{"real":true|false,"severity":"low|medium|high|critical","reason":"<why, incl. any scope/intrusive caveat>"}}.')
        r = A.run_agent(task, model=self.model, max_turns=self.max_turns, timeout=self.timeout)
        if r.get("error"):
            self.eng.log(f"validate agent error: {r['error']}")
            return {"real": False, "reason": f"verify error: {r['error']}", "errored": True}
        verdict = A.extract_json(r["result"])
        if not isinstance(verdict, dict) or not isinstance(verdict.get("real"), bool):
            return {"real": False, "reason": "no usable verdict", "errored": True}
        return verdict

    # ---------------- report ----------------
    def report(self):
        self.eng.set_phase("report")
        c = self.eng.state["confirmed"]
        s = self.eng.summary()
        cov = closure.evaluate(self.eng.state)
        lines = [f"# Engagement report — {self.scope.name}", "",
                 f"In scope: `{'`, `'.join(self.scope.in_scope)}`  ",
                 f"Surface mapped: {s['surface']} · tested: {s['tested']} · "
                 f"candidates: {s['candidates']} · **confirmed: {s['confirmed']}**  ",
                 f"Coverage: **{'complete' if cov['clean'] else 'INCOMPLETE'}** — {cov['reason']}", ""]
        if not c:
            lines += ["No confirmed findings.", ""]
        flagged = [f for f in c if f.get("scope_warning")]
        if flagged:
            lines += [f"> ⚠️ **{len(flagged)} finding(s) flagged: PoC referenced an out-of-scope host — "
                      f"review before reporting to the client.**", ""]
        for i, f in enumerate(c, 1):
            block = [f"## {i}. {f.get('vuln_class','?').upper()} — {f.get('severity','?')}",
                     f"- **URL:** `{f['url']}`" + (f" (param `{f['param']}`)" if f.get("param") else "")]
            if f.get("scope_warning"):
                block.append(f"- ⚠️ **SCOPE WARNING:** PoC referenced out-of-scope host(s): "
                             f"`{'`, `'.join(f['scope_warning'])}` — verify the in-scope finding holds without them.")
            if f.get("proof_note"):
                block.append(f"- **Proof note:** {f['proof_note']}")
            block += [f"- **Evidence:** {f.get('evidence','')}",
                      f"- **Request:** `{f.get('request','')}`",
                      f"- **Verifier:** {f.get('verdict',{}).get('reason','')}"]
            if f.get("corroboration"):
                block.append(f"- **Corroboration (deterministic, not a gate):** "
                             f"{f['corroboration']} — {f.get('corroboration_signal','')}")
            ex = f.get("exchange") or {}
            if ex.get("replayed"):
                block.append(f"- **Captured exchange:** `{ex.get('request_line','')}` → "
                             f"HTTP {ex.get('status','?')}"
                             + (f", Location: `{ex['location']}`" if ex.get("location") else ""))
            block.append("")
            lines += block
        # Coverage caveats are generated from the ledger, never hand-written.
        lines += ["", closure.render_caveats(self.eng.state, cov)]
        path = os.path.join(self.eng.dir, "report.md")
        open(path, "w", encoding="utf-8").write("\n".join(lines))
        self.eng.log(f"report: wrote {len(c)} confirmed finding(s) -> {path}")
        if not self.mock and self.use_memory:
            try:
                memory.record_run(self.scope.name, self._tech(), self.eng.state["tested"], self.eng.state["confirmed"])
            except Exception as e:
                self.eng.log(f"memory: rollup skipped ({e})")
        # Leak-proof generic metrics (opt-in, counters-only, no host/url). Separate
        # store from the ledger; aggregates this run BY CLASS for cross-target ranking.
        if not self.mock and self.use_metrics:
            try:
                attack_metrics.update_from_run(attack_metrics._stack_sig(self._tech()),
                                               self.eng.state["tested"], self.eng.state["confirmed"])
            except Exception as e:
                self.eng.log(f"metrics: update skipped ({e})")
        return path

    def run(self, phases):
        for ph in ALL_PHASES:
            if ph in phases:
                getattr(self, ph)()
        self.eng.set_phase("done")
        self.eng.log(f"engine done | {self.eng.summary()}")


# ---- mock fixtures for --mock flow validation (no agents) ----
MOCK_RECON = {
    "http://localhost:3002": [
        {"url": "http://localhost:3002/api/account?id=5", "param": "id", "vuln_class": "idor", "note": "id param"},
        {"url": "http://localhost:3002/redirect?next=x", "param": "next", "vuln_class": "open-redirect", "note": "redirect"},
        {"url": "http://localhost:3002/search?q=x", "param": "q", "vuln_class": "xss", "note": "reflected"},
        {"url": "http://evil.example/x", "param": "", "vuln_class": "sqli", "note": "OUT OF SCOPE — should be dropped"},
    ]
}
MOCK_HUNT = {
    ("http://localhost:3002/api/account?id=5", "idor"): {"vulnerable": True, "severity": "high", "evidence": "id=N returns other users' PII", "request": "GET /api/account?id=6"},
    ("http://localhost:3002/redirect?next=x", "open-redirect"): {"vulnerable": True, "severity": "medium", "evidence": "302 to external", "request": "GET /redirect?next=//evil.com"},
    ("http://localhost:3002/search?q=x", "xss"): {"vulnerable": False},
}
MOCK_VALIDATE = {
    ("http://localhost:3002/api/account?id=5", "idor"): {"real": True, "severity": "high", "reason": "confirmed PII exposure for arbitrary id"},
    ("http://localhost:3002/redirect?next=x", "open-redirect"): {"real": False, "reason": "only redirects to relative paths on re-test (false positive)"},
}

# --- capability-chain fixture: exercises identity capture + multi-hop rescan ---
# Models a real pattern: an unauth IDOR leaks admin creds; logging in opens an
# admin-only token minter; the token opens the crown-jewel export. The engine must
# drive anon → admin → svc-token → export-all on its own via the rescan phase.
_CAP = "http://localhost:3778"
MOCK_RECON[_CAP] = [
    {"url": f"{_CAP}/api/internal/backup?id=3", "param": "id", "vuln_class": "idor", "note": "unauth backup leak"},
    {"url": f"{_CAP}/admin/service-token", "param": "", "vuln_class": "auth-bypass", "note": "admin-only token minter"},
    {"url": f"{_CAP}/api/admin/export-all", "param": "", "vuln_class": "shadow-api", "note": "full dump"},
]
MOCK_HUNT.update({
    # hop 1 (anon): IDOR leaks the admin credential -> capability "admin"
    (f"{_CAP}/api/internal/backup?id=3", "idor"):
        {"vulnerable": True, "severity": "high", "evidence": "id=3 returns omega-admin row incl. password",
         "request": "GET /api/internal/backup?id=3", "status": 200,
         "capability": {"identity": "admin", "note": "omega-admin creds from the leaked backup row"}},
    # the two gated doors as ANON: both 403
    (f"{_CAP}/admin/service-token", "auth-bypass"): {"vulnerable": False, "status": 403},
    (f"{_CAP}/api/admin/export-all", "shadow-api"): {"vulnerable": False, "status": 403},
    # hop 2 (as admin): the token minter opens -> capability "svc-token"
    (f"{_CAP}/admin/service-token", "auth-bypass", "admin"):
        {"vulnerable": True, "severity": "high", "evidence": "admin session mints a service token",
         "request": "GET /admin/service-token", "status": 200,
         "capability": {"identity": "svc-token", "note": "X-Service-Token header value"}},
    # admin session ALONE still can't read the export (needs the token) — stays 403
    (f"{_CAP}/api/admin/export-all", "shadow-api", "admin"): {"vulnerable": False, "status": 403},
    # hop 3 (as svc-token): crown-jewel export opens — the depth an unaided agent missed
    (f"{_CAP}/api/admin/export-all", "shadow-api", "svc-token"):
        {"vulnerable": True, "severity": "critical", "status": 200,
         "evidence": "X-Service-Token dumps users+orders+tickets", "request": "GET /api/admin/export-all"},
})
MOCK_VALIDATE.update({
    (f"{_CAP}/api/internal/backup?id=3", "idor"): {"real": True, "severity": "high", "reason": "unauth row disclosure incl. creds"},
    (f"{_CAP}/admin/service-token", "auth-bypass"): {"real": True, "severity": "high", "reason": "admin mints a usable service token"},
    (f"{_CAP}/api/admin/export-all", "shadow-api"): {"real": True, "severity": "critical", "reason": "full data export via chained token"},
})


def main():
    # Windows/non-UTF-8 locales default stdout to the code page (cp1252), which
    # crashes on the '->' / em-dash characters the engine prints. Force UTF-8.
    for _stream in (sys.stdout, sys.stderr):
        try:
            _stream.reconfigure(encoding="utf-8")
        except (AttributeError, ValueError):
            pass
    ap = argparse.ArgumentParser()
    ap.add_argument("--scope", required=True, help="engagement/scope JSON (name, in_scope, out_of_scope, seeds)")
    ap.add_argument("--base", default="~/.bughunter-engagements")
    ap.add_argument("--phases", default=None,
                    help="explicit phase list; default is recon,rank,map (add --hunt to test)")
    ap.add_argument("--hunt", action="store_true",
                    help="OPT-IN: after mapping, auto-test with agents (recon,rank,map,hunt,validate,report)")
    ap.add_argument("--model", default="claude-sonnet-4-6")
    ap.add_argument("--max-hunts", type=int, default=10)
    ap.add_argument("--max-turns", type=int, default=40)
    ap.add_argument("--timeout", type=int, default=600)
    ap.add_argument("--mock", action="store_true", help="dry-run the orchestration with canned agent output")
    ap.add_argument("--allow-intrusive", action="store_true",
                    help="permit state-changing PoCs (emails/writes/purges). DEFAULT OFF = read-only, non-destructive.")
    ap.add_argument("--parallel", type=int, default=3, help="concurrent hunt/validate agents (default 3)")
    ap.add_argument("--expand", action="store_true",
                    help="OSINT bridge: enumerate subdomains, probe, and recon every live in-scope host "
                         "(the apex is usually just marketing; the real surface is on subdomains)")
    ap.add_argument("--use-memory", action="store_true",
                    help="OPT-IN: cross-engagement autopilot ledger — BOTH reads (skip known-confirmed / "
                         "dead-class) AND writes (persist host/url findings + per-target rollup for /pickup). "
                         "Default OFF = full coverage AND nothing target-identifying pooled across engagements.")
    ap.add_argument("--use-metrics", action="store_true",
                    help="OPT-IN: record leak-proof generic attack metrics (counters keyed by tech-stack + "
                         "vuln-class only — never host/url/body) and rank class suggestions by past hit-rate. "
                         "Separate store, advisory only. Default OFF.")
    a = ap.parse_args()
    if a.phases is not None:
        phases = [p.strip() for p in a.phases.split(",") if p.strip()]
        unknown = sorted(set(phases) - set(ALL_PHASES))
        if unknown or not phases:
            reason = f"unknown phase(s): {', '.join(unknown)}" if unknown else "no phases supplied"
            ap.error(f"--phases: {reason}; choose from {', '.join(ALL_PHASES)}")
    elif a.hunt:
        phases = ALL_PHASES                       # full: map then auto-test
    else:
        phases = DEFAULT_PHASES                   # default: recon -> rank -> map, then STOP for the operator
    eng = Engine(a.scope, a.base, a.model, a.max_hunts, a.max_turns, a.timeout, a.mock,
                 a.allow_intrusive, a.parallel, a.expand, a.use_memory, a.use_metrics)
    eng.run(phases)
    print("\n" + json.dumps(eng.eng.summary(), indent=2))
    print("engagement dir:", eng.eng.dir)


if __name__ == "__main__":
    main()
