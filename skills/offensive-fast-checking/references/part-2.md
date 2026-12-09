# offensive-fast-checking (continued - part 2)

- [ ] Identify SSE endpoints (`Content-Type: text/event-stream`)
- [ ] Test for authentication bypass
- [ ] Test for CSRF on SSE connections
- [ ] Test for cross-user data leakage
- [ ] Test for message injection

## Additional Security Checks

- [ ] Check for DOM-based attacks
- [ ] Check for frame injection
  - [ ] Check for Clickjacking defenses (X-Frame-Options, CSP frame-ancestors).
- [ ] Check for local privacy vulnerabilities
- [ ] Persistent cookies
- [ ] Caching
- [ ] Sensitive data in URL parameters
- [ ] Forms with autocomplete enabled
- [ ] Follow up any information leakage
- [ ] Check for weak SSL ciphers
- [ ] CSP/Trusted Types enforcement; XFO and frame‑ancestors set correctly.
- [ ] Service worker and PWA cache poisoning risks.
- [ ] Subresource Integrity (SRI) on third‑party scripts.
- [ ] Web Cache Poisoning/Deception checks (vary headers, CDN keys, 3xx cacheability).
- [ ] Service worker scope abuse and offline cache poisoning.

### WAF Bypass Testing

- [ ] Identify WAF (Headers, Cookies, JS Objects, Block Pages, Routes).
- [ ] Fingerprint WAF (Lowercase methods, Tabs, specific behaviors).
- [ ] Use Residential/Mobile IPs / Proxy Rotation.
- [ ] Fortify Headless Browsers (`undetected_chromedriver`, stealth plugins).
- [ ] Find & Use Origin IP (see Recon section).
- [ ] Use WAF Solver Tools (`BypassWAF`, `Cfscrape`).
- [ ] Analyze/Reverse Engineer JS Challenges.
- [ ] Defeat Browser/TLS Fingerprinting.
- [ ] Simulate Human Behavior (Delays, Navigation, Mouse).
- [ ] Apply Payload Obfuscation/Encoding (Specific to Vuln Type - see SQLi/XSS sections).
  - SQLi: Comments (`/**/`), Encoding, Case Variation.
  - XSS: Obfuscation, different tags/events, encoding.
- [ ] HTTP/2/3 behavior differences, domain fronting checks, SNI/Host mismatch.
