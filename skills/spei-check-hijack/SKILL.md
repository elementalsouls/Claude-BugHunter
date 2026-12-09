---
name: spei-check-hijack
description: Hijack SPEI transfers by exploiting exposed APIs, webhook callbacks, or CLABE generation endpoints. Use when the user mentions SPEI, CLABE, STP, transfer hijack, dispersiones.
category: custom
sources: phenom.ai, strix (Apache-2.0), artex, claude-red
---

---
name: spei-check-hijack
description: Hijack SPEI transfers by exploiting exposed APIs, webhook callbacks, or CLABE generation endpoints. Use when the user mentions SPEI, CLABE, STP, transfer hijack, dispersiones.
---

# SPEI Check Hijack

## Attack surface
1. **CLABE generation API** — create CLABEs linked to attacker account
2. **Transfer API** — initiate SPEI out with victim's funds
3. **Webhook callback** — intercept/forge incoming SPEI notifications
4. **Reconciliation API** — view all transfers in/out

## OPM/Transfer API (transfer.com)
```
POST /api/1.0/orders/          → create SPEI transfer
GET  /api/1.0/orders/{id}      → check status
POST /api/1.0/balances         → check account balance
GET  /api/1.0/banks/           → list banks
Header: X-Custom-Auth: {api_key}
```

## STP/SICLI patterns
- `POST /users/{id}/transactions/spei/send` with accountId not validated → IDOR SPEI
- HMAC scheme: `||METHOD|/path|TOKEN|base64(body)||` signed with SHA256(key)
