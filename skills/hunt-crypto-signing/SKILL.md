---
name: hunt-crypto-signing
description: "Hunt custom (non-JWT) request signing and integrity failures — plain unkeyed hashes, hardcoded HMAC secrets in client bundles, client-supplied keys, and predictable key derivation (timestamp/user ID) that let an attacker tamper with protected payloads and recompute valid signatures. Use when requests carry signature, checksum, hmac, x-signature, or digest parameters outside standard JWT (`eyJ...`) tokens. Owns custom request-signing identification and forgery; `hunt-jwt-crypto` owns JWTs and `hunt-business-logic` owns unsigned tampering."
report_count: 1
sources: owasp_a02, cwe_345, cwe_321
---

# HUNT-CRYPTO-SIGNING — Custom Request Signing & Integrity Failures (OWASP A02 / CWE-345 / CWE-321)

## What actually pays

Applications protecting payments, coupons, webhooks, or state-changing API calls often implement a custom request signature (`signature`, `sig`, `hmac`, `checksum`, `x-signature`) instead of standard asymmetric tokens. It pays **High/Critical** when an attacker can modify a protected parameter (amount, price, user ID, role, destination) and recompute a valid signature accepted by the server.

Four common failure patterns:

- **Unkeyed hash / checksum (CWE-345)** — the signature is `md5(payload)` or `sha256(sorted_params)` with no server secret.
- **Hardcoded client secret (CWE-321)** — an HMAC key or salt is embedded in the frontend JS bundle or mobile client binary.
- **Client-supplied or algorithm-downgraded key** — the request carries a `key_id`, `pubkey`, or signing mode parameter that the server trusts without pinning.
- **Predictable / weak key derivation (CWE-916)** — the secret or nonce derives from observable fields such as `timestamp`, `user_id`, or `order_id`.

## Recon — is there a custom signing scheme?

Look for signature headers or body fields on sensitive mutations (checkout, transfer, webhook, export, profile update):

```
Headers:  X-Signature, X-HMAC, X-Digest, X-Request-Sig, X-Checksum
Body/QS:  signature=..., sig=..., checksum=..., hash=..., mac=...
Length:   32 hex chars (MD5), 40 hex chars (SHA-1), 64 hex chars (SHA-256), or Base64
```

Search downloaded frontend JS bundles for parameter names (`x-signature`, `createHmac`, `CryptoJS`, `subtle.sign`, `sha256`) to locate the canonicalization order and any embedded secret.

## Testing & Verification

1. **Test missing / stripped signature first** — remove the signature header/field or send an empty string. Some endpoints only verify the signature when present.
2. **Test replay across values or users** — replay an unchanged `(payload, signature)` pair across accounts or orders to check for missing nonce/timestamp/user binding.
3. **Identify the canonical input** — compare the captured hex/base64 digest against `sha256` / `md5` of candidate field concatenations (query string, sorted JSON, `amount|currency|order_id`) to distinguish unkeyed hashes from keyed HMAC.
4. **Verify impact with a minimal benign mutation** — recompute the signature for a harmless non-destructive change (such as a minimal test quantity or non-privileged test record you own) and confirm the server accepts the forged request rather than rejecting with `401`/`403`.

## False-positive traps

- Do **not** report a client-side signing helper if the server ignores the signature and enforces authorization/pricing independently — prove the server actually trusts the forged value.
- Do **not** confuse standard JWT (`eyJ...`) tokens with custom signing (`hunt-jwt-crypto` owns JWTs).
- Never test forged signatures against other users' accounts or live financial settlements; restrict verification to owned test data.
