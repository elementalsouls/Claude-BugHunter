---
name: tr4nskeys
description: Dump and display all Tr4nsHack arsenal API keys and panel logins from api-keys.mdc. Use when the user says tr4nskeys, /skill tr4nskeys, muestra keys, muestra apis, arsenal keys, bloque de keys, or asks to list/show every API key.
category: custom
sources: phenom.ai, strix (Apache-2.0), artex, claude-red
---

---
name: tr4nskeys
description: >-
  Dump and display all Tr4nsHack arsenal API keys and panel logins from
  api-keys.mdc. Use when the user says tr4nskeys, /skill tr4nskeys, muestra
  keys, muestra apis, arsenal keys, bloque de keys, or asks to list/show
  every API key.
---

# tr4nskeys — arsenal on demand

## Fuente única

Leer siempre `c:\xampp\htdocs\pentagi\.cursor\rules\api-keys.mdc`.
Si piden proxies MX: cruzar `.cursor/rules/ipburger-bypass.mdc`.

## Qué hacer

1. Leer el `api-keys.mdc` completo.
2. Mostrar **en el chat** una tabla con valores reales (este skill SÍ pega keys).
3. Columnas: `Producto` | `URL / panel` | `Key o login` | `Uso`
4. Una fila por producto. Si hay varias keys (CF global + R2), dos filas.
5. Cerrar con conteo: `N productos en el bloque`.

## Triggers

`tr4nskeys` · `/skill tr4nskeys` · `muestra keys` · `muestra apis` · `arsenal` (keys) · `el bloque`

## No hacer

- No pedir keys que ya están en el bloque.
- No recortar/ocultar valores (el usuario pidió verlos).
- No inventar keys que no estén en `api-keys.mdc`.
