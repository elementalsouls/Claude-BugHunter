---
name: octo-browser
description: Automatizar Octo Browser vía Cloud API (perfiles, tags, proxies) y Local Client API (start/stop, CDP debug_port). Usar cuando el usuario mencione Octo Browser, octo profiles, antidetect browser, start profile octo, automation octo, o browser fingerprint profiles.
category: custom
sources: phenom.ai, strix (Apache-2.0), artex, claude-red
---

---
name: octo-browser
description: >-
  Automatizar Octo Browser vía Cloud API (perfiles, tags, proxies) y Local Client API
  (start/stop, CDP debug_port). Usar cuando el usuario mencione Octo Browser, octo profiles,
  antidetect browser, start profile octo, automation octo, o browser fingerprint profiles.
---

# Octo Browser — Tr4nsHack

Automatización de **Octo Browser** con dos APIs complementarias:

| API | Base URL | Auth | Requisito |
|-----|----------|------|-----------|
| **Cloud** | `https://app.octobrowser.net/api/v2/automation` | Header `X-Octo-Api-Token` | Solo internet + API key |
| **Local** | `http://localhost:58888` | Sesión desktop implícita | **App Octo Browser abierta** y usuario logueado |

## Cuándo usar este skill

- **Listar / crear / consultar perfiles** en la nube (Cloud API)
- **Arrancar / detener perfiles** en la máquina local (Local Client API)
- Obtener `ws_endpoint` / `debug_port` para Playwright, Puppeteer o Selenium
- Ver perfiles activos localmente (`GET /api/profiles/active`)
- Pentest con navegador antidetect (fintech, portales con fingerprinting)

**Workflow típico:** Cloud API crea/gestiona perfiles → Local API los lanza con `debug_port: true` → conectar automation → Local API `stop` al terminar.

## Paths canónicos

| Qué | Path |
|-----|------|
| Skill + docs | `C:\Users\dh01_\.cursor\skills\octo-browser\SKILL.md` |
| Script CLI | `C:\Users\dh01_\.cursor\skills\octo-browser\octo_browser.py` |
| Regla trigger | `pentagi2/.cursor/rules/octo-browser-trigger.mdc` |
| Key / URLs | `pentagi2/.cursor/rules/api-keys.mdc` |
| Resultados | `pentagi2/octo_results/` |

## API key — source of truth

1. **Leer primero** `pentagi2/.cursor/rules/api-keys.mdc` (sección Octo Browser)
2. Si falta en reglas: variable de entorno `OCTO_API_TOKEN`
3. **Nunca pedir la key al usuario** si ya está en `api-keys.mdc`

```python
import sys
sys.path.insert(0, r"C:\Users\dh01_\.cursor\skills\octo-browser")
from octo_browser import load_api_token, load_cloud_url, load_local_url, list_profiles
```

## Requisito crítico — app desktop

La **Local Client API** (`localhost:58888`) **NO funciona** si:

- Octo Browser desktop no está instalado
- La aplicación no está **abierta**
- No hay **sesión iniciada** (usar `POST /api/auth/login` en v1.8+ si hace falta)

La Cloud API funciona independientemente de la app, pero **start/stop siempre pasan por local**.

## CLI — octo_browser.py

```bash
# Test conectividad cloud + local
py -3.12 "C:\Users\dh01_\.cursor\skills\octo-browser\octo_browser.py" --mode test --save

# Listar perfiles (cloud)
py -3.12 "C:\Users\dh01_\.cursor\skills\octo-browser\octo_browser.py" --mode list --save --table

# Detalle de un perfil
py -3.12 "C:\Users\dh01_\.cursor\skills\octo-browser\octo_browser.py" <UUID> --mode get --save

# Crear perfil mínimo
py -3.12 "C:\Users\dh01_\.cursor\skills\octo-browser\octo_browser.py" --mode create --title "pentest-mx" --save

# Perfiles activos en local
py -3.12 "C:\Users\dh01_\.cursor\skills\octo-browser\octo_browser.py" --mode active --save

# Arrancar perfil (local — requiere app)
py -3.12 "C:\Users\dh01_\.cursor\skills\octo-browser\octo_browser.py" <UUID> --mode start --save

# Arrancar headless con debug port (automation)
py -3.12 "C:\Users\dh01_\.cursor\skills\octo-browser\octo_browser.py" <UUID> --mode start --headless --save

# Detener perfil
py -3.12 "C:\Users\dh01_\.cursor\skills\octo-browser\octo_browser.py" <UUID> --mode stop --save

# Estado combinado cloud + local
py -3.12 "C:\Users\dh01_\.cursor\skills\octo-browser\octo_browser.py" <UUID> --mode status --save
```

## Endpoints principales

### Cloud (`X-Octo-Api-Token`)

| Método | Path | Uso |
|--------|------|-----|
| GET | `/profiles` | Listar perfiles (paginado, `fields`, `search`) |
| GET | `/profiles/{uuid}` | Detalle + fingerprint + `status` |
| POST | `/profiles` | Crear perfil |
| PATCH | `/profiles/{uuid}` | Actualizar |
| POST | `/profiles/{uuid}/force_stop` | Forzar stop remoto |

Respuesta envelope: `{ "success", "msg", "data", "total_count", "page" }`

### Local (sin token)

| Método | Path | Uso |
|--------|------|-----|
| GET | `/api/profiles/active` | Perfiles corriendo + `ws_endpoint` |
| POST | `/api/profiles/start` | Lanzar perfil (`debug_port`, `headless`) |
| POST | `/api/profiles/stop` | Detener |
| POST | `/api/profiles/force_stop` | Forzar detener |
| GET | `/api/username` | Usuario logueado (health check) |
| POST | `/api/auth/login` | Login desde script (v1.8+) |

Respuesta: JSON plano (sin envelope).

## Automation (Playwright ejemplo)

```python
import requests
from playwright.sync_api import sync_playwright

LOCAL = "http://localhost:58888"
UUID = "xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"

start = requests.post(f"{LOCAL}/api/profiles/start", json={
    "uuid": UUID,
    "headless": True,
    "debug_port": True,
}).json()

with sync_playwright() as p:
    browser = p.chromium.connect_over_cdp(start["ws_endpoint"])
    page = browser.contexts[0].pages[0]
    page.goto("https://example.com")
    # ... pentest ...

requests.post(f"{LOCAL}/api/profiles/stop", json={"uuid": UUID})
```

## Presentación de resultados en chat

Cuando el usuario pida resultados o tras operaciones con perfiles:

1. **Tabla markdown** — columnas: `UUID` | `Título` | `Status` | `Local activo`
2. Top **20–50 filas** + `*N más en <ruta JSON>*`
3. Reportar estado cloud/local: `[Octo] cloud OK | local FAIL: app no corriendo`

## Guardar resultados

Siempre persistir en `pentagi2/octo_results/` con timestamp:

- `{prefix}_{YYYYMMDD_HHMMSS}.json`
- Usar `--save` en CLI o `save_results()` en Python

## Errores comunes

| Síntoma | Causa |
|---------|-------|
| Connection refused localhost:58888 | App Octo no abierta |
| Cloud 401/403 | API token inválido o revocado |
| Profile already running | Llamar `stop` o `force_stop` antes de `start` |
| Profile not found | UUID incorrecto o perfil borrado |
| Sin `ws_endpoint` | Start sin `debug_port: true` o perfil no headless |

## Docs oficiales

- GitHub: https://github.com/octobrowser/documentation
- Cloud profiles: `api/profiles.md`
- Local client: `api/local-client.md`
- Automation: `api/automation.md`
