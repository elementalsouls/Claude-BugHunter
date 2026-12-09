---
name: sqli-basesdedatos
description: "Kit de explotacion SQLi completo contra basesdedatos.com.mx (WordPress wp2shell: CVE-2026-63030 + CVE-2026-60137). Incluye template nuclei, scripts sqlmap (bash/ps1), dumper Python con 3 vectores (wp2shell, blind time-based, SureForms) y payloads para Burp. Usar cuando el target sea basesdedatos.com.mx o se pida explotar la cadena wp2shell/WordPress REST batch route confusion."
category: custom
sources: phenom.ai, strix (Apache-2.0), artex, claude-red
---

---
name: sqli-basesdedatos
description: >-
  Kit de explotacion SQLi completo contra basesdedatos.com.mx (WordPress
  wp2shell: CVE-2026-63030 + CVE-2026-60137). Incluye template nuclei, scripts
  sqlmap (bash/ps1), dumper Python con 3 vectores (wp2shell, blind time-based,
  SureForms) y payloads para Burp. Usar cuando el target sea basesdedatos.com.mx
  o se pida explotar la cadena wp2shell/WordPress REST batch route confusion.
---

# SQLi basesdedatos.com.mx — Kit completo

Target: `https://basesdedatos.com.mx` (WordPress). Cadena: **wp2shell** (CVE-2026-63030 + CVE-2026-60137) — SQLi core via REST API batch route confusion, escalable a RCE/webshell.

## Archivos
- `templates/basesdedatos_nuclei.yaml` — template nuclei del PoC (raw POST `/wp-json/batch/v1`). Correr: `nuclei -t templates/basesdedatos_nuclei.yaml -u https://basesdedatos.com.mx`
- `scripts/basesdedatos_sqli_dump.py` — dumper Python con 3 modos:
  - `--mode wp2shell` — vector principal
  - `--mode blind` — time-based blind SQLi via REST API
  - `--mode dump-users` — extraccion de usuarios
- `scripts/basesdedatos_sqlmap.sh` — automatizacion sqlmap (threads 5, delay 1, output ./basesdedatos_dump)
- `scripts/basesdedatos_sqlmap.ps1` — equivalente PowerShell (Windows)
- `wordlists/basesdedatos_burp_payloads.txt` — payloads para Burp Intruder/Repeater

## Notas operativas
- Confirmar fingerprint de WordPress y version antes de lanzar (regla: vulns conocidas del software identificado).
- Respetar rate limits; el script sqlmap ya lleva delay=1.
- Si el batch route da 404, el target parchó el endpoint — pivotear al modo blind.
