# hunt-springboot — Pattern Library

> Cited public examples behind `hunt-springboot`. The **9 cited below** are clickable, content-verified HackerOne disclosures; the methodology an operator runs lives in `skills/hunt-springboot/SKILL.md`. This skill previously asserted `report_count: 16` with no backing corpus in this directory; it is now reconciled to what is actually cited (9), per the convention in this directory's README.

## Cited Public Examples

### Exposed Spring Boot Actuator endpoints
- **Source:** The two largest actuator payouts on the platform: `/heapdump` and friends publicly reachable with broken authentication, twice — memory dumps holding session secrets and credentials (<https://hackerone.com/reports/838635>, $12,500; <https://hackerone.com/reports/862589>, $5,000, escalated to account takeover). The same exposure class without bounty: critically sensitive actuator endpoints open (<https://hackerone.com/reports/1022048>), memory-dump and `/env` disclosure (<https://hackerone.com/reports/1019367>), and a bare `/actuator` root listing every endpoint (<https://hackerone.com/reports/1662474>).
- **Pattern shape:** Spring Boot's actuator ships endpoints (`/heapdump`, `/env`, `/beans`, `/mappings`, `/gateway/routes`) that assume an auth layer in front. Behind a proxy that only guards the app routes, they answer anonymously.
- **Key trick:** Fetch `/actuator` for the index, then `/actuator/heapdump` for the crown jewels: grep the dump for `Authorization:`, `password=`, and cloud keys. The ATO report shows the standard chain: heapdump, session cookie or reset token, login.

### Jolokia and Spring Boot Admin
- **Source:** Local file inclusion through an exposed Jolokia endpoint on an acceptance host (<https://hackerone.com/reports/1641661>) and reflected XSS on a Jolokia endpoint (<https://hackerone.com/reports/1714563>). Spring Boot Admin dashboards left on default credentials, twice (<https://hackerone.com/reports/1417635>, <https://hackerone.com/reports/954818>).
- **Pattern shape:** Jolokia exposes JMX over HTTP (read beans, invoke operations, sometimes deploy); Spring Boot Admin aggregates actuator data behind a login that ships with known defaults.
- **Key trick:** Probe `/jolokia` and `/jolokia/list` on every Java-flavored host, and try `admin:admin` against any Spring Boot Admin login before moving on; both are five-minute checks with critical outcomes.
