# hunt-aspnet — Pattern Library

> Cited public examples behind `hunt-aspnet`. The **5 cited below** are clickable, content-verified HackerOne disclosures; the methodology an operator runs lives in `skills/hunt-aspnet/SKILL.md`. This skill previously asserted `report_count: 1` with no backing corpus in this directory; it is now reconciled to what is actually cited (5), per the convention in this directory's README.

## Cited Public Examples

### ASP.NET information disclosure (trace.axd and friends)
- **Source:** A live `trace.axd` leaking request details, session data, and application internals, with a public writeup (<https://hackerone.com/reports/519418>); the application trace feature enabled on a public URL (<https://hackerone.com/reports/2928785>).
- **Pattern shape:** ASP.NET's diagnostic trace records the last N requests in full — headers, cookies, form fields — and is routinely left enabled in production behind an obscure but unauthenticated path.
- **Key trick:** Request `/trace.axd` on every ASP.NET host (look for `X-AspNet-Version`, `.aspx`, `__VIEWSTATE`). Other people's session cookies sit in the trace log, so this is an ATO primitive, not just info-leak.

### ViewState and framework-level attacks
- **Source:** Pre-generation of `__VIEWSTATE` defeating a CAPTCHA-style check (<https://hackerone.com/reports/496219>), and a five-report cluster of reflected XSS through ASP.NET's `ResolveUrl` helper, cited here by its two clearest instances (<https://hackerone.com/reports/3166585>, <https://hackerone.com/reports/3166579>).
- **Pattern shape:** ViewState security rests entirely on the machineKey; helpers like `ResolveUrl` reflect path data into the page without encoding in older framework versions.
- **Key trick:** Test whether ViewState validates (flip a byte, watch for the MAC error), whether it is encrypted at all, and whether path segments echo through `ResolveUrl`/`ResolveClientUrl` into attributes. A leaked or weak machineKey converts straight to RCE via ViewState deserialization.
