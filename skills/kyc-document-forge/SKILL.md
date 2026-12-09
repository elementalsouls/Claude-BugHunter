---
name: kyc-document-forge
description: Bypass KYC verification by exploiting document upload, liveness check, or onboarding state manipulation. Use when the user mentions KYC bypass, document forge, Jumio, liveness, onboarding gate.
category: custom
sources: phenom.ai, strix (Apache-2.0), artex, claude-red
---

---
name: kyc-document-forge
description: Bypass KYC verification by exploiting document upload, liveness check, or onboarding state manipulation. Use when the user mentions KYC bypass, document forge, Jumio, liveness, onboarding gate.
---

# KYC Document Forge

## Attack vectors
1. **State manipulation** — advance onboarding steps via API without completing KYC
2. **Document reuse** — use leaked/dumped real documents from other breaches
3. **Liveness bypass** — v4l2loopback virtual camera with real photo
4. **Dev/staging** — KYC often disabled or auto-approved in non-prod
5. **Race condition** — submit KYC and access features before verification completes

## Jumio specific
- `POST /api/v1/onboarding/start` may advance steps to PROGRESS_SAVED
- Zoom sweet spot for liveness: 1.45x (1.33 = "move closer", 1.6 = "move away")
- Real documents from dumps pass classifier; synthetic ones don't
- Callback URL manipulation to receive approval webhook

## Pre-KYC endpoints
Some APIs expose functionality before KYC is complete:
```
GET /api/v1/my/accounts     → may work pre-KYC
GET /api/v1/my/tasks        → onboarding status
POST /api/v1/my/beneficiaries → add recipients pre-KYC
```
