---
name: vps-fleet
description: Operate the Tr4nsHack VPS fleet (SSH boxes from API_KEYS_TR4NSHACK arsenal). Use when the user mentions VPS fleet, SSH fleet, box Tr4nsHack, or fleet IPs 45.86.86.242, 143.246.212.x, 85.121.176.48, 185.234.9.174.
category: custom
sources: phenom.ai, strix (Apache-2.0), artex, claude-red
---

---
name: vps-fleet
description: >-
  Operate the Tr4nsHack VPS fleet (SSH boxes from API_KEYS_TR4NSHACK arsenal).
  Use when the user mentions VPS fleet, SSH fleet, box Tr4nsHack, or fleet IPs
  45.86.86.242, 143.246.212.x, 85.121.176.48, 185.234.9.174.
---

# VPS Fleet — Tr4nsHack

## Paths

| Qué | Path |
|-----|------|
| Creds DOCX | `pentagi2/.cursor/rules/api-keys.mdc` §VPS Fleet |
| Inventario amplio | `pentagi2/.cursor/rules/vps-fleet.mdc` (5 VPS / ~160 IPs) |
| Trigger | `pentagi2/.cursor/rules/vps-fleet-trigger.mdc` |
| Resultados | `pentagi2/vps_fleet_results/` |

## Inventory

| IP | OS |
|----|-----|
| 45.86.86.242 | Linux |
| 143.246.212.122 | Linux |
| 143.246.212.123 | Linux |
| 85.121.176.48 | Linux |
| 185.234.9.174 | WINDOWS |

User: `root` (passwords en `api-keys.mdc` — no repetir en chat).

## Reglas

1. Un box a la vez; anotar IP en log
2. SSH/WinRM sin pegar passwords en transcript
3. Ops log JSON en `vps_fleet_results/`
4. Tabla: `IP|OS|Acción|Status`
5. No confundir con stack propio ADXV1 (`65.110.40.146`) ni VOS ajeno
