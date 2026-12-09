---
name: intelx-search
description: Search Intelligence X (intelx.io) for OSINT leaks, stealer logs, emails, domains, phone numbers, pastes, and credentials via phonebook and intelligent search. Use when the user mentions IntelX, Intelligence X, intelx.io, leak search, stealer logs, phonebook, breach data, or OSINT against emails/domains/phones.
category: custom
sources: phenom.ai, strix (Apache-2.0), artex, claude-red
---

---
name: intelx-search
description: >-
  Search Intelligence X (intelx.io) for OSINT leaks, stealer logs, emails,
  domains, phone numbers, pastes, and credentials via phonebook and intelligent search.
  Use when the user mentions IntelX, Intelligence X, intelx.io, leak search,
  stealer logs, phonebook, breach data, or OSINT against emails/domains/phones.
---

# IntelX Search — Tr4nsHack

Búsquedas OSINT contra **Intelligence X** (`https://2.intelx.io`) con la API key del equipo.

## Cuándo usar este skill

- Enumerar **emails**, **dominios**, **URLs** o **teléfonos** (phonebook)
- Buscar **leaks**, **stealer logs**, **pastes**, **whois**, **darknet**
- Leer contenido de archivos indexados (`storageid`)
- Verificar **créditos** restantes antes/después de buscar
- Recon contra un target de pentest (fintech, portal, empleados)

**No usar** para Identity Portal / Search Data Leaks (`4.intelx.io`) — eso está en `checkers/intelx_client.py`.

## Phonebook mode — flujo canónico (único)

**No hay skill separado de phonebook.** El modo phonebook vive en **este** skill:

| Qué | Path |
|-----|------|
| Skill + docs | `C:\Users\dh01_\.cursor\skills\intelx-search\SKILL.md` |
| Script CLI | `C:\Users\dh01_\.cursor\skills\intelx-search\intelx_search.py` |
| Regla trigger | `pentagi2/.cursor/rules/intelx-trigger.mdc` |
| Key / URL | `pentagi2/.cursor/rules/api-keys.mdc` |

**Comando único recomendado:**

```bash
py -3.12 "C:\Users\dh01_\.cursor\skills\intelx-search\intelx_search.py" <dominio> --mode phonebook --target emails --save
```

Targets válidos: `domains` \| `emails` \| `urls` (API: 1 \| 2 \| 3). **No** reimplementar `/phonebook/search` en scripts nuevos; importar `phonebook_search()` de este módulo.

Scripts legacy en `pentagi2/*_attack/*_intelx*.py` (p. ej. `stp_attack/stp_intelx.py`, `listo_attack/listo_intelx_search.py`) son el patrón histórico del equipo — **deprecados** para búsquedas nuevas; conservados solo como referencia de parsing.

## API key — source of truth

1. **Leer primero** `pentagi2/.cursor/rules/api-keys.mdc` (sección IntelX)
2. Si falta en reglas: variable de entorno `INTELX_KEY`
3. **Nunca pedir la key al usuario** si ya está en `api-keys.mdc`

El script `intelx_search.py` parsea la key desde ese archivo automáticamente.

```python
# Referencia — NO duplicar en scripts nuevos; importar del helper
from intelx_search import get_api_key, get_base_url
```

## Créditos free tier (aprox.)

| Endpoint | Límite | Costo |
|----------|--------|-------|
| `/intelligent/search` | ~500 | 1 crédito/búsqueda |
| `/phonebook/search` | ~100 | 1 crédito/búsqueda |
| `/file/read` | ~1000 | 1 crédito/archivo |
| `/intelligent/search/result` | — | Gratis (poll) |
| `/phonebook/search/result` | — | Gratis (poll) |
| `/authenticate/info` | — | Gratis |

**Reglas:** `check_credits()` antes de campañas largas; preferir phonebook para emails; limitar `maxresults` (default script: 50 intelligent / 200 phonebook); usar `/file/preview` antes de `/file/read` cuando baste una muestra.

