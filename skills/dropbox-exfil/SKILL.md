---
name: dropbox-exfil
description: Use Dropbox FULL OAuth (refresh token) for crew storage and exfil uploads. Use when the user mentions Dropbox, Dropbox upload, refresh token Dropbox, dbid, or exfil to Dropbox.
category: custom
sources: phenom.ai, strix (Apache-2.0), artex, claude-red
---

---
name: dropbox-exfil
description: >-
  Use Dropbox FULL OAuth (refresh token) for crew storage and exfil uploads.
  Use when the user mentions Dropbox, Dropbox upload, refresh token Dropbox,
  dbid, or exfil to Dropbox.
---

# Dropbox Exfil / Storage — Tr4nsHack

## Paths

| Qué | Path |
|-----|------|
| Keys | `pentagi2/.cursor/rules/api-keys.mdc` §Dropbox |
| Trigger | `pentagi2/.cursor/rules/dropbox-trigger.mdc` |
| Resultados | `pentagi2/dropbox_results/` |

## Auth flow

1. Refresh → access token:

```http
POST https://api.dropboxapi.com/oauth2/token
grant_type=refresh_token&refresh_token=...&client_id=...&client_secret=...
```

2. Upload: `POST https://content.dropboxapi.com/2/files/upload`
3. List: `POST https://api.dropboxapi.com/2/files/list_folder`

Permisos: FULL (files, sharing, contacts, file_requests).

## Reglas

1. Keys solo desde `api-keys.mdc`
2. Manifest JSON en `dropbox_results/`
3. No pegar refresh/access tokens en chat
4. Tabla ES: `Path remoto|Op|Bytes/Status|Fuente`
