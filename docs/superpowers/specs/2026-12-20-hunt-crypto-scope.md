# hunt-crypto — Scope Document

**Status:** scope only. No skill written. Awaiting decision between Option A (lean skill) and Option B (fold into existing skills).

**Date:** 2026-12-20
**Origin:** External feedback claimed BugHunter "struggles with advanced cryptographic flaws (weak RNG, improper encryption)." Verified against the bundle: of four feedback claims (business logic, chaining, race conditions, crypto), only crypto is a genuine gap. `hunt-jwt-crypto` is deep but JWT-only; no coverage of non-JWT application crypto.

---

## The honest corpus finding (the spine of this scope)

Before designing, the candidate classes were grounded in disclosed reports. Result:
**web-bounty paid reports for these classes barely exist.** Evidence:

| Class | What the record actually shows | Bounty-grade? |
|---|---|---|
| Padding oracle (CBC) | No H1 report found. Labs (koadt, PortSwigger academy), one Go `lestrrat-go/jwx` advisory (GMS-2023-1826), Vaudenay 2002 / Rizzo-Duong 2010 research | Rare on web; real when a token/cookie is CBC + distinguishable padding error |
| AES-GCM / CTR IV-nonce reuse | TLS-stack CVEs only: IBM Domino (CVE-2016-0270), Citrix NetScaler (CVE-2017-5933), wolfProvider (CVE-2026-81019). Böck "Nonce-Disrespecting Adversaries" WOOT'16 | Appliance/library, **not** SPA/API — already CVE-index + VPN-skill turf |
| ECB cut-and-paste | 100% CTF (Cryptopals S2C13, NuitDuHack 2016, ByteBandit). No bounty | CTF technique; occasionally real on a custom ECB-encrypted cookie |
| Hash length-extension | Homemade `H(secret‖msg)` only. Closest real: unacknowledged 2014 WordPress REST thread. HMAC immune | Rare; only when a custom MAC uses `H(key‖msg)` with MD5/SHA-1/SHA-2 |
| Weak RNG for security tokens (`Math.random`, time-seed) | Pays as **predictable reset/session token** — but already owned by `hunt-brute-force`, `hunt-ato` Path 3, `hunt-forgot-password`, `hunt-session` | Covered elsewhere; crypto framing adds little |

**Conclusion:** a `hunt-business-logic`-style skill (25 cited paid reports) is not buildable here honestly. The paid corpus is thin, and the one class that pays (weak token RNG) is already covered. A crypto skill risks being a **false-positive factory** — note "SSL weak ciphers" is already on the always-rejected list (`triage-validation`, `security-arsenal`).

---

## Options

### Option A — Lean, impact-bounded `hunt-crypto` skill (recommended)

A short skill (~120-150 lines, not 236) scoped to real-time-detectable, concretely-exploitable non-JWT crypto on web/API targets, with a large "what NOT to report" half. Honest `report_count` (low), sourced from library advisories + CVEs + canonical research + the repo's own detection recipes — **never padded with CTF as if it were bounty**.

**In scope (detection signal → concrete exploit, each must pass Gate-0):**

1. **ECB structure leak / cut-and-paste.** Signal: base64/hex cookie or token where identical 16-byte plaintext blocks yield identical ciphertext blocks (send two fields with repeated content, diff the blocks). Exploit: splice blocks to forge `role=admin` / swap an ID. Only reportable with a working forged token, not "it looks like ECB."

2. **CBC padding oracle.** Signal: app decrypts an attacker-supplied CBC token and returns a *distinguishable* response for bad-padding vs bad-content (status, body, or timing). Exploit: decrypt/forge the token (point at a tool, never hand-roll). Reportable only with recovered plaintext or a forged valid token.

3. **Custom MAC via `H(secret‖msg)` (length-extension).** Signal: a signature/token is `md5|sha1|sha256(secret + data)` — spot it from predictable digest length + concatenation shape in JS or API docs. Exploit: extend to forge a valid signature for attacker-chosen data. Explicitly note HMAC is immune.

4. **Static/reused IV or hardcoded key in client code.** Signal: IV/key literal in JS bundle or mobile app; same IV across ciphertexts. Exploit: keystream reuse (CTR/stream) XOR recovery, or decrypt-everything with the hardcoded key.

**Out of scope (route elsewhere, say so in the skill):**

- Weak token RNG → `hunt-brute-force` / `hunt-ato` Path 3 / `hunt-session` (link, don't duplicate)
- JWT alg:none / key-confusion / kid/jku → `hunt-jwt-crypto`
- TLS cipher suites, HSTS, cert issues → `hunt-tls-network` (mostly always-rejected)
- Appliance/library crypto CVEs (NetScaler, wolfSSL) → CVE index + `enterprise-vpn-attack`

**Always-rejected (bake into the skill's own Gate):** "uses MD5 somewhere," SSL weak ciphers, missing crypto best-practice with no working PoC, "ECB detected" without a forged artifact, theoretical padding oracle with no recovered plaintext.

**Overlap resolution:** description must cede weak-RNG and JWT to their owners, mirroring how `hunt-jwt-crypto`'s description already carves boundaries against `hunt-ato` / `hunt-auth-bypass` / `hunt-api-misconfig`.

**Gates the build must pass (unchanged repo contract):** `lint_skills.py`, `gen_skill_catalog.py --check`, `gen_skill_index.py --check`, `scan_identifiers.py` (0 client IDs), `check_doc_counts.py` (skill count bumps 87→88, command count unchanged — the hero line, home.html tiles, and banner raster all re-render, same drill as grill-me).

### Option B — No new skill; fold into existing skills (lightest)

Add a ~30-line "Custom crypto primitives" block to `security-arsenal` (the four detection recipes above) and one line to `triage-validation`'s always-rejected (reinforcing SSL-cipher/theoretical-crypto rejection). No count bump, no new catalog entry. Cheaper, lower discoverability — the model only finds it if already in `security-arsenal`.

### Option C — Full 25-report skill. **Rejected.** The paid corpus doesn't exist; building it means fake citations.

---

## Recommendation

**Option A**, because a dedicated skill is discoverable (the dispatcher can load it by name for a target that hands back encrypted cookies/tokens), and the large "what NOT to report" half is itself the deliverable — it stops the exact false positives the feedback's framing would otherwise invite. Build it lean and honest, not padded.

## Open decision for the user

1. **A or B?** (A = lean skill + count bump; B = fold into security-arsenal, no skill.)
2. If A: confirm the 4 in-scope classes are the right set, or cut/add.

No code until you choose.

## Sources (corpus grounding)

- Padding oracle: [NCC Group](https://www.nccgroup.com/sg/research-blog/cryptopals-exploiting-cbc-padding-oracles), [Rizzo-Duong WOOT'10](https://static.usenix.org/legacy/events/woot10/tech/full_papers/Rizzo.pdf), Go jwx advisory GMS-2023-1826
- GCM nonce reuse: [Böck et al. WOOT'16](https://www.usenix.org/conference/woot16/workshop-program/presentation/bock), [nonce-disrespect](https://github.com/nonce-disrespect/nonce-disrespect), [CVE-2026-81019](https://www.rapid7.com/db/vulnerabilities/cve-2026-81019/)
- ECB cut-and-paste: Cryptopals Set 2 Challenge 13, [PortSwigger encryption-oracle lab writeup](https://bytemastermind.github.io/posts/writeups/ctf/ps-bl-auth-bypass-via-encryption-oracle)
- Length extension: [length-extension-attacks (2025)](https://00f.net/2025/10/23/length-extension-attacks/), [SANS ISC diary 22792](https://isc.sans.edu/diary/22792)
