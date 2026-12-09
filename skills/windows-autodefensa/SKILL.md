---
name: windows-autodefensa
description: "Autodefensa activa en Windows: detecta escaneo de puertos, conexiones hostiles e intrusiones y RESPONDE sin esperar — bloquea IPs, endurece firewall, cierra superficie expuesta y monitorea. Incluye anticorrupcion de sistema con DISM y SFC pidiendo privilegios UAC al usuario. Usar cuando el usuario diga autodefensa, me estan escaneando/atacando, defiende mi PC, anticorrupcion, reparar Windows, DISM, SFC, CVE, blindaje"
category: custom
sources: phenom.ai, strix (Apache-2.0), artex, claude-red
---

---
name: windows-autodefensa
description: >-
  Autodefensa activa en Windows: detecta escaneo de puertos, conexiones hostiles
  e intrusiones y RESPONDE sin esperar — bloquea IPs, endurece firewall, cierra
  superficie expuesta y monitorea. Incluye anticorrupcion de sistema con DISM y
  SFC pidiendo privilegios UAC al usuario. Usar cuando el usuario diga autodefensa,
  me estan escaneando/atacando, defiende mi PC, anticorrupcion, reparar Windows,
  DISM, SFC, CVE, blindaje de red, DNS seguro, 1.1.1.1, Quad9, DoH, parches Windows,
  o integridad del sistema.
---

# Windows Autodefensa

## Anti-atasco (CRITICO)

**Nunca escanear el workspace del usuario.** Prohibido: Glob, Grep, SemanticSearch, Task explore, leer archivos del proyecto.

Solo ejecutar scripts de esta ruta fija:

```
$skill = "$env:USERPROFILE\.cursor\skills\windows-autodefensa\scripts"
```

Maximo **3 comandos shell** por respuesta salvo que el usuario pida mas. Si un comando tarda, usar `block_until_ms` adecuado; no lanzar sub-agentes para explorar carpetas.

## Doctrina

1. **Actuar primero, reportar después** — no quedarse en diagnóstico pasivo.
2. **No expliques sin ejecutar** — cada respuesta incluye comandos corridos y su output.
3. **Autodefensa ≠ pedir permiso** — bloquear escaneadores y endurecer firewall se hace de inmediato.
4. **Confirmar solo acciones destructivas** — matar AnyDesk/RDP activo del usuario, editar XAMPP, reiniciar servicios.
5. **DISM/SFC siempre con UAC** — el agente lanza el script; el usuario confirma elevacion en el dialogo de Windows.

## Flujo autodefensa red (obligatorio)

```
Progreso:
- [ ] 1. Ejecutar auto-defend.ps1 (detecta + bloquea + endurece)
- [ ] 2. Si sigue el ataque → watch.ps1 en background o re-ejecutar auto-defend
- [ ] 3. Cerrar puertos críticos expuestos (3306, dev servers en 0.0.0.0)
- [ ] 4. Reporte de lo hecho + IPs bloqueadas + qué falta confirmar
```

---

## Paso 1: Respuesta automática

**Siempre** ejecutar primero (ruta absoluta del skill):

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File "$env:USERPROFILE\.cursor\skills\windows-autodefensa\scripts\auto-defend.ps1"
```

Modo solo diagnóstico (sin bloquear):

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File "$env:USERPROFILE\.cursor\skills\windows-autodefensa\scripts\auto-defend.ps1" -DryRun
```

El script automáticamente:
- Audita puertos en `0.0.0.0` y conexiones por IP
- Clasifica IPs sospechosas (SYN_SENT, multi-puerto, volumen anómalo)
- **Bloquea inbound** IPs confirmadas vía firewall
- Endurece perfil **Public** si está en `NotConfigured`/`Allow`
- Guarda log en `logs/auto-defend-*.log`

---

## Paso 2: Criterios de bloqueo automático

| Señal | Umbral | Acción |
|-------|--------|--------|
| `SYN_SENT` desde IP externa | ≥ 3 en snapshot | Bloquear inbound |
| Puertos locales distintos tocados | ≥ 5 desde misma IP | Bloquear inbound |
| Eventos firewall 5157 (bloqueados) | ≥ 10 misma IP / 2h | Bloquear inbound |
| IP ya en regla `AutoDefensa-Block-*` | — | Skip |

