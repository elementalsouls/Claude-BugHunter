---
name: twocaptcha-solve
description: Solve reCAPTCHA, hCaptcha, Turnstile and image captchas via 2Captcha. Use when the user mentions 2Captcha, twocaptcha, solve captcha, reCAPTCHA, hCaptcha, or Turnstile in a solve context.
category: custom
sources: phenom.ai, strix (Apache-2.0), artex, claude-red
---

---
name: twocaptcha-solve
description: >-
  Solve reCAPTCHA, hCaptcha, Turnstile and image captchas via 2Captcha.
  Use when the user mentions 2Captcha, twocaptcha, solve captcha, reCAPTCHA,
  hCaptcha, or Turnstile in a solve context.
---

# 2Captcha Solve — Tr4nsHack

## Paths

| Qué | Path |
|-----|------|
| Keys | `pentagi2/.cursor/rules/api-keys.mdc` §2Captcha |
| Trigger | `pentagi2/.cursor/rules/twocaptcha-trigger.mdc` |
| Helper Sofmex | `pentagi2/sofmex_recon/_login_2captcha.py` |
| Resultados | `pentagi2/twocaptcha_results/` |
| API | `https://2captcha.com` |

## Uso

1. Crear task (`in.php`) con key + tipo + sitekey/pageurl
2. Poll `res.php` hasta token
3. Inyectar token en flujo login/form

Solo cuando captcha bloquea el flujo (no spam).

## Reglas

1. Key desde `api-keys.mdc`
2. Tickets JSON en `twocaptcha_results/`
3. Reportar tipo, status, balance si se consulta
4. Tabla: `Tipo|Sitekey/Target|Status|Fuente`

## API key (ARTEX)
CREA `key.txt` aquí con TU key. Balance: `curl -s "https://2captcha.com/res.php?key=$(cat key.txt)&action=getbalance&json=1"`. Resolver captcha: POST `https://2captcha.com/in.php` con key + method (userrecaptcha|hcaptcha|turnstile) + sitekey + pageurl; polling `https://2captcha.com/res.php?key=KEY&action=get&id=ID`.
