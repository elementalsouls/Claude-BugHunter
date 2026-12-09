# offensive-supply-chain (continued - part 2)

```bash
# After gaining maintainer access, inject a subtle backdoor
# Modify a rarely-reviewed utility function
git checkout -b patch-perf-improvement
# Edit a deeply nested file
# Commit with a benign-looking message
git commit -m "perf: optimize string comparison for edge cases"
git push origin patch-perf-improvement
# Create a PR and merge quickly before review
```

---

## Detection / Defender View

Defenders should implement the following controls to detect and prevent
supply chain attacks:

1. **Registry pinning**: Configure package managers to use only the private registry
   as the exclusive source. For npm, use scoped packages. For pip, use `--index-url`
   (not `--extra-index-url`). For NuGet, use `<clear />` before adding feeds.

2. **Lock file integrity**: Monitor lock files for unexpected changes in package
   sources, versions, or checksums. Require lock file review in pull requests.

3. **Build reproducibility**: Implement reproducible builds and compare artifacts
   across independent build environments.

4. **Dependency scanning**: Run `dependency-check`, `npm audit`, `pip-audit`,
   or Snyk in CI pipelines to catch known-vulnerable and suspicious packages.

5. **Image pinning**: Reference container images by digest, not tag.
   Use `image: registry.example.com/app@sha256:abc123...` instead of `:latest`.

6. **Sigstore / cosign**: Verify container image signatures and SBOMs.
   Monitor for unsigned images entering production.

7. **CI/CD hardening**: Restrict `pull_request_target` triggers, pin action
   versions by commit SHA, audit workflow permissions, and rotate secrets.

8. **Internal package reservation**: Proactively register internal package names
   on public registries with placeholder packages to prevent squatting.

```bash
# Detect dependency confusion attempts with confused
confused -l npm package-lock.json 2>&1 | grep "could be"

# Monitor for unexpected outbound DNS/HTTP from build environments
# Alert on connections to unknown domains during install/build phases

# Audit npm packages for install scripts
npm pack <package> && tar -xzf *.tgz && cat package/package.json | jq '.scripts'
```

---

## Engagement Cheatsheet

| Phase           | Action                                             | Risk Level |
|-----------------|----------------------------------------------------|------------|
| Recon           | Extract internal package names from lock files     | Low        |
| Recon           | Check public registry availability                 | Low        |
| Staging         | Register PoC package with DNS canary callback      | Medium     |
| Exploitation    | Wait for target to install/build with confusion     | Medium     |
| Validation      | Confirm callback received, document scope          | Low        |
| Cleanup         | Remove PoC packages from public registries         | Low        |
| Reporting       | Document attack path and remediation steps         | Low        |

**Safe PoC guidelines:**

- Use DNS canary (Burp Collaborator, interactsh, or custom) for callback.
- Never deploy destructive payloads. Exfiltrate only hostname and username.
- Register packages with clear security research descriptions.
- Remove all PoC packages from public registries within the engagement window.
- Coordinate with the target's security team before publishing to public registries.

**MITRE ATT&CK mapping:**

- T1195.001 -- Compromise Software Dependencies and Development Tools
- T1195.002 -- Compromise Software Supply Chain
- T1059.006 -- Command and Scripting Interpreter: Python (setup.py hooks)
- T1059.007 -- Command and Scripting Interpreter: JavaScript (npm scripts)

---

## Key References

- Alex Birsan, "Dependency Confusion: How I Hacked Into Apple, Microsoft and Dozens of Other Companies" (2021)
- MITRE ATT&CK T1195 -- Supply Chain Compromise: https://attack.mitre.org/techniques/T1195/
- confused scanner: https://github.com/visma-prodsec/confused
- OWASP Dependency-Check: https://owasp.org/www-project-dependency-check/
- npm security advisories: https://github.com/advisories
- Sigstore / cosign: https://www.sigstore.dev/
- SLSA (Supply-chain Levels for Software Artifacts): https://slsa.dev/
- "Backstabber's Knife Collection" -- academic survey of malicious packages (2020)
- Snyk supply chain security research: https://snyk.io/blog/
- GitHub Advisory Database: https://github.com/advisories