**No bloquear automáticamente:**
- `127.0.0.1`, `::1`, rangos privados `10/8`, `172.16/12`, `192.168/16`
- IPs en [whitelist.txt](data/whitelist.txt)
- Una sola conexión `ESTABLISHED` (puede ser CDN/servicio legítimo)

Si hay duda → `-DryRun` primero, luego bloquear tras confirmar patrón.

---

## Paso 3: Endurecimiento automático (sin preguntar)

Ejecutar si el audit lo detecta:

```powershell
# Perfil público: bloquear inbound por defecto
Set-NetFirewallProfile -Profile Public -DefaultInboundAction Block -Enabled True

# Habilitar auditoría de conexiones (para detectar futuros escaneos)
auditpol /set /subcategory:"Filtering Platform Connection" /success:enable /failure:enable
```

---

## Paso 4: Endurecimiento con confirmación

Solo preguntar al usuario antes de:

| Acción | Motivo |
|--------|--------|
| Bind MySQL/Apache a localhost | Puede romper acceso LAN |
| Detener AnyDesk / rutserv / RDP | El usuario puede estar usándolos |
| Matar proceso en puerto dev | Interrumpe `npm run dev` |

Referencia XAMPP: [reference.md](reference.md)

---

## Paso 5: Monitoreo continuo

Si el ataque persiste o el usuario pide vigilancia:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File "$env:USERPROFILE\.cursor\skills\windows-autodefensa\scripts\watch.ps1" -IntervalSec 15
```

Correr en **background** (`block_until_ms: 0`). Re-ejecutar `auto-defend.ps1` cada ciclo de watch o cuando el usuario reporte nueva actividad.

---

## Anticorrupcion de sistema (DISM + SFC)

Repara integridad de Windows cuando hay corrupcion, BSOD, updates rotos, o tras un ataque.

### Regla UAC

**El agente no puede elevarse solo.** `system-repair.ps1` abre el dialogo UAC; el usuario debe pulsar **Si**. Si rechaza UAC, reportar y no reintentar en bucle.

### Ejecutar (elige modo)

```powershell
$skill = "$env:USERPROFILE\.cursor\skills\windows-autodefensa\scripts"

# Rapido (~30s): solo diagnostico
powershell -NoProfile -ExecutionPolicy Bypass -File "$skill\system-repair.ps1" -Quick

# Medio (~5-15 min): CheckHealth + ScanHealth + sfc /verifyonly [DEFAULT]
powershell -NoProfile -ExecutionPolicy Bypass -File "$skill\system-repair.ps1" -Scan

# Completo (~30-60 min): RestoreHealth + sfc /scannow
powershell -NoProfile -ExecutionPolicy Bypass -File "$skill\system-repair.ps1" -Repair
```

### Cuando usar cada modo

| Modo | Cuando |
|------|--------|
| `-Quick` | Chequeo rapido, sospecha leve |
| `-Scan` | Errores intermitentes, post-ataque, rutina |
| `-Repair` | DISM/SFC reportan corrupcion, sistema inestable |

### Flujo anticorrupcion

```
Progreso:
- [ ] 1. Avisar al usuario que aparecera UAC
- [ ] 2. Ejecutar system-repair.ps1 (-Scan o -Repair segun gravedad)
- [ ] 3. Esperar ventana elevada (no usar block_until_ms corto en -Repair)
- [ ] 4. Leer log en logs/system-repair-*.log
- [ ] 5. Reportar exit codes y si hace falta reinicio
```

### Interpretacion rapida

| Salida DISM/SFC | Significado |
|-----------------|-------------|
| Exit 0 + "No component store corruption" | OK |
| ScanHealth detecta corrupcion | Correr `-Repair` |
| RestoreHealth exit 0 | Imagen reparada; correr SFC |
| SFC "found corrupt files and repaired" | Reinicio recomendado |
| SFC "could not repair" | Ver CBS.log; puede necesitar ISO fuente |

Detalle: [reference.md](reference.md#anticorrupcion)

---

## CVE y blindaje de red

Auditoria **local y rapida** (<15s). Compara build/KB instalados vs [network-cves.json](data/network-cves.json).

```powershell
$skill = "$env:USERPROFILE\.cursor\skills\windows-autodefensa\scripts"

