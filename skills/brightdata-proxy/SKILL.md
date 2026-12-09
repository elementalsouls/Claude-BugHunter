---
name: brightdata-proxy
description: Route traffic through Bright Data ISP/residential proxy (brd.superproxy.io). Use when the user mentions Bright Data, brightdata, brd.superproxy, ISP proxy, isp_proxy1, or needs geo/IP rotation.
category: custom
sources: phenom.ai, strix (Apache-2.0), artex, claude-red
---

---
name: brightdata-proxy
description: >-
  Route traffic through Bright Data ISP/residential proxy (brd.superproxy.io).
  Use when the user mentions Bright Data, brightdata, brd.superproxy, ISP proxy,
  isp_proxy1, or needs geo/IP rotation.
---

# Bright Data Proxy — Tr4nsHack

## Paths

| Qué | Path |
|-----|------|
| Keys | `pentagi2/.cursor/rules/api-keys.mdc` §Bright Data |
| Trigger | `pentagi2/.cursor/rules/brightdata-trigger.mdc` |
| Resultados | `pentagi2/brightdata_results/` |

## Endpoint

- Host: `brd.superproxy.io:33335`
- User: `brd-customer-hl_25b43d3c-zone-isp_proxy1`
- Country: append `-country-us` al username
- Sticky IP: append `-ip-X.X.X.X`

```text
http://USER:PASS@brd.superproxy.io:33335
```

Password: si no está en `api-keys.mdc`, pedir solo el pass del dashboard.

## Reglas

1. No usar proxy en todo el traffic — solo geo burn / anti-block
2. Smoke test → guardar exit IP en `brightdata_results/`
3. Tabla: `Endpoint test|Exit IP/Country|Status|Fuente`
