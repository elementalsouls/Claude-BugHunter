---
name: postman-api
description: List and export Postman workspaces, collections, and environments via PMAK. Use when the user mentions Postman, PMAK, getpostman API, Postman collections, or Postman environments.
category: custom
sources: phenom.ai, strix (Apache-2.0), artex, claude-red
---

---
name: postman-api
description: >-
  List and export Postman workspaces, collections, and environments via PMAK.
  Use when the user mentions Postman, PMAK, getpostman API, Postman collections,
  or Postman environments.
---

# Postman API — Tr4nsHack

## Paths

| Qué | Path |
|-----|------|
| Keys | `pentagi2/.cursor/rules/api-keys.mdc` §Postman |
| Trigger | `pentagi2/.cursor/rules/postman-trigger.mdc` |
| Resultados | `pentagi2/postman_results/` |
| API | `https://api.getpostman.com` |

## Auth

Header `X-Api-Key: <POSTMAN_API_KEY>`.

```bash
curl -s https://api.getpostman.com/me -H "X-Api-Key: $POSTMAN_API_KEY"
curl -s https://api.getpostman.com/collections -H "X-Api-Key: $POSTMAN_API_KEY"
```

## Reglas

1. No pegar PMAK en chat
2. Al exportar envs: redactar secrets en resumen chat; full dump solo en JSON local
3. Guardar en `postman_results/`
4. Tabla: `Workspace/Collection|ID|Items|Fuente`
