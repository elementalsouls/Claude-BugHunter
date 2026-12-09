# offensive-crypto-attacks (continued - part 2)

| Target                 | Tool / Technique          | First Step                                    |
|------------------------|---------------------------|-----------------------------------------------|
| Encrypted cookie (CBC) | padbuster                 | Modify last byte, observe response difference |
| Encrypted token (ECB)  | Custom Python             | Send repeated blocks, check for repetition    |
| MAC = H(secret+msg)    | hashpumpy                 | Confirm Merkle-Damgard hash, try extensions   |
| RSA public key         | RsaCtfTool                | Extract n and e, check key size and factors   |
| Session token (PRNG)   | Custom Python             | Collect 624+ outputs, clone MT state          |
| Auth endpoint          | Timing script             | Measure response time per byte position       |
| AES-GCM encrypted API  | Custom Python / SageMath  | Detect nonce reuse across captured messages   |
| Password-derived key   | hashcat / custom script   | Identify KDF, check iteration count           |

Ciphertext identification heuristics:
- Length is multiple of 8 bytes: likely DES/3DES in CBC/ECB.
- Length is multiple of 16 bytes: likely AES in CBC/ECB.
- Length is plaintext + 16 bytes (tag): likely AES-GCM.
- Fixed-length output regardless of input: likely a hash, not encryption.

---

## Key References

- Vaudenay, S. "Security Flaws Induced by CBC Padding." EUROCRYPT 2002.
- Bleichenbacher, D. "Chosen Ciphertext Attacks Against Protocols Based on the RSA Encryption Standard PKCS#1." CRYPTO 1998.
- Duong, T. and Rizzo, J. "Practical Padding Oracle Attacks." USENIX WOOT 2010.
- Coppersmith, D. "Small Solutions to Polynomial Equations, and Low Exponent RSA Vulnerabilities." Journal of Cryptology, 1997.
- Joux, A. "Authentication Failures in NIST version of GCM." NIST Comment, 2006.
- CWE-327: Use of a Broken or Risky Cryptographic Algorithm.
- CWE-328: Use of Weak Hash.
- CWE-330: Use of Insufficiently Random Values.
- OWASP Password Storage Cheat Sheet (PBKDF2/Argon2id iteration guidance).
- RsaCtfTool: https://github.com/RsaCtfTool/RsaCtfTool
- padbuster: https://github.com/AonCyberLabs/PadBuster
- hashpumpy: https://github.com/bwall/HashPump
