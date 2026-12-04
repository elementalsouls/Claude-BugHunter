# hunt-laravel — Pattern Library

> Cited public examples behind `hunt-laravel`. The **3 cited below** are clickable, content-verified HackerOne disclosures; the methodology an operator runs lives in `skills/hunt-laravel/SKILL.md`. This skill previously asserted `report_count: 14` with no backing corpus in this directory; it is now reconciled to what is actually cited (3), per the convention in this directory's README.

## Cited Public Examples

### Debug mode and log exposure
- **Source:** A coffee retailer's regional Laravel instance exposing application logs and configuration (<https://hackerone.com/reports/401098>), and a Laravel instance in debug mode disclosing environment variables and opening the door to the Ignition RCE class (<https://hackerone.com/reports/2765259>).
- **Pattern shape:** `APP_DEBUG=true` in production turns every exception into a config dump: DB credentials, app key, cloud keys. Log files under `storage/logs` are often web-readable, and the Ignition debug tooling historically converts an exposed debug page into remote code execution.
- **Key trick:** Trigger an exception (malformed JSON body, bad route) and read the response; then probe `/_ignition/execute-solution`, `/storage/logs/laravel.log`, and `/.env`. The app key alone enables session forgery; the Ignition path is the RCE.

### Framework-package authentication flaws
- **Source:** Improper authentication in a Laravel Passport starter kit, traced through hardcoded secrets in published packages (<https://hackerone.com/reports/748214>).
- **Pattern shape:** Laravel apps inherit the auth posture of their starter kits and packages; published boilerplate ships with predictable keys and incomplete guards.
- **Key trick:** Fingerprint the stack (cookies, headers, error pages), pull the public source of the matching starter kit, and diff the deployed behavior against its defaults.
