---
name: http-protocol-mode
description: Detects pentest vs clean network mode and recommends HTTP/1.1 or HTTP/2. Use ONLY when the user explicitly asks for http-protocol-mode, modo http, detecta protocolo, red limpia, or to apply HTTP/2 vs HTTP/1.1. Never run proactively.
category: custom
sources: phenom.ai, strix (Apache-2.0), artex, claude-red
---

---
name: http-protocol-mode
description: Detects pentest vs clean network mode and recommends HTTP/1.1 or HTTP/2. Use ONLY when the user explicitly asks for http-protocol-mode, modo http, detecta protocolo, red limpia, or to apply HTTP/2 vs HTTP/1.1. Never run proactively.
disable-model-invocation: true
---

# HTTP protocol mode

**Explicit invoke only.** Do not run on session start or ambient network talk.

Rule: `.cursor/rules/http-protocol-mode.mdc` (`alwaysApply: false`)

## Workflow

1. Run detector:

```bash
py -3.12 .cursor/skills/http-protocol-mode/scripts/detect_http_mode.py
```

2. Branch on `mode`:

| mode | Protocol | Actions |
|------|----------|---------|
| `pentest` | HTTP/1.1 | Keep local proxy; do not reset WinHTTP; clients `--http1.1` / disable h2 |
| `clean` | HTTP/2 | Prefer h2/ALPN; optional DNS Cloudflare; optional `netsh winhttp reset proxy` **only if user confirms** |
| `ambiguous` | HTTP/1.1 | Same as pentest until cleared |

3. Report table: mode | protocol | proxy | dns | recommendation.

## Detect signals (script)

- TCP listen `127.0.0.1:8080` / `:::8080` + process name (certtool, burp, java, mitmproxy…)
- WinHTTP proxy → localhost
- Env `HTTP_PROXY`/`HTTPS_PROXY` → localhost
- Optional: user said pentest keywords in the ask (agent-side)

## Apply DNS (clean mode, needs admin)

```powershell
Set-DnsClientServerAddress -InterfaceAlias "Ethernet" -ServerAddresses "1.1.1.1","1.0.0.1"
```

Verify: `Get-DnsClientServerAddress -InterfaceAlias Ethernet -AddressFamily IPv4`

## Apply protocol hints (code/clients)

- **clean:** `httpx.Client(http2=True)`, curl with nghttp2 build if available, browsers default h2
- **pentest:** `httpx.Client(http2=False)`, `curl --http1.1`, respect `127.0.0.1:8080`

## Host facts (crew)

- Active NIC: Ethernet Intel I219-V @ 1 Gbps — ALPN `h2` + TLS1.3 confirmed apt
- System `curl.exe` Schannel may lack `--http2`; use Python httpx/h2 or browser for h2 checks

## Guardrails

- Never kill MITM mid-ops without explicit ask
- DNS change requires elevation — ask user to approve UAC / admin shell
- Respect `continual-learning-timing` under hot demand