### Reporte de créditos (OBLIGATORIO)

**Cada operación costosa** (`/intelligent/search`, `/phonebook/search`, `/file/read`) debe:

1. Llamar `check_credits()` **antes** y **después**
2. Imprimir en consola el resumen vía `format_credits_report()`:

```
[IntelX] /phonebook/search | antes: 99/100 | después: 98/100 | usado: 1
```

3. Incluir en el JSON guardado un bloque `credits` con `before`, `after` y `summary`
4. **Reportar al usuario en español** los créditos restantes tras cada búsqueda (no omitir)

El script `intelx_search.py` hace esto automáticamente con `run_with_credits_tracking()`.

## Presentación de resultados en chat (OBLIGATORIO)

Siempre que el usuario pida **resultados**, **muéstrame**, **qué encontraste**, o al cerrar una búsqueda con hallazgos:

1. **Responder con tabla markdown en el chat** — no usar canvas a menos que el usuario lo pida
2. **Columnas mínimas:** `Tipo` | `Valor/Selector` | `Fuente/Bucket` | `Fecha` (si aplica)
3. **Phonebook:** columna `Tipo` = `email` | `phone` | `domain` | `url` (tabla única o una por tipo)
4. **Intelligent:** filas por record — nombre/selector, bucket, fecha del leak
5. **Mostrar solo top 20–50 filas** en chat; indicar `*N más en <ruta JSON>*`
6. **Créditos** debajo o como última fila: endpoint, antes → después, usado
7. Usar `format_results_table(payload, limit=25)` o CLI `--table` tras `--save` para snippet reutilizable

```python
from intelx_search import format_results_table
md = format_results_table(payload, limit=25)  # pegar en respuesta al usuario
```

## Buckets disponibles (free)

`darknet`, `dns`, `documents.public`, `dumpster`, `leaks.logs`, `leaks.restricted`, `leaks.public`, `pastes`, `usenet`, `web.public`, `web.gov`, `whois`

Filtrar en intelligent search: `"buckets": ["leaks.logs", "pastes", "darknet"]`

## Flujo async (obligatorio)

```
POST /intelligent/search  ──► { "id": "<uuid>" }
        │
        ▼ poll (gratis)
GET /intelligent/search/result?id=<uuid>&limit=N&offset=0
        │
        ▼ status=2 → records[] con storageid, systemid, bucket, name, size
GET /file/read?type=0&storageid=<id>&bucket=<bucket>   (cuesta crédito)
```

Phonebook: mismo patrón con `/phonebook/search` → `/phonebook/search/result` → campo `selectors[]`.

## Endpoints principales

### POST `/intelligent/search`

```json
{
  "term": "mendel.com",
  "buckets": ["leaks.logs", "pastes", "darknet"],
  "maxresults": 50,
  "media": 0,
  "sort": 2,
  "timeout": 20,
  "terminate": []
}
```

Respuesta: `{"id": "uuid"}`

### GET `/intelligent/search/result`

Params: `id`, `limit`, `offset`

Respuesta: `{"status": 2, "records": [{"name","bucket","storageid","systemid","size","date",...}]}`

- `status`: 0/1 = en progreso, 2 = terminado

### POST `/phonebook/search`

```json
{
  "term": "mendel.com",
  "maxresults": 200,
  "media": 0,
  "target": 1,
  "timeout": 20
}
```

**target:** `0`=mezcla, `1`=domains, `2`=emails, `3`=urls, `4`=phones. CLI: `--target all` corre las 4 búsquedas tipadas (4 créditos).

### GET `/phonebook/search/result`

Respuesta: `{"status": 2, "selectors": [{"selectortype": 1, "selectortypeh": "Email Address", "selectorvalue": "user@mendel.com", ...}]}`

