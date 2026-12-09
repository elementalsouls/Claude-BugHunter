---
name: fintech-idor-balance
description: Exploit IDOR vulnerabilities in balance, account, and transaction endpoints to access other users' financial data. Use when the user mentions IDOR, balance check, account enumeration, sequential IDs, UUID guessing.
category: custom
sources: phenom.ai, strix (Apache-2.0), artex, claude-red
---

---
name: fintech-idor-balance
description: Exploit IDOR vulnerabilities in balance, account, and transaction endpoints to access other users' financial data. Use when the user mentions IDOR, balance check, account enumeration, sequential IDs, UUID guessing.
---

# Fintech IDOR Balance

## Common IDOR endpoints
```
GET /api/v1/accounts/{id}/balance
GET /api/v1/users/{id}/transactions
GET /api/v1/wallets/{id}
GET /api/v1/customers/{id}
GET /api/v1/beneficiaries/{id}
GET /api/v1/statements/{id}
POST /api/v1/transfers (with victim's accountId)
```

## Attack flow
1. Get your own ID from authenticated session
2. Increment/decrement ID → access other accounts
3. For UUIDs: check if predictable (v1 = time-based), or leak from other endpoints
4. Check if auth token is validated against the resource owner

## Enumeration patterns
- Sequential integer IDs: `1, 2, 3...` 
- Predictable formats: `USR-0001`, `ACC-00001`
- Email-based: `/api/users?email=victim@x.com`
- Phone-based: `/api/users?phone=5512345678`

## Fintech-specific
- SPEI: CLABE as identifier → enumerate accounts
- Balance oracle: response time/size differences reveal balance ranges
- Statement IDOR: PDF download with sequential ID
