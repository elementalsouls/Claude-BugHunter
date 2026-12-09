---
name: censys-search
description: Search Censys for hosts, certificates, and internet-facing services. Use when the user mentions Censys, cert search, certificates Censys, or OSINT against TLS certs / hosts on search.censys.io.
category: custom
sources: phenom.ai, strix (Apache-2.0), artex, claude-red
---

---
name: censys-search
description: >-
  Search Censys for hosts, certificates, and internet-facing services.
  Use when the user mentions Censys, cert search, certificates Censys,
  or OSINT against TLS certs / hosts on search.censys.io.
---

# Censys Search — Tr4nsHack

## Paths

| Qué | Path |
|-----|------|
| Keys | `pentagi2/.cursor/rules/api-keys.mdc` §Censys |
| Trigger | `pentagi2/.cursor/rules/censys-trigger.mdc` |
| Resultados | `pentagi2/censys_results/` |
| API | `https://search.censys.io/api` |

## Auth

Basic Auth: `API_ID:API_SECRET` desde `api-keys.mdc`.

```bash
# Ejemplo hosts
curl -s -u "$CENSYS_API_ID:$CENSYS_API_SECRET" \
  "https://search.censys.io/api/v2/hosts/search?q=services.tls.certificates.leaf.names%3Atarget.com"
```

## Orden

Complemento de Shodan (certs/hosts). Tras IntelX+Shodan en recon completo (`arsenal-product-order.mdc`).

## Reglas

1. No pedir keys
2. Guardar JSON en `censys_results/{target}_YYYYMMDD_HHMMSS.json`
3. Tabla ES top 20–50: `Host/Cert|Servicios|Org|Fuente`