# Rapido: CVEs locales + hardening (DEFAULT)
powershell -NoProfile -ExecutionPolicy Bypass -File "$skill\cve-audit.ps1"

# + buscar updates pendientes (timeout 60s, no se atasca)
powershell -NoProfile -ExecutionPolicy Bypass -File "$skill\cve-audit.ps1" -CheckUpdates
```

**NO usar fetch MSRC/CVRF** — parsea 80+ vulnerabilidades por mes y congela el agente. Para CVEs nuevos: Windows Update + ampliar `network-cves.json` manualmente.

Flujo blindaje completo (3 scripts, sin explorar repo):

```
1. auto-defend.ps1     -> red activa
2. cve-audit.ps1       -> parches CVE red
3. system-repair.ps1 -Quick  -> integridad (UAC)
4. secure-dns.ps1 -Apply     -> DNS cifrado (UAC)
```

---

## DNS seguro (Cloudflare + Quad9 + IPv6 DoH)

Capas:
- **IPv4:** `1.1.1.1` / `9.9.9.9` (Cloudflare + Quad9 anti-malware)
- **IPv6:** `2606:4700:4700::1111` / `2620:fe::fe` (misma capa en v6)
- **Tunel DoH:** consultas DNS cifradas HTTPS (sin fallback UDP)

```powershell
$skill = "$env:USERPROFILE\.cursor\skills\windows-autodefensa\scripts"

# Ver estado actual (sin admin)
powershell -NoProfile -ExecutionPolicy Bypass -File "$skill\secure-dns.ps1" -Status

# Aplicar (UAC)
powershell -NoProfile -ExecutionPolicy Bypass -File "$skill\secure-dns.ps1" -Apply

# Revertir a DHCP del router
powershell -NoProfile -ExecutionPolicy Bypass -File "$skill\secure-dns.ps1" -Revert
```

Requiere UAC. Tras aplicar, verificar que IPv4 muestre `1.1.1.1` y IPv6 los resolvers Cloudflare/Quad9.

---

## Paso 6: Reporte

```markdown
# Autodefensa Report — [fecha/hora]

## Amenaza detectada
[Qué patrón: escaneo SYN, multi-puerto, etc.]

## Acciones automáticas ejecutadas
- [ ] IPs bloqueadas: ...
- [ ] Firewall Public → Block
- [ ] Auditpol habilitado
- [ ] Log: logs/auto-defend-....log

## Superficie expuesta restante
| Puerto | Proceso | Acción recomendada |

## Requiere tu OK
- [solo acciones que no se auto-ejecutaron]
```

---

## Delegación

Sub-agente `shell` para vigilancia prolongada:

```
Autodefensa Windows: SOLO ejecutar scripts en ~/.cursor/skills/windows-autodefensa/scripts/.
NO escanear workspace. Correr auto-defend.ps1, cve-audit.ps1, reportar.
```

---

## Recursos

| Archivo | Uso |
|---------|-----|
| [scripts/auto-defend.ps1](scripts/auto-defend.ps1) | Detectar + bloquear + endurecer |
| [scripts/host-audit.ps1](scripts/host-audit.ps1) | Auditoría sin acción |
| [scripts/watch.ps1](scripts/watch.ps1) | Monitoreo continuo |
| [scripts/system-repair.ps1](scripts/system-repair.ps1) | DISM + SFC con UAC |
| [scripts/Invoke-Elevated.ps1](scripts/Invoke-Elevated.ps1) | Helper elevacion RunAs |
| [scripts/secure-dns.ps1](scripts/secure-dns.ps1) | DNS 1.1.1.1 + Quad9 + DoH IPv6 |
| [scripts/cve-audit.ps1](scripts/cve-audit.ps1) | CVE red local + hardening |
| [data/network-cves.json](data/network-cves.json) | Base CVEs de red (10 entradas) |
| [data/whitelist.txt](data/whitelist.txt) | IPs que nunca se bloquean |
| [reference.md](reference.md) | Hardening XAMPP, event IDs |

---

## Reference: `reference.md`

# Windows Autodefensa — Reference

## Scripts

| Script | Acción |
|--------|--------|
| `auto-defend.ps1` | Detecta amenazas → bloquea IPs → endurece firewall |
| `auto-defend.ps1 -DryRun` | Solo reporta, no modifica nada |
| `host-audit.ps1` | Auditoría pasiva sin bloqueo |
| `watch.ps1 -IntervalSec 15` | Loop de auto-defend |
| `system-repair.ps1 -Quick` | DISM CheckHealth (UAC) |
| `system-repair.ps1 -Scan` | DISM scan + SFC verifyonly (UAC) |
| `system-repair.ps1 -Repair` | DISM RestoreHealth + SFC scannow (UAC) |
| `cve-audit.ps1` | CVE red local (<15s) |
| `cve-audit.ps1 -CheckUpdates` | + updates pendientes (timeout 60s) |
| `secure-dns.ps1 -Status` | Ver DNS/DoH actual |
| `secure-dns.ps1 -Apply` | Cloudflare+Quad9 IPv4/v6 + DoH (UAC) |

## DNS seguro

| Capa | Valor |
|------|-------|
| IPv4 primario | 1.1.1.1 (Cloudflare) |
| IPv4 anti-malware | 9.9.9.9 (Quad9) |
| IPv6 primario | 2606:4700:4700::1111 |
| IPv6 anti-malware | 2620:fe::fe (Quad9) |
| Tunel | DoH HTTPS, sin fallback UDP |

Quad9 bloquea dominios malware/phishing en la capa DNS. DoH cifra las consultas.

Revertir: `secure-dns.ps1 -Revert`

## CVE blindaje red

Solo script local. **No** parsear MSRC API (80+ CVEs/mes = atasco).

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File "$env:USERPROFILE\.cursor\skills\windows-autodefensa\scripts\cve-audit.ps1"
```

