# hunt-subdomain — Pattern Library

> Cited public examples behind `hunt-subdomain`. The **9 cited below** are clickable, content-verified HackerOne disclosures; the methodology an operator runs lives in `skills/hunt-subdomain/SKILL.md`. This skill previously asserted `report_count: 3` with no backing corpus in this directory; it is now reconciled to what is actually cited (9), per the convention in this directory's README.

## Cited Public Examples

### Dangling CNAME to a deprovisioned service
- **Source:** A bug-bounty platform's own resources subdomain left pointing at an unclaimed HubSpot-style landing-page service (<https://hackerone.com/reports/863551>, $500); a timing-service subdomain on an unclaimed Heroku app (<https://hackerone.com/reports/424669>, $500); a Mozilla CDN-preview subdomain CNAME'd to a staging domain the attacker could claim (<https://hackerone.com/reports/2706358>, $500). The widely-cited unpaid cases: the same bounty platform's Instapage-expired takeover (<https://hackerone.com/reports/159156>), a coffee retailer's Azure Traffic Manager CNAME (<https://hackerone.com/reports/570651>), a dangling custom domain on GitLab Pages (<https://hackerone.com/reports/2523654>), a SaaS demo subdomain pointing at a claimable host (<https://hackerone.com/reports/407355>), and a six-report cluster of dangling DNS records under one cloud estate's wildcard zone, cited here by its first (<https://hackerone.com/reports/2269867>).
- **Pattern shape:** The CNAME outlives the service. When the SaaS account, Heroku app, Pages project, or traffic-manager profile is deleted, the DNS record remains and anyone can register the target name and serve content on the victim's subdomain: cookies scoped to the parent domain, phishing with a real URL, CSP bypass.
- **Key trick:** Enumerate subdomains, CNAME-resolve them all, and match each target against the fingerprint list of claimable services (the "Non-hub domain" style error pages). Wildcard DNS zones breed these in bulk, as the six-report cluster shows.

### Dangling NS records (zone takeover)
- **Source:** A subdomain whose NS records pointed at an unclaimed DNS zone, giving the attacker the whole zone, not just one name (<https://hackerone.com/reports/1342422>).
- **Pattern shape:** Rarer and worse than dangling CNAME: the subdomain's delegation itself points at a nameserver the attacker can register, so every record under it is attacker-controlled.
- **Key trick:** When a subdomain's NS lookups fail or answer from an unexpected provider, check whether the zone is claimable at that provider before moving on.
