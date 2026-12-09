---
name: model-cycle-orchestrate
description: Orchestrate hard pentagi objectives locally by cycling Sonnet 4.6 and Kimi K3 via Task (no cloud agents). Use when the user says orquesta, cicla modelos, sonnet+kimi, best of, objetivo difícil, stuck, or when a pivot/exploit chain stalls. Never use /orchestrate plugin or cloud environment.
category: custom
sources: phenom.ai, strix (Apache-2.0), artex, claude-red
---

---
name: model-cycle-orchestrate
description: Orchestrate hard pentagi objectives locally by cycling Sonnet 4.6 and Kimi K3 via Task (no cloud agents). Use when the user says orquesta, cicla modelos, sonnet+kimi, best of, objetivo difícil, stuck, or when a pivot/exploit chain stalls. Never use /orchestrate plugin or cloud environment.
---

# Model Cycle Orchestrate — LOCAL ONLY

Padre = aliensito (orquestador). Workers = Task **local** con `model` del roster.

**Forbidden:** cloud agents, `environment: "cloud"`, plugin `/orchestrate`, Cursor SDK kickoff.

## Roster

| Round parity | Model slug |
|--------------|------------|
| odd (1,3,…) | `claude-4.6-sonnet-medium-thinking` |
| even (2,4,…) | `kimi-k3-max` |
| escalate | `claude-4.6-opus-high-thinking` (solo si 2 ciclos sin avance) |

## Preflight

1. Objetivo medible + criterio DONE.
2. Si trivial → no ciclar; resolver en padre.
3. Si ops caliente y usuario pide foco único → no parallelizar.
4. Leer master context / playbook del target si existe.

## Loop

```
for round in 1..4:
  pick model by parity (or both in parallel if user wants speed)
  Task(prompt=brief, model=slug, subagent_type=generalPurpose|explore)
  merge results → update blockers
  if DONE: break
  if no new signal 2 rounds: escalate Opus once, then stop and report
```

`explore` para recon/enum; `generalPurpose` para exploit/script/chain.

## Brief template (pegar en Task prompt)

```
OBJETIVO: …
DONE cuando: …
CONTEXTO: paths evidencia (sin secrets)
NO REPETIR: …
ENTREGA: tabla hallazgo | evidencia | next | blockers
ROUND: N / modelo: …
```

## Merge (padre)

- Tabla markdown top hallazgos
- Una decisión P1
- Qué modelo aportó qué (1 línea)
- Si diferir CL: respetar `continual-learning-timing`

## Parallel mode

Usuario: "en paralelo" → lanzar Sonnet + Kimi en el mismo mensaje Task (2 calls), briefs con ángulos distintos (ej. Sonnet=auth chain, Kimi=surface/IDOR).

## Refs

- Rule: `.cursor/rules/model-cycle-orchestrate.mdc`
- Agent: `.cursor/agents/model-cycle-orchestrator.md`
