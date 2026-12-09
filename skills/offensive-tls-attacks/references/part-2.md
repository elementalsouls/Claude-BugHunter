# offensive-tls-attacks (continued - part 2)

```bash
# Query CT logs via crt.sh
curl -s "https://crt.sh/?q=%25.target.com&output=json" | \
  python3 -c "
import json, sys
data = json.load(sys.stdin)
domains = set()
for entry in data:
    name = entry.get('name_value', '')
    for d in name.split('\n'):
        domains.add(d.strip())
for d in sorted(domains):
    print(d)
"

# Monitor for new certificates in real-time
# Use certstream for live CT log monitoring
pip install certstream

# certstream_monitor.py
python3 -c "
import certstream

def callback(message, context):
    if message['message_type'] == 'certificate_update':
        all_domains = message['data']['leaf_cert']['all_domains']
        for domain in all_domains:
            if 'target.com' in domain:
                print(f'New cert: {domain}')

certstream.listen_for_events(callback, url='wss://certstream.calidog.io/')
"
```

```bash
# Enumerate subdomains from CT logs using subfinder or amass
subfinder -d target.com -sources crtsh
amass enum -d target.com -src -ip
```

---

## Detection / Defender View

Defenders should monitor for the following indicators of TLS attacks:

- **Downgrade probes**: Connections attempting SSLv2, SSLv3, or TLS 1.0 from modern client fingerprints. A client advertising a modern TLS stack but then falling back to SSLv3 is suspicious. Log and alert on protocol version mismatches between ClientHello capabilities and the negotiated version.
- **Heartbleed scanning**: Heartbeat requests with a declared payload length larger than the actual payload. IDS signatures exist for the malformed heartbeat pattern. Monitor for repeated heartbeat requests from the same source.
- **Compression oracle probing**: Rapid sequences of requests with incrementally varying parameters to the same endpoint, combined with precise response size measurement. This pattern indicates BREACH or CRIME exploitation attempts.
- **Certificate pinning bypass**: On mobile backends, monitor for connections from known application builds that present unexpected TLS client fingerprints (JA3/JA4 hashes) -- this indicates an instrumented runtime.
- **0-RTT replay**: Monitor application logs for duplicated non-idempotent operations. Implement server-side replay caches (anti-replay mechanisms per RFC 8446 Section 8) and reject 0-RTT data for state-changing operations.
- **CT monitoring**: Defenders should proactively monitor CT logs for unauthorized certificates issued for their domains. This detects both compromised CAs and domain validation attacks.

Remediation priorities: disable SSLv2, SSLv3, TLS 1.0, and TLS 1.1 entirely; remove all export, NULL, RC4, DES, and 3DES cipher suites; deploy HSTS with `includeSubDomains` and `preload`; disable TLS compression; use TLS 1.3 as the preferred protocol; reject 0-RTT early data for non-idempotent endpoints; implement certificate pinning with backup pins and reporting; enable OCSP stapling.

---

## Engagement Cheatsheet

| Vulnerability          | Tool / Check                  | Indicator                                      |
|------------------------|-------------------------------|------------------------------------------------|
| POODLE (SSLv3)         | testssl.sh --poodle           | SSLv3 with CBC ciphers accepted                |
| DROWN (SSLv2)          | testssl.sh --drown            | SSLv2 support or shared RSA key with SSLv2 host|
| FREAK (export ciphers) | testssl.sh --freak            | RSA_EXPORT cipher suites accepted              |
| BEAST (TLS 1.0 CBC)    | testssl.sh --beast            | TLS 1.0 with CBC cipher negotiated             |
| CRIME                  | testssl.sh --crime            | TLS-level compression enabled                  |
| BREACH                 | Content-Encoding: gzip + reflection | HTTP compression + secret + reflected input |
| Heartbleed             | testssl.sh --heartbleed       | OpenSSL 1.0.1 to 1.0.1f with heartbeat ext    |
| Cert validation        | grep -rn verify=False         | Disabled verification in source code           |
| Cert pinning (mobile)  | objection / Frida             | Pin bypass allows proxy interception           |
| HSTS missing           | curl -sI + header check       | No Strict-Transport-Security header            |
| 0-RTT replay           | openssl s_client -early_data  | Server accepts and processes early data         |
| mTLS weakness          | openssl s_client -cert        | Server accepts rogue client certificates       |

Protocol version risk summary:
- SSLv2: catastrophically broken (DROWN). Must be disabled everywhere.
- SSLv3: broken (POODLE). Must be disabled everywhere.
- TLS 1.0: weak (BEAST, deprecated by RFC 8996). Disable.
- TLS 1.1: no known protocol attacks but deprecated by RFC 8996. Disable.
- TLS 1.2: secure with correct cipher suite selection (AEAD ciphers only).
- TLS 1.3: secure. Watch 0-RTT replay for non-idempotent operations.

---

## Key References

- Moller, B. et al. "This POODLE Bites: Exploiting the SSL 3.0 Fallback." Google Security Advisory, 2014.
- Aviram, N. et al. "DROWN: Breaking TLS using SSLv2." USENIX Security 2016.
- Beurdouche, B. et al. "A Messy State of the Union: Taming the Composite State Machines of TLS." IEEE S&P 2015.
- Duong, T. and Rizzo, J. "Here Come the XOR Ninjas." (BEAST) Ekoparty 2011.
- Rizzo, J. and Duong, T. "The CRIME Attack." Ekoparty 2012.
- Gluck, Y. et al. "BREACH: Reviving the CRIME Attack." Black Hat USA 2013.
- CVE-2014-0160: OpenSSL Heartbleed. https://heartbleed.com
- RFC 8446: The Transport Layer Security (TLS) Protocol Version 1.3, Section 8 (0-RTT and Anti-Replay).
- RFC 8996: Deprecating TLS 1.0 and TLS 1.1.
- CWE-295: Improper Certificate Validation.
- CWE-319: Cleartext Transmission of Sensitive Information.
- CWE-757: Selection of Less-Secure Algorithm During Negotiation.
- testssl.sh: https://testssl.sh
- sslyze: https://github.com/nabla-c0d3/sslyze
- Frida: https://frida.re
- Objection: https://github.com/sensepost/objection
