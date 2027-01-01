# Changelog

All notable changes to this project are documented here.
Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/);
versioning is loosely [SemVer](https://semver.org/) at the bundle level.

## [Unreleased]

### Added
- `hunt-crypto` skill — non-JWT application cryptography flaws that produce a
  forged artifact: ECB cut-and-paste block forgery, CBC padding-oracle
  decrypt/forge, length-extension against homemade `H(secret‖msg)` MACs, and
  static-IV / hardcoded-key client crypto. Deliberately narrow, with a large
  always-rejected list (SSL ciphers, "uses MD5", theory with no decrypt) and
  explicit boundaries ceding JWT to `hunt-jwt-crypto`, weak token RNG to
  `hunt-ato`/`hunt-brute-force`/`hunt-session`, and TLS to `hunt-tls-network`.
  Bundle now ships 88 skills (59 `hunt-*`).
- ScanMalware in `offensive-osint` §27: a row in the subdomain-source table and
  step 8 of the §27.0.1 crt.sh fallback chain. Free and keyless; answers from its
  own CT index and also returns hosts seen while rendering pages on the domain.

### Changed
- `offensive-osint` §30.1 Blockchain Explorers: added Nanexplorer for Nano (XNO)
  addresses (account chains, balances, receivable funds, representatives).
- **`--use-memory` finding death-condition.** A memory-confirmed finding is
  re-carried only while it is *fresh*. Once it is older than the TTL (default
  14 days, override with `BUGHUNTER_FINDING_TTL_DAYS`, `0` = always re-verify)
  or a later re-verification contradicts it, the hunt loop re-tests it and
  records the outcome to a new append-only `verifications.jsonl`, so a bug
  patched since the last run can no longer ride stale memory into a report.
  `findings.jsonl` is never mutated; the verifier stays the only judge. (#487)

### Fixed
- `skill_map`/`hunt-dispatch`: route the `crypto` class to `hunt-crypto` and
  list it in the wapt load set, restoring skill-lint CI. (#488)
- `hunt-file-upload`: escape the YAML `\0` so the description can no longer
  carry a NUL byte that strict gateways reject with HTTP 400. (#483)
- `triage-validation`: align the 7-Question cross-link table with the actual
  gate and require an internal endpoint response (not a bare DNS/HTTP callback)
  for High/Critical SSRF. (#468, #469)
- `cbh triage` Q5 no longer counts a bare "previously" (e.g. "previously
  reported") as novelty. (#482)
- `memory`: un-fingerprinted (empty stack-signature) targets are no longer
  pooled into one dead class; `correlate_callbacks` gains a preview mode that
  does not mark a canary fired. (#467, #475)
- `cbh` host-ranking matches a hint in a middle dash-token (`eu-api-prod`);
  HackerOne MCP strips query/fragment before taking the report id; `setup-mcp`
  builds the Codex alt-command without a `TypeError` for URL-type MCPs.
  (#476, #486, #485)

## [2.1.1] - 2026-12-15

Security + feature release. Ships the four published GitHub Security Advisories
fixed on `main` after the v2.1.0 tag — scope-gate fail-open hardening, DNS-rebinding
protection on the dashboard (GHSA-4wf7-g5hc-fwv5, GHSA-vf2h-gj32-wqpj), curl-probe
shell-metacharacter neutralization (GHSA-pmmw-qpcm-xcgj), and the GraphQL-Cop
install-from-source supply-chain fix (GHSA-7r2g-4cwq-g66g) — plus everything else
accumulated since v2.1.0. See the Security section below for the full list.

### Added
- **`grill-me` skill + `/grill-me` command — pre-engagement intake interrogation.** Closes
  the gap where a vague scope or goal burns the engagement on out-of-scope assets and
  produces N/A submissions. Grills the operator one question at a time (conditioned on each
  answer, refusing to exit on a blank required field) into a complete `scope.md` + engagement
  brief; batteries diverge for bug-bounty (accepted-impact list) vs red-team (crown-jewel),
  plus a `skill-spec` intent that interrogates a new-skill idea before authoring. Pre-engagement
  only — it does not stall `redteam-mindset`'s DO-NOT-STOP loop. Grouped under "Methodology &
  mindset" in the generated catalog/index and wired through every count guard. Bundle:
  86 → 87 skills, 16 → 17 slash commands.
- **`exploit-research` skill — scanner/CVE output to a scoped, working proof.** New
  external-surface tradecraft skill covering scan normalization, an applicability gate
  (backported patches, banner spoofing, auth prerequisites), public-exploit sourcing
  (Exploit-DB/searchsploit, Metasploit, GitHub PoCs), read-before-run provenance checks,
  the adaptation/compile/port checklist, and minimal-impact execution with a named success
  marker before handoff to `exploit-completion` / `triage-validation`. Wired into
  `hunt-dispatch` (`mode=redteam` support block), the generated skill catalog/index, and the
  docs count guards. Bundle: 85 → 86 skills.

### Fixed
- **`engine/memory.py`: take the vuln class from the last key field and sanitize the rollup
  host.** `_parse_key` split on the first `|`, so a `|` in the URL shifted the fields and a
  negatives row got a wrong `vuln_class`; it now reads the class from the last field. `_write_rollup`/`rollup`
  used the raw host as a file name, so an IPv6 literal or a hand-given host could name no file or
  escape the `targets/` folder; the host is now percent-encoded and ordinary hostnames still map
  to themselves. Tests: `engine/test_memory_parse_key_pipe.py`, `engine/test_ledger_rollup_filename.py`.
- **`engine/recon.py`, `engine/osint.py`: run curl probes with `-g`/`--` and keep katana in
  scope.** Without `-g` and `--`, URL brackets/braces glob-expanded or failed with `rc=3`, so the
  URL was never probed; both are now passed in the recon and osint probes (host still scope-checked
  first). katana defaulted to `-fs rdn` and followed links to excluded hosts before any scope
  filter ran; a hostname `-fs` regex is now built from the in-scope rules (deny rules become
  `-cos`), falling back to exact-host scope when a rule can't be reproduced faithfully. Tests:
  `engine/test_curl_globoff.py`, `engine/test_recon_katana_scope.py`.
- **`engine/agent.py`: keep the verdict past a stray bracket.** `extract_json` jumped to the next
  close bracket on a stray `{`/`[` in prose — which could be the verdict's own brace — and lost the
  verdict; it now skips a bracket that doesn't open a JSON container. Test:
  `engine/test_extract_json_unclosed_brace.py`.
- **`engine/diff.py`: list removed surface in the regression report.** A run that only dropped
  ranked surface reported no change; a `Removed surface` section is now emitted. Test:
  `engine/test_diff.py`.
- **`engine/scope.py`: strip a note glued to a rule with no leading whitespace.**
  `host(internal)` or `10.0.0.0/16,corp` stayed glued to the rule, so the deny rule matched
  nothing and the excluded host stayed testable (fail open); a note glued with `(` `)` `,` or `;`
  is now stripped while a leading IPv6 `[` is kept. Test: `engine/test_scope_rule_notes.py`.
- **`osint-dashboard`: make the documented LAN mode work.** `--host 0.0.0.0` was documented for
  LAN exposure but the Host/Origin guard only accepted loopback, so every LAN request was
  rejected; the bind address is now accepted and `--allow-host HOST[:PORT]` adds explicit extra
  hosts, with everything else still rejected. Test: `tests/test_dashboard_lan_allow_host.py`.
- **docs/lint: fix stale counts and dead links; check home.html fallbacks and `report_count`.**
  Refreshed stale skill/command/hunt/regex counts and dead links across README, banner,
  engagement-flow SVGs, cbh-cli, credits, and the issue template. `check_doc_counts` now validates
  the home.html count-up `data-to` and fallback values and the web-capability card's hunt count;
  `lint_skills` enforces `report_count` against the HackerOne report URLs a disclosed-reports file
  actually cites. Tests: `scripts/test_doc_counts.py`, `tests/test_lint_report_count.py`.
- **`engine/scope.py`: `_host_of` now rejects bad schemes and curl URL-globbing (reported by
  @mlubbad, #323).** `javascript://alert(1)` resolved to host `alert(1)` and
  `http://a{b}.example.com` passed the `{}`/`[]` glob through, both dodging out-of-scope deny
  matching. Only `http`/`https`/`ws`/`wss` are accepted; globbed authorities return `""`.
  Test: `engine/test_scope_glob_and_scheme.py`.
- **`cbh/scope_import.py`: refuse truncated HackerOne scope exports (reported by
  @basanta-codexa, #359).** A truncated export silently dropped scope and failed open;
  `program_from_json` now fails closed on a truncation marker and renders a `PARTIAL` warning,
  and `mcp/hackerone/server.py` reports `scope_truncated` and dedupes the cursor.
- **`mcp/hackerone`: encode `/` in the program handle (reported by @Vin509, #360).** The handle
  went into `/programs/{handle}` unescaped, so a crafted handle could escape to other
  authenticated endpoints; now `quote(handle, safe='')`.
- **`scripts/scan_identifiers.py`: leak guard fails closed on read errors (reported by
  @LifeByTechAI, #363).** A read error was swallowed and returned `[]` (fail-open); the swallow
  is removed and `main()` exits 2 on a read error.
- **`engine/verifier.py`: corroborate the full response, not the redacted 1 KB excerpt
  (reported by @magrathean-uk, #362).** The oracle judged a redacted excerpt; it now judges the
  full response and fixes absolute-vs-origin URL classification (`_ABSOLUTE_RE`), so a redirect
  like `/go?next=https://evil/` is no longer read as absolute.
- **`engine/diff.py`: case-sensitive URL paths/queries in surface diffs (reported by
  @mschoi0411, #356).** The whole URL was lowercased, collapsing path/query case changes; host
  stays case-insensitive, path/query are now case-sensitive via `urlsplit`.
- **`scripts/setup_harness_mcp.py`: wire `--burp-url` with `--hackerone` and drop stale V1
  config (reported by @SuDefRequests, #357).** `--burp-url`/`--command` were silently skipped
  unless `--burp` was set; they now imply Burp, and stale OpenCode V1 keys are removed.
- **`osint-dashboard`: reject cross-origin and headerless POSTs (reported by @mlubbad, #354).**
- **`run_h1`: flatten `h1_reference` GraphQL nodes (reported by @dheerajc8073, #350).**
- **`triage`: the Q3 scope check is word- and negation-aware (reported by @martian56, #348).**
- **`scripts`: catch concatenated forms of multi-word denylisted names (reported by
  @martian56, #349).**
- **`h1_reference`: exit cleanly on an invalid `--query`/`--cwe` regex (reported by
  @martian56, #346).**
- **CI/docs: guard architecture-diagram skill counts and split the home.html count-up check
  (reported by @martian56 #347 and @fairoz-539 #353; rebuilt in-house with credit).** Per-tile
  count-up guards (Skills, Hunt modules, Slash commands) plus architecture-SVG count guards, and
  the four architecture-SVG paths added to the `doc-count-check` path filters for both events.
- **`exploit-completion`: redirect-reflection marker check could never report a landing
  (reported by @speto2).** The proof snippet put the marker in the URL `#fragment`, which
  curl never sends, so `grep -c` was always 0. The marker now goes in a reflectable query
  param. Also reconciled the identical-failure cap to N = 2 throughout the skill (it was
  stated as 3 in two places and 2 in four), removed a stray shipped tooling comment, and
  replaced a brittle `redteam-mindset #71` line-number reference with a section name.
- **Command docs still said ledger capture was automatic after it became opt-in (`--use-memory`,
  reported by @speto2).** Corrected the stale lines in `commands/remember.md`,
  `commands/autopilot.md`, and `commands/pickup.md` (including the `/pickup` empty-state hint,
  which pointed at a default `/autopilot` run that writes nothing).
- **`hunt-springboot`: the CVE-2022-22947 PoC tripped antivirus heuristics on the shipped
  SKILL.md (reported by @minhhungit; approach by @satyam-257).** Phase 5b now leads with a
  non-destructive `#{5*5}` arithmetic proof and moves the `Runtime.exec` form to a commented
  placeholder, so the file no longer ships a verbatim runnable RCE string.

### Added
- **`plugin`: start the HackerOne MCP on an AntiGravity plugin install (contributed by
  @goul4rt, #355).**
- **`hunt-k8s`, `hunt-cicd` and `hunt-sharepoint` grounded with 25 cited disclosures
  (608 → 633 individually cited reports across 48 pattern-library files, reported by
  @fouadbehtaher).** The three enterprise/infrastructure classes carried a `report_count`
  with no pattern library behind it. Content-verified HackerOne citations now back each one,
  reconciled to what is actually cited: `hunt-k8s` 13 → 18 (exposed API server, dashboard and
  registry; container escape and worker isolation; authenticator, controller and CNI policy
  bypass; ingress-nginx annotation and path injection; GitOps and release tooling),
  `hunt-cicd` 18 → 2 (`pull_request_target` RCE and token exfiltration in a browser vendor's
  repositories; pipeline bugs are otherwise filed under their impact class, which is why the
  standalone count is small and stated as such in the doc), `hunt-sharepoint` 1 → 5 (anonymous
  web services across three estates; deserialization RCE behind CVE-2019-0604; cleartext
  credentials in integration logs). Every cited URL resolves and its public subject
  corroborates the class it is cited under; the counts follow the `report_count` convention in
  `docs/disclosed-reports/README.md`.
- **Disclosed-report grounding expanded 433 → 608 individually cited reports across
  12 newly-grounded classes, plus an `uncited` grounding state (reported by
  @fouadbehtaher in #306/#307/#309/#310/#311 and @umer-2k1 in #313; integrated in-house
  with credit).** Content-verified HackerOne citations added for `hunt-llm-ai` (AI/LLM/MCP,
  with AI-surface vocabulary in the class router), `hunt-cors`/`hunt-nosqli`/`hunt-open-redirect`,
  `hunt-host-header`/`hunt-session`/`hunt-deserialization`, `hunt-xss` (reconciled 174 → 29,
  stale description line fixed on merge), and the eight web classes `hunt-aspnet`, `hunt-grpc`,
  `hunt-laravel`, `hunt-nodejs`, `hunt-springboot`, `hunt-subdomain`, `hunt-websocket`,
  `hunt-xxe` — each reconciled from an unbacked `report_count` to what is actually cited; the
  pattern-library file count rises 36 → 45. A new `curation: uncited` frontmatter state lets
  classes with no standalone citable corpus (`hunt-misc`, `hunt-ntlm-info`, `hunt-spa-api`)
  declare the count as intentionally absent rather than zero, enforced by `scripts/lint_skills.py`
  and covered by `tests/test_lint_curation.py`. The verifier-state note in
  `docs/disclosed-reports/README.md` was corrected from "0 mismatch, 0 weak" to describe the
  residual classifier artifacts honestly.
- **`regression-hunting` skill + `/diff` command + `cbh diff` (new, 84 → 85 skills,
  15 → 16 commands).** Deterministic diff engine (`engine/diff.py`, unit-tested in
  `engine/test_diff.py`) compares the current `recon/<target>/manifest.json` against
  the most recent snapshot in `recon/<target>/.snapshots/` and surfaces only what
  changed since the last recon run: new assets, new ranked-surface entries,
  tech-stack drift, status-code flips (a 403→200 flip is a common fix-regression
  signal), and newly-flagged secrets. Written for continuous-scope/retainer programs
  and re-tested bounty targets, where a full re-recon re-surfaces hundreds of
  already-cleared hosts instead of pointing straight at genuinely new surface. The
  comparison itself is a pure function over two manifest dicts — no HTTP, no LLM
  judgment — matching the deterministic trust model already used by `engine/scope.py`
  for scope enforcement. `cbh diff target.com [--no-save] [--manifest PATH]` writes
  `recon/<target>/REGRESSION.md` and advances the snapshot baseline.

### Security
- **Scope deny rule fails open on an inline comment — fixed (reported by @basanta-codexa).**
  `engine/scope.py::_normalize_rule` returned the whole rule string when the first token
  parsed as a CIDR, so a trailing note (`10.9.0.0/16 # sensitive lab`, `10.9.0.0/16 (corp)`,
  or the no-space `10.0.0.0/8#corp`) never parsed as a network and the deny rule admitted the
  excluded host. A `#` is never valid in a host or CIDR, so a trailing comment is now dropped
  before classification (preserved inside `re:` rules), and only the CIDR token is returned.
  Regression test: `engine/test_scope_rule_comments.py`.
- **`hunt` wrapper accepted a target name that escaped `$HUNT_BASE` — fixed (reported by @speto2).**
  `scripts/hunt.sh` / `scripts/hunt.ps1` joined the target onto `$HUNT_BASE` with no
  validation, so `hunt ../escaped` created folders outside the base, `hunt a/b/c` nested, and
  `hunt -x` made a flag-named folder. Both now accept only `^[A-Za-z0-9][A-Za-z0-9._-]*$` and
  otherwise error, return non-zero, and create nothing. Test: `scripts/test_hunt_target.sh`.
- **Scope / off-scope-request hardening cluster — fixed (reported by @chaitanya0305).**
  A follow-on audit of the scope gate and its producers, in the same parser-differential
  class as the backslash bypass below, surfaced five fail-open holes; all are fixed with
  regression tests:
  - **IPv6 out-of-scope bypass by non-canonical spelling** (`engine/scope.py`). Deny
    rules are canonicalized at load, but `_host_of` returned the target host as written,
    so `[2001:0db8::1]` / `[2001:db8:0:0::1]` / `[2001:DB8::0001]` dodged a
    `2001:db8::1` deny rule while the CIDR allow still admitted them. `_host_of` now
    canonicalizes an IP literal identically to the rules (one chokepoint).
  - **OpenAPI auth sweep / `openapi_recon` sent requests to off-scope hosts**
    (`engine/recon.py`). The URL was built `base + path` from a target-served spec key;
    a key without a leading `/` (`users/{id}`) or starting `.`/`@` rewrote the URL's
    authority (`app.example.com@other.example`), so unauthenticated GETs (and intrusive
    verbs) reached a host that was never scope-checked. Every base+path join now verifies
    the authority is unchanged before the request or surface item is emitted.
  - **`platform_recon` added third-party OIDC endpoints to the surface** (`engine/recon.py`).
    `authorization_endpoint`/`token_endpoint`/`registration_endpoint` from a discovery
    document were appended with no scope check, listing an external IdP as a ready-to-run
    `oauth` target; they are now filtered through the scope gate.
  - **`cbh scope import` dropped `host/**` out-of-scope exclusions** (`cbh/scope_import.py`).
    A path of only `*` and `/` (`/**`, `/*/*`) was filed as a path-level exclusion with no
    deny rule, leaving the host testable under an in-scope wildcard; any such path is now
    treated as whole-host.
  - **Leak guard silently passed denylist names with punctuation or 3+ words**
    (`scripts/scan_identifiers.py`, `scripts/lint_skills.py`). A `.identifier-denylist.local`
    entry was hashed after only lowercasing, but scanned text is tokenized to `[a-z0-9]+`
    shingles, so `Example-Corp` / `example.io` could never match and a 3+ word name could
    never match as a unit. Entries are now tokenized exactly as the scanner shingles text,
    and a 3+ word entry fails closed; the documented `.sha256` recipe is corrected to match.
- **Scope bypass via a backslash in the URL authority — fixed (privately reported).** The
  deterministic scope gate parsed hosts with `urlparse`, which treats `\` as a normal
  character, while `requests`/`urllib3` (and browsers) treat it as `/` in the authority. So
  `http://admin.example.com\@www.example.com/` parsed as the in-scope host `www.example.com`
  and passed `in_scope_host` / `reject_reason`, while the actual request connected to the
  out-of-scope host `admin.example.com` — the engine could contact a host it reported as
  denied (reachable through recon redirect-following, SPA script-src fetches, and the
  verifier's read-only replay). `engine/scope.py` `_host_of` now **fails closed** on any
  authority containing a backslash, space, or C0/DEL control character (two parsers can read
  it differently), while path/query backslashes (Windows LFI `?file=..\..\win.ini`) are left
  in scope. Regression test: `engine/test_scope_backslash.py`. *Reported privately via
  responsible disclosure — credit: @speto2 (Tyler Ramey).*
- **Evidence redaction gap — AWS `SecretAccessKey` / session `Token` now stripped.** The
  verifier's captured-body redaction (`engine/verifier.py`) matched only the AWS `AccessKeyId`
  (AKIA…), so a response body carrying full AWS credentials wrote the secret and session token
  to the local state file in the clear. `_redact` now also strips the value after known
  sensitive keys (secret-access-key, session/access/refresh/id tokens, client secret, private
  key, password, CSRF token) and bare STS session tokens, while leaving the deterministic
  oracle signals untouched. Regression test: `engine/test_verifier_redaction.py`. *Privately
  reported alongside the scope issue.*
- **Engine data isolation by default — cross-engagement capture is now opt-in.** The
  autopilot ledger (`engine/memory.py`) wrote confirmed findings, negatives, and
  per-target rollups (hostnames + URLs) to `~/.claude/bughunter/memory/` on **every**
  run, while its *reads* were already gated behind `--use-memory` — an asymmetry that
  persisted target-identifying data it did not even use by default. `record_finding`
  and `record_run` are now gated behind `--use-memory` too, so a **default run pools
  nothing target-identifying across engagements** (important on authorized client
  work). Opt-in `--use-memory` preserves the ledger — and `/pickup` — exactly as
  before; this is documented in `engine/README.md`, USAGE, and the `/pickup`,
  `/remember`, `/autopilot` command docs. No behaviour removed, no data relocated.

### Added
- **Docs: PCAP evidence hygiene, more Bugcrowd VRT mappings, safer CRLF recovery** (folded
  in-house, reporters credited): `evidence-hygiene` gains a **§4.5 PCAP / PCAPNG sanitization**
  section — what leaks in a capture, how to export only the PoC flow, and the verify steps
  (contributed by @Faizee-Asad, #177); `bugcrowd-reporting` §1.3 gains **8 more canonical VRT
  mappings** (metadata SSRF, unsafe CORS, OAuth state, iterable IDOR, web cache deception, host-
  header reset poisoning, blind SSRF, privilege-elevating stored XSS) (contributed by @om29dev,
  #203); and `INSTALL.md`'s CRLF-recovery note now recommends a fresh clone and warns that
  `git checkout .` / `--renormalize` can discard or over-stage local changes (contributed by
  @Yunkai030, #233).
- **Leak-proof attack metrics (`engine/attack_metrics.py`, `--use-metrics`).** An opt-in,
  per-operator store of **generic counters only** — attempts / successes / cost keyed by
  tech-stack signature + vuln-class (+ a generic technique category) — that **never**
  stores a hostname, URL, payload, or response body (fail-closed allowlist drops anything
  target-shaped). On a new target it ranks class suggestions by past hit-rate in
  `arsenal.md`; the ranking is **advisory only** — it never auto-fires, and scope, the
  deterministic corroborator, and the 7-Question gate still apply. Leak-proof by
  construction (no host/engagement field exists), so it is safe to leave on across clients.
  Store: `~/.claude/bughunter/attack-metrics/metrics.json` (git-ignored).
- **`exploit-completion` skill (new, 83 → 84)** — a discipline-family skill for the
  failure where the bug is found and the payload is right but the proof is abandoned
  one step early: inspect and follow every redirect, diff each response against a
  named expected outcome (not a 2xx or a delivered POST), and stop-and-change-approach
  after N identical failures. Pairs with `triage-validation` (is it a finding?) and
  `redteam-mindset` (don't abandon coverage). Skill-count metrics synced to **84**
  across README hero + banner, `docs/skills.md` catalog, `docs/index.md`,
  `docs/multi-harness.md`, INSTALL, USAGE, SECURITY, architecture, credits, both
  `.claude-plugin/*.json`, and the regenerated `cbh/data/skill_index.json`.
- **`cbh scope import` — fill `scope.md` from the program's published scope** (README
  roadmap item). `cbh scope import h1:<handle> -o scope.md` (also `bugcrowd:` / `intigriti:` /
  `yeswehack:` or a program URL) reads public scopes from
  [bounty-targets-data](https://github.com/arkadiyt/bounty-targets-data) with no API key;
  `--json` takes the HackerOne MCP `get_my_program` / `get_program_scope` output for private
  programs; `--text` parses pasted program-page lists and extracts researcher-conduct rules.
  It fails closed: only unambiguous hosts, wildcards, IPs and CIDRs become rules, exact hosts
  become anchored `re:^host$` rules (a bare host rule would admit every subdomain), and
  path-limited assets, placeholders, free text and mid-label wildcards go to
  `## Needs manual review` instead. Re-importing refreshes only the marked import blocks, so
  hand-written rules survive. Checked against all 939 public programs in the dump: every rule
  round-trips through `engine/scope.py`, no subdomain of an exact host is admitted, and every
  deny rule rejects its host. The `hunt` scaffolders point at it. (`cbh/scope_import.py`,
  `tests/test_scope_import.py`)
- **Disclosed-report grounding, content-verified** — 28 `hunt-*` skills strengthened
  with cited public HackerOne disclosures. **433 distinct disclosed reports** are now
  individually cited across **36 pattern-library files** in `docs/disclosed-reports/`.
  New personal-research pipeline under `research/reports/` (`harvest_h1.py` metadata
  collector, `classify_reports.py` class router, `verify_citations.py` credibility gate).
  Every citation is **content-verified**: `verify_citations.py` fetches each report's
  public subject and confirms it corroborates the skill it's cited under — **433 reports,
  0 mismatch, 0 weak**. `report_count` convention is now explicit: *distinct cited
  disclosed-report URLs* (grep-auditable), documented in
  `docs/disclosed-reports/README.md`. Two-tier grounding — `report_count` counts
  disclosed reports only; deeper web/API technique is cited under `sources:`
  (research / CVE). The `681` headline stays the pattern-count; `433` is the
  now-auditable cited-report count. Some counts reconciled **down** where a prior number
  was asserted without a backing corpus (e.g. `hunt-source-leak` 31→7) — honesty, not a
  coverage loss: **every SKILL.md methodology body is unchanged**, the delta is purely
  additive grounding. Targets genericized (technique kept, victim dropped); leak-guard clean.
- **Native Windows install ** — every `.sh` installer now has a PowerShell
  counterpart: `scripts/install.ps1`, `scripts/install-community-skills.ps1`, `scripts/hunt.ps1`.
  Same behavior, same flags (hyphen-style: `-All`, `-Agents`, `-Hermes`, `-BurpMcp`, `-NoProfile`,
  `-Uninstall`), same manifest-driven uninstall. `hunt.ps1` is dot-sourced from the PowerShell
  `$PROFILE` (the Windows equivalent of the `.zshrc`/`.bashrc` `source` line). `.gitattributes`
  now pins `*.ps1` to LF alongside `*.sh`/`*.py`. Docs (README, INSTALL, USAGE, multi-harness,
  SECURITY, index, credits) updated to show both paths. macOS/Linux unchanged.
- **Skill library expanded 71 → 82** — 9 new hunt skills (`hunt-jwt-crypto`, `hunt-rag-vector`,
  `hunt-shadow-api`, `hunt-captcha-bypass`, `hunt-clickjacking`, `hunt-html-injection`,
  `hunt-forgot-password`, `hunt-exceptional-conditions`, `ios-redteam-pipeline`) plus `hunt-spa-api`
  and `recon-scope-triage`; 11 existing skills expanded with verified technique content. Hunt
  sub-stack 48 → 57. `hunt-ai-attacks` folded into `hunt-llm-ai` (was a frontmatter-less duplicate).
- **Claude Code plugin marketplace** — `.claude-plugin/marketplace.json` + `.claude-plugin/plugin.json`
  make the bundle installable natively: `/plugin marketplace add elementalsouls/Claude-BugHunter`
  then `/plugin install claude-bughunter@elementalsouls`. Skills load namespaced under
  `claude-bughunter:` and update on version bump. The `scripts/install.sh` copy method stays as a
  fallback. This is the convention used by Anthropic's own marketplaces and Trail of Bits.
- **Multi-harness install** — the 82 Agent Skills now run on **OpenCode, OpenAI Codex CLI, and
  Hermes Agent**, not just Claude Code. `scripts/install.sh` gains `--agents` (→ `~/.agents/skills/`,
  read by Codex + OpenCode), `--hermes` (→ `~/.hermes/skills/`), `--all`, and `--burp-mcp` (translates
  the existing Burp MCP into each harness's config via `scripts/setup_harness_mcp.py`; OpenCode JSON +
  Codex TOML + Hermes YAML written). Verified end-to-end on OpenCode, Codex, and Hermes
  (skills load + live Burp MCP connects). Slash commands, the plugin marketplace, and `hunt-dispatch`
  remain Claude-Code-only. New guide: `docs/multi-harness.md`.

### Fixed
- **Harness-MCP import crash + wapt dispatch coverage** (built in-house, reporters credited):
  `setup_harness_mcp.py` reconfigured stdout/stderr to UTF-8 only inside `main()`, so calling
  the `write_codex` / `write_opencode` / `write_antigravity` helpers directly (as the unit tests
  and other tooling do) still raised `UnicodeEncodeError` on the arrow glyph under cp1252 — the
  UTF-8 reconfigure now runs at **import**, covering every entrypoint (reported by
  @basanta-codexa, #237); and `/hunt` in **wapt mode** loaded only the hand-written `full hunt-*
  set` list in `hunt-dispatch/SKILL.md`, so **10 skills** added after that list was written
  (`hunt-jwt-crypto`, `hunt-forgot-password`, `hunt-captcha-bypass`, `hunt-shadow-api`,
  `hunt-spa-api`, `hunt-fintech-graphql`, `hunt-clickjacking`, `hunt-html-injection`,
  `hunt-rag-vector`, `hunt-exceptional-conditions`) never loaded — they are now in the list, and
  `engine/skill_map.py` fails (via the existing skill-lint CI) when an installed `hunt-*` skill
  is missing from it, so the list cannot drift again (reported by @speto2, #225).
- **Scope hardening + landing-page robustness** (built in-house, reporters credited):
  the deterministic scope gate did not canonicalize **IDN hosts**, so a Unicode hostname
  and its punycode spelling resolved to different hosts and a punycode deny rule missed
  the Unicode spelling (CWE-176) — both `_host_of` and `_normalize_rule` now reduce to the
  IDNA A-label, fail-closed on un-encodable hosts (reported by @viwe-monai, #224); `cbh
  scope import` read the **out-of-scope** side fail-open in three ways — a `Type | Asset`
  table let the type column ("Web") be taken as the identifier, a host carrying a
  description fell through to free-text notes instead of a deny rule, and markdown emphasis
  leaked `**` into the host — all now deny or route to manual review, never silently drop
  an excluded host (reported by @devloper961-maker, #235); the hunt/validate agents were
  never told the **out-of-scope list**, so an excluded subdomain under an in-scope bare
  domain (`admin.example.com` under `example.com`) looked allowed until `_scope_audit`
  caught it after the fact — `_roe()` now carries the exclusions and explains bare-domain /
  wildcard / regex matching (reported by @fairoz-539, #226); and the GitHub Pages landing
  rendered a near-blank page with **JavaScript disabled or reduced-motion** — reveal
  sections are now hidden only when JS runs, the stat numbers ship in the HTML, the surface
  matrix is static, and the terminal stays visible under reduced-motion (reported by
  @speto2, #234).
- **Five terminal-tooling / engine correctness bugs** (built in-house, reporters credited):
  `cbh classify` matched URL path patterns against the whole URL, so a keyword in the
  hostname (`verify.example.com`, `cart.shop.example`) false-triggered a skill — it now
  matches the path and query only (reported by @Prasad-Pitke, #219 / #218); the engine's
  unfenced `extract_json` used one greedy `{.*}` span, so an earlier brace (a curl payload
  in the reply) made it unparseable and the verdict was lost — it now keeps the last
  top-level JSON value (reported by @thejesh23, #217); `secret_scan` skipped noisy
  directories by substring of the whole path including the root, so scanning `./dist`,
  `.github/` or `nightly-builds/` silently scanned nothing and exited a false *clean* — it
  now prunes skip directories by exact name below the root and always scans the root
  (reported by @thejesh23, #216); subdomain enumeration took the apex by truncating a seed
  host to two labels, landing on the public suffix (`example.co.uk` → `co.uk`) so `--expand`
  never enumerated the target — roots are now derived from the authorized scope domains
  (reported by @JasonOA888, #213); and the leak guard loaded malformed `.sha256` denylist
  entries verbatim as hashes that match nothing, a silent false-negative — it now fails
  closed on a non-digest entry, naming the line (reported by @Taylor15200, #212).
- **`cbh triage` 7-Question Gate — three false-verdict paths** (built in-house, reporters credited):
  Q1 matched a bare method word anywhere in the text, so prose like `target application`
  (contains `get `) or `input validation` passed Q1 with no request — Q1 now requires a method
  followed by a path or URL (or `curl` / `HTTP/1.1`) (reported by @dajiaohuang, #209); Q7's
  never-submit list caught `click-jacking` but not `clickjacking` (reported by @Ethereal49, #197);
  Q3 answered YES on scope wording even when the finding itself said *out of scope* / *unverified*
  — a scope/asset line carrying a negation no longer counts as in-scope evidence (reported by
  @Ethereal49, #197).
- **`cbh report` dropped frontmatter behind a UTF-8 BOM** — a BOM written by some Windows editors
  sat before the `---` fence, so severity/asset fell back to defaults. `parse_finding_metadata`
  now strips a leading BOM at the shared chokepoint. Reported by @jazzpher (#200).
- **`cbh` / `setup_harness_mcp.py` crashed on non-UTF-8 Windows consoles** — the gate glyphs
  (✓/✗/→/—) raised `UnicodeEncodeError` under cp1252. Both entrypoints now reconfigure stdout/stderr
  to UTF-8, matching `engine/engine.py`. Reported by @Sahilkumar-r (#180).
- **`h1_reference.py --program` returned nothing** — `CompleteHacktivityReportIndex` no longer
  accepts `terms: {team_id: ...}`; switched to `query_string: "team_handle:<handle>"`, which filters
  correctly and composes with `--top-voted`/`--top-bounty`. Lookup progress moved to stderr so
  `--json` stdout stays pipeable. Two independent reports converged here: @roonnnnyyyyyy (#206) and
  @flipcyde101 (#202).
- **Scope gate hardening (`engine/scope.py`, `engine/recon.py`)** — three independently
  reported fail-open paths in the deterministic scope gate. (1) Out-of-scope rules written with a
  scheme/port/path/trailing punctuation, a wildcard, or an IPv6 CIDR matched nothing and silently
  failed open; every rule source is now normalized to a host in one place, IPv6 CIDRs are recognized,
  and a bad `out-of-scope` regex warns and degrades to a literal host rule instead of silently
  matching nothing (reported by @fairoz-539, #182). (2) A recon-seeded note heading
  (`… VERIFY in-scope before testing`) matched the `in-scope` substring and promoted passive recon
  hosts to scope rules; a section now opens only on a start/end scope label, and recon hosts are
  surfaced as a hint (reported by @udarshmarthala, #198). (3) Recon HTTP fetches followed redirects
  to any host and the auth sweep graded a `302 → /login` as broken auth; redirects are now followed
  one hop at a time only while in scope, and the auth sweep no longer follows them (reported by
  @fairoz-539, #181). All rule-source changes are visible through a new `Scope.warnings` channel.
- **Scope (performance): `re:` rules are compiled once.** `engine/scope.py` called
  `re.search` per rule per check, and `re` caches only ~512 patterns, so a scope with more
  regex rules than that recompiled every rule on every check (~150 ms per check at 5,000
  rules, vs ~3 ms now). (`engine/scope.py`, `engine/test_scope_regex_cache.py`)
- `hunt-clickjacking`, `hunt-html-injection`: quoted the `description` — an unquoted `: ` (`Targets:`,
  `surfaces:`) broke strict YAML / Codex. Also genericized lab/harness-specific language in the new
  skills for cross-harness portability.
- `hunt-ntlm-info`: quoted the `description` — it contained an unquoted `` `WWW-Authenticate: NTLM` ``
  (`: ` makes strict YAML parsers read a nested mapping). Claude/OpenCode/Hermes tolerated it; **Codex
  rejected it**. Surfaced by real multi-harness testing.

### Changed
- **Four engagement-derived false-positive guards** — hardening in `hunt-dispatch`,
  `triage-validation`, `hunt-source-leak`, and `hunt-ssrf`, each closing a specific way the
  toolkit produced or nearly produced a wrong finding on a real authorized test.
  `hunt-dispatch` gains a mandatory **`step 0` 404 baseline for all modes** — record status +
  byte length + body hash per host from two bogus paths, and treat no path as "found" until its
  response differs from that control; SPA/CDN estates return HTTP 200 with the app shell for
  everything, so `security.txt`, revalidate routes and framework dev endpoints all appear to
  exist when they don't. Previously `step 1` was red-team only, leaving WAPT runs with no
  fingerprinting phase at all. `hunt-dispatch` also gains **`subagent scope inheritance`**:
  scope is not inherited implicitly, so delegated prompts must carry the authorized host list
  verbatim as data, treat mid-run discoveries as report-only, apply an action-verb deny-list
  **before** any read-shaped allow-list (a path ending `/status` can still be a refund route),
  and spell "read-only" out as forbidden verbs — as an adjective it does not stop an agent
  POSTing `{}` to a `generate*` endpoint and creating a real record. `triage-validation` gains
  **THE LAYER-ORDERING TRAP** after Q7: a validation error does *not* prove auth was passed,
  because a sanitiser or body parser ahead of the auth middleware yields an identical response
  shape — re-test with a minimal well-formed body, and read input-shape errors as a parser vs
  domain-field errors as business logic. `hunt-source-leak` Phase 2 now requires resolving the
  **current** build hash before testing and before re-verifying; content-hashed bundles rotate
  on deploy, so a 404 at a recorded `.map` URL is a new build, not remediation. `hunt-ssrf`
  gains per-parameter callback attribution (Burp keys interactions by payload ID, not subdomain,
  so sub-tagging one payload is not distinguishable — use a fresh payload per candidate
  parameter, and record the negative controls) plus a **blind vs full-read** check, since a
  returned upstream body is what moves a finding off the never-submit list.
  The 7-Question Gate and never-submit list are deliberately unchanged — both worked, and
  rejecting DNS-only SSRF is what forced the check that established full-read.
- **Dispatch dedup (description-scoping only — bodies unchanged)** — `hunt-jwt-crypto` set as the
  JWT-crypto owner (`hunt-ato`/`hunt-auth-bypass`/`hunt-api-misconfig` defer to it); `bb-local-toolkit`
  differentiated from `bug-bounty` (had a byte-identical description); scoped `hunt-sqli`↔`hunt-nosqli`,
  `hunt-auth-bypass`↔`hunt-saml`, `hunt-cache-poison`↔`hunt-host-header`,
  `report-writing`/`security-arsenal`↔`triage-validation`, and `hunt-spa-api`↔`hunt-source-leak`/`hunt-shadow-api`.
- Metrics synced to **82 skills** across README, banner, catalog (regenerated), INSTALL, USAGE, and
  docs (architecture/credits/index/multi-harness + capability-map/architecture-overview diagrams).
- `install.sh --agents` **auto-truncates** descriptions > 1024 chars to ≤1024 in the `~/.agents/skills`
  (Codex) copy only — Codex hard-rejects longer ones; `~/.claude`/`~/.hermes` keep full descriptions.
  Affects the 3 aggregator router skills.
- `scripts/lint_skills.py` hardened: adds a YAML-safety check (catches unquoted-value-with-`: `, the
  `hunt-ntlm-info` bug class) and notes Codex's 1024 limit in the over-length message.

## [2.1] - 2026-06-05

### Added
- **20 new `hunt-*` skills** (community v3 expansion, #7 — thanks @muhsiindeniiz):
  `hunt-lfi`, `hunt-nosqli`, `hunt-deserialization`, `hunt-cors`, `hunt-host-header`,
  `hunt-open-redirect`, `hunt-brute-force`, `hunt-session`, `hunt-ldap`, `hunt-nextjs`,
  `hunt-nodejs`, `hunt-dom`, `hunt-websocket`, `hunt-grpc`, `hunt-laravel`,
  `hunt-springboot`, `hunt-k8s`, `hunt-cicd`, `hunt-source-leak`, `hunt-tls-network`.
  **51 → 71 skills**, 28 → 48 hunt modules.
- **CI skill-linter** (`scripts/lint_skills.py` + `.github/workflows/skill-lint.yml`) —
  validates every `SKILL.md` (frontmatter, `name`, description/body length per
  `CONTRIBUTING.md`) and scans for leaked secrets + client/engagement identifiers via a
  SHA-256 denylist (plaintext names never enter the repo).
- **Community infrastructure** — issue templates (bug / new-skill proposal / false-positive),
  PR template, `CODEOWNERS`, `FUNDING.yml`, `CHANGELOG.md`.
- **Docs site** — GitHub Pages site under `docs/` (just-the-docs + search), an
  auto-generated searchable [skill catalog](docs/skills.md) (`scripts/gen_skill_catalog.py`),
  and a README Quickstart.
- **Sponsor** — Atlas Cloud (theme-adaptive logo in README + `FUNDING.yml`).
- `hunt-auth-bypass`: new **Function-Level Access Control (Broken Authorization)** section.
  `hunt-subdomain`: Azure App Service takeover fingerprint.

### Fixed (security — closes #13)
- **Path traversal** in `cbh recon` and **arbitrary file write** via `cbh report --out` —
  both now enforce real path containment (ancestry check, not a bypassable prefix match).
- **Shell injection** in the `hunt.sh` engagement scaffold (an unquoted heredoc expanded
  `$target`) — neutralized via quoted heredocs + `printf`.
- **Q5 gate logic** — a finding labeled "duplicate" no longer wrongly passes the novelty gate.
- **TLS** — loud warning when `--proxy` disables certificate verification.

### Changed
- Skill descriptions scoped so dedicated skills own dispatch (`hunt-cors`, `hunt-k8s`,
  `hunt-cicd`) — descriptions only, bodies untouched (#12).
- Metrics synced across README, banner, and catalog to 71 skills / 48 hunt modules. The
  disclosed-report count is held at the curated **681** (not inflated by the new skills'
  uncited `report_count` values).
- `.gitignore` excludes the maintainer-only plaintext denylist override
  (`scripts/.identifier-denylist.local`).

## [2.0] - 2026-05-25

### Added
- Report-curation pass: 574 → **681 disclosed-report patterns** across 24 vulnerability classes.
- 5 previously-missing attack surfaces covered; 0 zero-report skills remaining.
- 29 A-to-B chain examples and `ENGAGEMENTS.md` scaffolding.
- Enterprise platform attack matrices (M365/Entra, Okta, SharePoint, vCenter, SSL-VPN, APK, supply-chain).

### Changed
- Top-3 trigger-match concentration rebalanced (81.2% → 68.4%) for better skill routing.

## [1.x]

- Initial public release: 51 skills + 16 slash commands, vendored foundation from
  `shuvonsec/claude-bug-bounty`, Burp MCP integration, recon pipeline.

[Unreleased]: https://github.com/elementalsouls/Claude-BugHunter/compare/v2.1...HEAD
[2.1]: https://github.com/elementalsouls/Claude-BugHunter/compare/v2.0...v2.1
[2.0]: https://github.com/elementalsouls/Claude-BugHunter/releases/tag/v2.0
