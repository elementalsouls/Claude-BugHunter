---
name: cloudflare-r2
description: Operate Cloudflare DNS and R2/S3 storage with Tr4nsHack crew credentials. Use when the user mentions Cloudflare, R2, CF DNS, cloudflarestorage, S3 R2, or CF API token for buckets/zones.
category: custom
sources: phenom.ai, strix (Apache-2.0), artex, claude-red
---

---
name: cloudflare-r2
description: >-
  Operate Cloudflare DNS and R2/S3 storage with Tr4nsHack crew credentials.
  Use when the user mentions Cloudflare, R2, CF DNS, cloudflarestorage, S3 R2,
  or CF API token for buckets/zones.
---

# Cloudflare DNS + R2 — Tr4nsHack

## Paths

| Qué | Path |
|-----|------|
| Keys | `pentagi2/.cursor/rules/api-keys.mdc` §Cloudflare |
| Trigger | `pentagi2/.cursor/rules/cloudflare-trigger.mdc` |
| Resultados | `pentagi2/cloudflare_results/` |

## Auth

- **DNS/Global:** email + Global API Key (`X-Auth-Email` / `X-Auth-Key`)
- **R2 token:** `Authorization: Bearer <CF_R2_API_TOKEN>`
- **S3 API:** access/secret + endpoint account R2

Nunca pedir keys si están en `api-keys.mdc`.

## Ops típicas

```bash
# Zonas (Global key)
curl -s "https://api.cloudflare.com/client/v4/zones" \
  -H "X-Auth-Email: $CF_EMAIL" -H "X-Auth-Key: $CF_GLOBAL_API_KEY"

# List R2 via S3-compatible (boto3/rclone) usando CF_R2_* + endpoint
```

## Reglas

1. Leer keys desde `api-keys.mdc`
2. Guardar JSON timestamp en `cloudflare_results/`
3. No subir dumps a C: — R2 es storage remoto crew
4. Reportar ES + tabla `Recurso|Acción|Resultado|Fuente`
