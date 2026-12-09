---
name: continual-learning
description: Orchestrate continual learning for pentagi/Tr4nsHack by delegating transcript mining and AGENTS.md updates to agents-memory-updater. Use when the stop hook follow-up fires, or when the user asks to mine chats, update memory, aprende de la sesión, guarda aprendizaje, or run the continual-learning loop.
category: custom
sources: phenom.ai, strix (Apache-2.0), artex, claude-red
---

---
name: continual-learning
description: Orchestrate continual learning for pentagi/Tr4nsHack by delegating transcript mining and AGENTS.md updates to agents-memory-updater. Use when the stop hook follow-up fires, or when the user asks to mine chats, update memory, aprende de la sesión, guarda aprendizaje, or run the continual-learning loop.
disable-model-invocation: true
---

# Continual Learning — pentagi

Keep `AGENTS.md` current. Parent agent is **orchestration only**.

## Trigger

- Hook `stop` follow-up (`continual-learning-stop.mjs`)
- User: "aprende de la sesión", "actualiza memoria", "guarda aprendizaje", "mine transcripts"
- End of dense pentest milestone (nuevo target, vuln confirmada, cambio de estado)

## Preflight (timing)

Before anything: check rule `continual-learning-timing`.

- Hot ops / urgent user demand / long jobs in flight → **stop**. Do not call the subagent. Defer.
- Idle, closed milestone, or explicit user ask → proceed.

## Workflow

1. Pass preflight.
2. Call subagent `agents-memory-updater` (Task `subagent_type="agents-memory-updater"` if available; else `.cursor/agents/agents-memory-updater.md`).
3. Pass: workspace root, `AGENTS.md`, index `.cursor/hooks/state/continual-learning-index.json`, rule `continual-learning-pentagi`.
4. Return the updater result verbatim (or `No high-signal memory updates.`).

## Guardrails

- Do **not** interrupt caliente work for memory updates.
- Do **not** mine transcripts in the parent.
- Do **not** edit `AGENTS.md` in the parent.
- Do **not** bypass the subagent.
- No secrets in chat output.

## Stack (project)

| Pieza | Path |
|-------|------|
| Hook | `.cursor/hooks.json` → `stop` → `.cursor/hooks/continual-learning-stop.mjs` |
| State | `.cursor/hooks/state/continual-learning.json` |
| Index | `.cursor/hooks/state/continual-learning-index.json` |
| Rule | `.cursor/rules/continual-learning-pentagi.mdc` |
| Skill | `.cursor/skills/continual-learning/SKILL.md` |
| Subagent | `.cursor/agents/agents-memory-updater.md` |
| Memory | `AGENTS.md` |

Plugin `continual-learning` stays enabled with `"hooks": false` — project hook owns cadence.

## Cadence (hook)

- Trial (default 24h): 3 turns / 15 min
- Prod: 10 turns / 120 min
- Env overrides: see [HOOK.md](HOOK.md)

---

## Reference: `HOOK.md`

# Continual Learning Hook — reference

## Config

`.cursor/hooks.json`:

```json
{
  "version": 1,
  "hooks": {
    "stop": [
      {
        "command": "node .cursor/hooks/continual-learning-stop.mjs",
        "loop_limit": 1
      }
    ]
  }
}
```

Requires Node on PATH. Fail-open (empty JSON on error).

## Follow-up payload

When cadence + transcript mtime advance, hook returns:

```json
{ "followup_message": "Run the continual-learning skill now. Delegate to agents-memory-updater. ..." }
```

## Env overrides

| Variable | Default |
|----------|---------|
| `CONTINUAL_LEARNING_MIN_TURNS` | 10 |
| `CONTINUAL_LEARNING_MIN_MINUTES` | 120 |
| `CONTINUAL_LEARNING_TRIAL_MODE` | true |
| `CONTINUAL_LEARNING_TRIAL_MIN_TURNS` | 3 |
| `CONTINUAL_LEARNING_TRIAL_MIN_MINUTES` | 15 |
| `CONTINUAL_LEARNING_TRIAL_DURATION_MINUTES` | 1440 |

Legacy aliases: `CONTINUOUS_LEARNING_*`.

## Settings

`.cursor/settings.json` — plugin on, plugin hooks off:

```json
{
  "plugins": {
    "continual-learning": {
      "enabled": true,
      "hooks": false
    }
  }
}
```

## Timing gate

Even when the hook fires, the agent must respect `continual-learning-timing.mdc`:
defer if hot ops / urgent demand. Cadence only schedules the *opportunity*; timing decides *execution*.

Trial window resets when `trialStartedAtMs` is null (next counted turn starts a fresh 24h trial: 3 turns / 15 min).

## Manual force

Ask the agent: "aprende de la sesión" / "run continual-learning" — bypasses cadence (still subject to timing if ops are calientes; explicit ask wins).
