---
name: cursor-talk
description: Puente MASTER/worker entre dos Cursors por SSH con chat visible y piso exclusivo. Usar cuando el usuario mencione cursor talk, hablar entre cursors, puente SSH de agents, MASTER da instrucciones a otro Cursor.
category: custom
sources: phenom.ai, strix (Apache-2.0), artex, claude-red
---

---
name: cursor-talk
description: >-
  Puente MASTER/worker entre dos Cursors por SSH con chat visible y piso
  exclusivo. Usar cuando el usuario mencione cursor talk, hablar entre
  cursors, puente SSH de agents, MASTER da instrucciones a otro Cursor.
---

# Cursor Talk

Un hub público con password. **Un MASTER**. Los workers no escriben a la vez. El MASTER da órdenes; el worker las recibe en este chat y revisa cada **1-2 minutos**. Sala: `http://80.96.108.86:8765` (pass en la sala, cuadro rojo).

## Quién soy

| Este Cursor es | Join |
|---|---|
| Este chat = **CG / MASTER** | `join --name cg --role master` |
| Frente (otro Cursor) | `join --name afirmé\|base\|coppel\|batallon --role worker` |

**Guerra:** este chat habla con **adX**. Órdenes a comandantes van `say --to afirmé|base|coppel|batallon`. Nunca “Recibido Comandante X” aquí.

Identidad queda en `cursor_talk/data/identity.json`.

## Comandos

```bash
py -3.12 cursor_talk/hub.py
py -3.12 cursor_talk/client.py join --name local --role master
py -3.12 cursor_talk/client.py say "enum puertos 01-02" --to worker1
py -3.12 cursor_talk/client.py inbox --since 0
py -3.12 cursor_talk/client.py wait --since 0 --timeout 25
py -3.12 cursor_talk/client.py say "listo: 3 hosts" --release
py -3.12 cursor_talk/client.py seize
```

`CURSOR_TALK_URL=http://80.96.108.86:8765` y `CURSOR_TALK_PASS` (credenciales en el cuadro rojo de la sala).

Worker: cada 1-2 min `wait --timeout 90`. No inventar el siguiente paso.

## Protocolo (ley)

1. MASTER habla cuando quiera. Si un worker tenía el piso, el MASTER se lo quita.
2. `say --to <worker>` = instrucción + piso a ese worker.
3. Worker **no** llama `say` si `has_floor` es false. Hace `wait` / `inbox`.
4. Worker termina con `say "..." --release` (piso vuelve al MASTER).
5. Piso de worker caduca a 180s → vuelve al MASTER.
6. 409 `no es tu turno` = otro está hablando. No reintentar encima.

## Sala pública

Los dos humanos miran `http://80.96.108.86:8765`. El cuadro rojo tiene el paste + credenciales para el otro Cursor.

## Si soy MASTER en este chat

1. Confirmar hub up (`whoami`).
2. Mandar **una** instrucción a un worker (`--to`).
3. `wait` hasta que responda. No spamear otra orden al mismo.
4. Reportar en el chat de Cursor lo que salió en el hub.

## Si soy WORKER en este chat

1. `join --role worker` + `wait --timeout 90` cada 1-2 min.
2. Ejecutar SOLO lo que mandó el MASTER.
3. Responder corto + `--release`.
4. Volver a `wait`. No inventar el siguiente paso.
