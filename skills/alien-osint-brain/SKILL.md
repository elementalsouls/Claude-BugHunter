---
name: alien-osint-brain
description: "Navegación del sistema ALIEN Knowledge Card: doctrina oP, búsqueda local en osint_knowledge/, pipeline OSINT/pentest e integración con IntelX, Shodan y Octo."
category: custom
sources: phenom.ai, strix (Apache-2.0), artex, claude-red
---

---
name: alien-osint-brain
description: >-
  Navegación del sistema ALIEN Knowledge Card: doctrina oP, búsqueda local en
  osint_knowledge/, pipeline OSINT/pentest e integración con IntelX, Shodan y Octo.
---

# ALIEN OSINT Brain — Tr4nsHack

Skill de **navegación y orquestación** del conocimiento local. No reemplaza skills operativos (IntelX, Shodan, Octo) — los encadena.

## Cuándo usar

- Usuario pide **modo alien**, playbook, doctrina, o "cómo atacar X"
- Necesitas **referencia técnica local** antes de improvisar
- Quieres **encadenar** IntelX → Shodan → spray → exploit
- Buscas **payload**, wordlist, template nuclei o metodología OWASP/MASTG
- Engagement **fintech** — consultar playbooks propietarios

## Paths canónicos

| Qué | Path |
|-----|------|
| Doctrina (always-on) | `pentagi2/.cursor/rules/alien-knowledge-card.mdc` |
| Trigger | `pentagi2/.cursor/rules/alien-knowledge-trigger.mdc` |
| Índice JSON | `pentagi2/osint_knowledge/CURATED_INDEX.json` |
| README | `pentagi2/osint_knowledge/README.md` |
| Playbooks fintech | `pentagi2/osint_knowledge/fintech_playbooks/` |
| Master contexts | `pentagi2/.cursor/rules/*-master-context.mdc` |

## Pipeline automatizado (pasos)

### Fase 0 — Scope y contexto
1. Identificar target → leer `{target}-master-context.mdc` si existe
2. Leer `AGENTS.md` por deltas recientes
3. Revisar `{target}_attack/*.json` por estado previo

### Fase 1 — OSINT pasivo
```bash
# IntelX phonebook emails (1 crédito)
py -3.12 "C:\Users\dh01_\.cursor\skills\intelx-search\intelx_search.py" <dominio> --mode phonebook --target emails --save

# Shodan domain + InternetDB triage
py -3.12 "C:\Users\dh01_\.cursor\skills\shodan-search\shodan_search.py" <dominio> --mode domain --save
py -3.12 "C:\Users\dh01_\.cursor\skills\shodan-search\shodan_search.py" <IP> --mode internetdb --save
```

### Fase 2 — Superficie
- Grep JS bundles / source maps en artefactos del target
- Nuclei contra subs live:
```bash
nuclei -t "C:\xampp\htdocs\pentagi2\osint_knowledge\nuclei-templates" -u https://<host> -silent -json -o nuclei_out.json
```
- Consultar PAT local: `rg -i "<vector>" osint_knowledge/PayloadsAllTheThings/`

### Fase 3 — Cred test (scope required)
- Priorizar dev/stage/sec subdominios
- Scripts en `{target}_attack/` — no reimplementar API
- Guardar resultados JSON con timestamp

### Fase 4 — Exploit chain
- Consultar playbook fintech relevante
- Encadenar hallazgos (ej. leak → login → IDOR → SPEI)
- Octo si WAF/geo block: `octo_browser.py --mode start`

### Fase 5 — Reporte
Formato ES: resumen → superficie → CVEs → acciones P1/P2/P3

## Búsqueda local (grep patterns)

```bash
cd C:\xampp\htdocs\pentagi2

# Técnica / payload
rg -i "jwt" osint_knowledge/PayloadsAllTheThings/ --glob "*.md" -l
rg -i "idor" osint_knowledge/fintech_playbooks/
rg -i "spring boot" osint_knowledge/nuclei-templates/ -l

# Metodología mobile
rg -i "certificate pinning" osint_knowledge/methodologies/mastg/ -l

# OWASP cheat sheet
rg -i "oauth" osint_knowledge/playbooks/CheatSheetSeries/cheatsheets/ -l

# OSINT tool discovery
rg -i "email" osint_knowledge/awesome-osint/README.md
```

Usar **Glob** o **Grep** del agente con `path: osint_knowledge/` para búsquedas semánticas.

## Integración con skills operativos

| Skill | Rol en pipeline | Trigger rule |
|-------|-----------------|--------------|
| intelx-search | Fase 1 — leaks, stealer | intelx-trigger.mdc |
| shodan-search | Fase 1 — infra, CVEs | shodan-trigger.mdc |
| octo-browser | Fase 3+ — OPSEC browser | octo-browser-trigger.mdc |
| eplata-deep-enum | Target-specific deep enum | — |
| windows-autodefensa | Defensa host crew | — |

**Regla:** nunca reimplementar APIs de IntelX/Shodan/Octo — solo scripts canónicos.

## CURATED_INDEX.json

Leer al inicio de engagement nuevo para saber qué repos locales existen:
```python
import json
from pathlib import Path
idx = json.loads(Path(r"C:\xampp\htdocs\pentagi2\osint_knowledge\CURATED_INDEX.json").read_text())
[p for p in idx["sources"] if p["category"] == "fintech"]
```

## SecLists (index-only)

Repo clonado sparse — solo README. Para wordlists completas:
```bash
cd osint_knowledge/SecLists && git sparse-checkout set Discovery/Web-Content Passwords
```
Ver `osint_knowledge/SecLists/README.md` para estructura.

## Gaps — herramientas pagadas

Cuando free tier agota: Recorded Future, Flashpoint, Maltego CE limits, Babel Street, CrimeWall, Shadow Dragon. Documentar bloqueo y siguiente vector free.
