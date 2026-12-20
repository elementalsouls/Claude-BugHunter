---
name: hunt-crypto
description: "Hunt non-JWT application cryptography flaws that pay — ECB cut-and-paste block forgery, CBC padding-oracle token decrypt/forge, length-extension against homemade H(secret‖msg) MACs, and static-IV / hardcoded-key client crypto. Reportable ONLY with a forged artifact, recovered plaintext, or decrypt — never 'looks like weak crypto'. JWT alg:none / key-confusion → hunt-jwt-crypto; weak/predictable reset-session tokens → hunt-ato / hunt-brute-force / hunt-session; TLS cipher suites → hunt-tls-network (mostly always-rejected). Use when an app round-trips an attacker-visible encrypted cookie, token, or signed blob you can tamper with and replay."
report_count: 0
sources: portswigger_research, github, cve
---

# HUNT-CRYPTO — Forgeable application crypto (A02 Cryptographic Failures)

Non-JWT crypto on web/API targets. The paid corpus for these classes is thin —
most "weak crypto" is CTF material or appliance CVEs, and most of what scanners
flag (SSL ciphers, "uses MD5 somewhere") is always-rejected noise. This skill is
deliberately narrow: four classes that produce a **concrete forged artifact**,
and a large reject list so you don't file self-inflicted theory.

## When this fires

The app hands you an encrypted/signed value you can see, change, and replay:
- A cookie or token that is base64/hex and decodes to bytes, not JSON (`Set-Cookie: session=<blob>`)
- A `?sig=` / `?token=` / `?data=` parameter that round-trips through server decryption
- A "share link", "download token", or "reset blob" built by client-visible crypto

Not JWT (`eyJ...` → `hunt-jwt-crypto`). Not a random-looking reset code
(→ `hunt-ato` Path 3 / `hunt-brute-force`).

## The four classes

### 1. ECB block forgery (cut-and-paste)

**Signal (real-time detectable):** the ciphertext is a multiple of 16 bytes, and
when you submit a field with two identical 16-byte plaintext chunks, the
corresponding ciphertext blocks come back **identical**. Identical blocks → ECB.

```bash
# base64-decode the token, check length % 16 == 0, look for repeated 16-byte blocks
echo "$TOKEN" | base64 -d | xxd -c 16 | awk '{print $0}' | sort | uniq -d
# if any 16-byte block repeats within one token, suspect ECB
```

**Exploit:** blocks are independent, so splice them. Register a username padded so
`role=user` lands on a block boundary, then cut the `admin`-containing block from
a crafted input and paste it over `user`. Forge `role=admin` / swap an object ID.
Canonical technique: Cryptopals Set 2 Challenge 13.

**Reportable only** with a forged token that the server accepts as a different
identity/role. "ECB detected" alone is rejected.

### 2. CBC padding oracle

**Signal:** the app decrypts an attacker-supplied CBC blob and returns a
**distinguishable** result for bad-padding vs valid-padding-bad-content — a
different status (500 vs 403), a different error string, or a measurable timing
gap. Flip the last byte of the second-to-last block and watch the response change.

**Exploit:** the padding-validity oracle lets you decrypt the ciphertext byte by
byte, and encrypt chosen plaintext (forge a valid token). Use a real tool
(`padbuster`, or a scripted attack) — never hand-roll the byte math.

**Reportable only** with recovered plaintext or a forged token the server accepts.
A theoretical oracle with no decrypt is rejected.

### 3. Length extension on homemade MAC

**Signal:** a signature is `md5|sha1|sha256(secret + data)` — not HMAC. Spot it
from a hex digest of the tell-tale length (32/40/64 chars) over concatenated data,
visible in JS, API docs, or a `sig=` param that covers user-controlled fields.

**Exploit:** without knowing the secret, append data and compute a valid signature
for `secret + data + padding + attacker_data` (tool: `hashpump` / `hash_extender`).
Forge a signed request for a privileged action.

**Reportable only** with a forged valid signature. **HMAC is immune** — if the
construction is `HMAC(secret, data)`, this class does not apply; stop.

### 4. Static IV / hardcoded key in client code

**Signal:** an IV or key literal in a JS bundle or mobile app, or the same IV
reused across ciphertexts (first 16 bytes identical). Grep bundles for
`createCipheriv`, `CryptoJS.AES`, hardcoded hex/base64 key material.

**Exploit:** a hardcoded key decrypts everything; a reused IV in CTR/stream mode
reuses keystream, so XOR of two ciphertexts leaks plaintext. GCM nonce reuse
additionally leaks the auth subkey → tag forgery (Böck, "Nonce-Disrespecting
Adversaries").

**Reportable only** with decrypted data or a forged ciphertext. A key literal with
no demonstrated decrypt is rejected.

## Always-rejected (do not file — bake this into your own Gate 0)

| Rejected | Why |
|---|---|
| SSL/TLS weak cipher suites, missing HSTS | Best-practice, no attacker position → already on the bundle's always-rejected list |
| "App uses MD5 / SHA-1 somewhere" | Not a vuln without a forged artifact |
| "ECB detected" with no forged token | A property, not an exploit |
| Padding oracle with no recovered plaintext | Theory — prove the decrypt |
| Hardcoded key with no decrypt demonstrated | Prove it decrypts real data |
| Length extension against HMAC | HMAC is immune by construction |

## Gate 0 validation

Before any report, answer all three:

1. **What is the forged artifact?** A specific token/signature/ciphertext the
   server accepts that you created. No artifact = no report.
2. **What does it let the attacker DO?** Become another user/admin, read another
   user's data, or forge a privileged action. Tie it to a concrete identity/role/record.
3. **Reproducible in 10 minutes from scratch?** Fresh session → capture blob →
   run the attack → server accepts your forgery. If not reproducible, refine before filing.

## Related skills & boundaries

- **`hunt-jwt-crypto`** — owns JWT alg:none, RS256→HS256 key confusion, kid/jku. Any `eyJ...` token goes there.
- **`hunt-ato` / `hunt-brute-force` / `hunt-session` / `hunt-forgot-password`** — own weak/predictable/low-entropy reset & session tokens. Token-entropy findings go there, not here.
- **`hunt-tls-network`** — owns TLS cipher/HSTS/cert findings (triage honestly; most are always-rejected).
- **`security-arsenal`** — load the block-crypto detection one-liners and the always-rejected list before filing.
- **`triage-validation`** — apply the 7-Question Gate; a crypto finding needs a forged artifact + concrete impact, never "the crypto looks weak".

## Technique sources (research-derived; not padded with CTF as if bounty)

- CBC padding oracle: Vaudenay 2002; Rizzo-Duong WOOT'10; Go `lestrrat-go/jwx` advisory GMS-2023-1826
- ECB cut-and-paste: Cryptopals Set 2 Challenge 13 (technique, not a bounty)
- GCM/IV nonce reuse: Böck et al. "Nonce-Disrespecting Adversaries" WOOT'16; CVE-2016-0270, CVE-2017-5933, CVE-2026-81019 (appliance/library, routed to the CVE index)
- Length extension: homemade `H(secret‖msg)` constructions; HMAC excluded by design
