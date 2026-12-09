---
name: elevenlabs-tts
description: Generate TTS and manage ElevenLabs voices with crew Creator plan keys. Use when the user mentions ElevenLabs, TTS, voice clone, text-to-speech, or Eleven Labs credits/audio.
category: custom
sources: phenom.ai, strix (Apache-2.0), artex, claude-red
---

---
name: elevenlabs-tts
description: >-
  Generate TTS and manage ElevenLabs voices with crew Creator plan keys.
  Use when the user mentions ElevenLabs, TTS, voice clone, text-to-speech,
  or Eleven Labs credits/audio.
---

# ElevenLabs TTS — Tr4nsHack

## Paths

| Qué | Path |
|-----|------|
| Keys | `pentagi2/.cursor/rules/api-keys.mdc` §ElevenLabs |
| Trigger | `pentagi2/.cursor/rules/elevenlabs-trigger.mdc` |
| Resultados | `pentagi2/elevenlabs_results/` |
| API | `https://api.elevenlabs.io` |

## Auth

Header `xi-api-key: <ELEVENLABS_KEY>`. Si falla, probar `ELEVENLABS_KEY_ALT`.

```bash
curl -s https://api.elevenlabs.io/v1/user \
  -H "xi-api-key: $ELEVENLABS_KEY"
```

## Reglas

1. Keys desde `api-keys.mdc`
2. Audio + meta JSON en `elevenlabs_results/`
3. Reportar voice_id, chars, path
4. Tabla: `Voice/Job|Chars|Path|Fuente`