El JSON guardado por el script estructura resultados en `results.emails`, `results.phones`, `results.domains`, `results.urls` más `counts` por tipo.

### GET `/authenticate/info`

Respuesta incluye paths y créditos usados/restantes por endpoint.

### GET `/file/read` | `/file/preview` | `/file/view`

Params típicos: `type=0`, `storageid`, `bucket`, opcional `systemid`

## Script reutilizable

Ejecutar desde cualquier cwd (resuelve key y output dir de pentagi):

```bash
# Créditos
python ~/.cursor/skills/intelx-search/intelx_search.py dummy --mode credits

# Phonebook emails (1 crédito)
python ~/.cursor/skills/intelx-search/intelx_search.py mendel.com --mode phonebook --target emails --save

# Phonebook teléfonos (1 crédito)
python ~/.cursor/skills/intelx-search/intelx_search.py mendel.com --mode phonebook --target phones --save

# Phonebook completo: emails + phones + domains + urls (4 créditos)
python ~/.cursor/skills/intelx-search/intelx_search.py mendel.com --mode phonebook --target all --save

# Intelligent search + preview de 3 archivos
python ~/.cursor/skills/intelx-search/intelx_search.py "mendel.com password" --mode intelligent --buckets "leaks.logs,pastes" --read-first 3 --save
```

Como librería:

```python
import sys
sys.path.insert(0, r"C:\Users\dh01_\.cursor\skills\intelx-search")
from intelx_search import (
    check_credits, search_intelligent, phonebook_search, phonebook_search_all,
    read_file, save_results,
)

credits = check_credits()
pb = phonebook_search("example.com", target="phones", maxresults=100)
pb_all = phonebook_search_all("example.com", maxresults=100)
records = search_intelligent("example.com", buckets=["leaks.logs"], maxresults=30)
if records.get("records"):
    rec = records["records"][0]
    text = read_file(rec["storageid"], bucket=rec["bucket"], prefer_preview=True)
save_results({"credits": credits, "phonebook": pb, "search": records}, prefix="example_recon")
```

## Guardar resultados

Siempre persistir en `pentagi2/intelx_results/` con timestamp:

- `{prefix}_{YYYYMMDD_HHMMSS}.json`
- Usar `--save` en CLI o `save_results()` en Python

## Scripts existentes en pentagi (referencia)

| Script | Uso |
|--------|-----|
| `stp_attack/stp_intelx.py` | Phonebook + intelligent + preview (patrón base) |
| `listo_attack/listo_intelx_search.py` | Phonebook emails + intelligent + preview |
| `mendel_attack/mendel_intelx.py` | Recon dominio Mendel |
| `primetime_attack/intelx_read.py` | search + read_file multi-endpoint |
| `checkers/intelx_client.py` | Leaks API Identity (`4.intelx.io`) — producto distinto |

Preferir `intelx_search.py` del skill para búsquedas nuevas; consultar scripts viejos solo para lógica de parsing específica.

## Workflow recomendado

1. `check_credits()` — confirmar cupo
2. **Phonebook** del dominio: `--target all` o por tipo (`emails`, `phones`, …) → **mostrar créditos antes/después**
3. **Intelligent search** con buckets acotados (`leaks.logs`, `pastes`) → **mostrar créditos**
4. **Preview** antes de read completo
5. `save_results()` en `intelx_results/` (incluye bloque `credits` por operación)
6. **Informar al usuario** créditos restantes por endpoint al cerrar la búsqueda
7. **Tabla markdown en chat** con top resultados (ver sección «Presentación de resultados»)
8. Parsear creds con parsers del proyecto (`intellix_parser`, regex email:pass)

## Errores comunes

| HTTP | Causa |
|------|-------|
| 401 | Key inválida o bucket no autorizado en tier free |
| 402 | Sin créditos en ese endpoint |
| status≠2 tras poll | Aumentar timeout o reintentar poll (gratis) |