Ampliar parches: editar `data/network-cves.json` (10 entradas curadas, no fetch masivo).

## Anticorrupcion

DISM y SFC **requieren admin**. El script pide UAC automaticamente:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File "$env:USERPROFILE\.cursor\skills\windows-autodefensa\scripts\system-repair.ps1" -Scan
```

Cadena completa manual (solo si el script falla):

```powershell
DISM /Online /Cleanup-Image /CheckHealth
DISM /Online /Cleanup-Image /ScanHealth
DISM /Online /Cleanup-Image /RestoreHealth
sfc /scannow
```

Logs del script: `logs/system-repair-*.log`

Log nativo SFC/CBS: `C:\Windows\Logs\CBS\CBS.log`

Buscar en CBS.log:

```powershell
Select-String -Path "$env:SystemRoot\Logs\CBS\CBS.log" -Pattern "Cannot repair|corrupt" | Select-Object -Last 20
```

Si RestoreHealth falla por fuente:

```powershell
DISM /Online /Cleanup-Image /RestoreHealth /Source:wim:C:\RepairSource\install.wim:1 /LimitAccess
```

(Reemplazar ruta con ISO/mount de la misma build de Windows.)

Tras `-Repair` con archivos reparados: **reiniciar** el equipo.

## Bloqueo manual de IP

```powershell
New-NetFirewallRule -DisplayName "AutoDefensa-Block-IP" -Direction Inbound `
  -RemoteAddress ATTACKER_IP -Action Block -Enabled True
```

## Desbloquear IP

```powershell
Remove-NetFirewallRule -DisplayName "AutoDefensa-Block-ATTACKER_IP"
```

## XAMPP hardening (C:\xampp)

### MySQL — solo localhost

`C:\xampp\mysql\bin\my.ini`:

```ini
[mysqld]
bind-address = 127.0.0.1
```

### Apache — solo localhost (si no necesitas LAN)

`C:\xampp\apache\conf\httpd.conf`:

```apache
Listen 127.0.0.1:80
Listen 127.0.0.1:443
```

## Servicios remotos comunes en este entorno

| Proceso | Puerto | Nota |
|---------|--------|------|
| AnyDesk | 7070, 37508 | Acceso remoto — alto riesgo en 0.0.0.0 |
| rutserv | 5650 | Remote Utilities — idem |
| mstsc/RDP | 3389 | Bloquear en router si no se usa |

Autodefensa **no detiene** estos procesos sin confirmación del usuario.

## Event IDs

| ID | Significado |
|----|-------------|
| 5157 | Conexión bloqueada por firewall |
| 5156 | Conexión permitida |
| 4625 | Fallo de logon |

## Geolocalización rápida

```powershell
curl.exe -s "https://ipinfo.io/ATTACKER_IP/json"
```
