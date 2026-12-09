---
name: sast-dast-scan
description: Static and dynamic application security testing. Analyze source code (SAST) and running applications (DAST) for vulnerabilities. Use when the user mentions SAST, DAST, code audit, semgrep, security scan, static analysis, dynamic testing, RAYOSX, or needs to find vulnerabilities in source code or live applications.
category: custom
sources: phenom.ai, strix (Apache-2.0), artex, claude-red
---

---
name: sast-dast-scan
description: >-
  Static and dynamic application security testing. Analyze source code (SAST) and
  running applications (DAST) for vulnerabilities. Use when the user mentions SAST,
  DAST, code audit, semgrep, security scan, static analysis, dynamic testing, RAYOSX,
  or needs to find vulnerabilities in source code or live applications.
---

# RAYOSX — SAST/DAST Scan

## Quick Start

```bash
# SAST — source code
semgrep --config auto /path/to/code --json -o semgrep.json

# DAST — live app
nuclei -u https://target.com -severity critical,high -o vulns.txt

# Full pipeline (one-shot)
py -3.12 -c "from rayosx import SecurityScanner; s=SecurityScanner('.'); s.run_all(); s.report()"
```

## SAST (Static — código fuente)

### Semgrep (multi-lenguaje)

```bash
# Auto-detect rules
semgrep --config auto /path/to/code --json -o results.json

# Specific rulesets
semgrep --config p/owasp-top-ten /path/to/code
semgrep --config p/sql-injection /path/to/code
semgrep --config p/xss /path/to/code
semgrep --config p/secrets /path/to/code
semgrep --config p/insecure-transport /path/to/code
semgrep --config p/jwt /path/to/code

# Custom rule (inline)
semgrep -e '$X == $X' --lang python /path/  # Find tautologies
```

### Custom Semgrep Rules (crew)

```yaml
rules:
  - id: sql-injection-formatted-string
    patterns:
      - pattern-either:
          - pattern: $CURSOR.execute(f"...{$VAR}...")
          - pattern: $CURSOR.execute("..." + $VAR + "...")
          - pattern: $CURSOR.execute("...%s..." % $VAR)
    message: "SQLi via string formatting"
    severity: ERROR
    languages: [python]
    metadata:
      cwe: "CWE-89"
      owasp: "A03:2021"

  - id: hardcoded-secret
    patterns:
      - pattern-either:
          - pattern: $KEY = "..."
          - pattern: $SECRET = "..."
          - pattern: $PASSWORD = "..."
          - pattern: $TOKEN = "..."
      - pattern-not: $X = ""
      - pattern-not: $X = os.environ[...]
      - pattern-not: $X = os.getenv(...)
    message: "Hardcoded secret"
    severity: WARNING
    languages: [python, javascript, typescript]
    metadata:
      cwe: "CWE-798"

  - id: insecure-pickle
    pattern: pickle.loads($DATA)
    message: "Insecure deserialization with pickle"
    severity: ERROR
    languages: [python]
    metadata:
      cwe: "CWE-502"
      owasp: "A08:2021"

  - id: missing-csrf-decorator
    patterns:
      - pattern: |
          @app.route(..., methods=["POST", ...])
          def $FUNC(...):
            ...
      - pattern-not-inside: |
          @csrf_protect
          def $FUNC(...):
            ...
    message: "POST endpoint without CSRF protection"
    severity: WARNING
    languages: [python]
    metadata:
      cwe: "CWE-352"

  - id: path-traversal-user-input
    patterns:
      - pattern-either:
          - pattern: open($PATH, ...)
          - pattern: pathlib.Path($PATH)
      - pattern-inside: |
          def $FUNC(..., $PATH, ...):
            ...
      - pattern-not-inside: |
          ... = os.path.basename($PATH)
          ...
    message: "Path traversal from user input"
    severity: ERROR
    languages: [python]
    metadata:
      cwe: "CWE-22"
```

### Trivy (secrets + misconfig + vuln)

```bash
# Filesystem scan
tools/trivy/trivy.exe fs . --scanners vuln,secret,config

# Container image
tools/trivy/trivy.exe image target:tag --severity HIGH,CRITICAL

# IaC (Terraform, CloudFormation, Kubernetes)
tools/trivy/trivy.exe config /path/to/terraform/

# SBOM generation
tools/trivy/trivy.exe fs . --format spdx-json -o sbom.json
```

### TruffleHog (secrets in git)

```bash
tools/trufflehog/trufflehog.exe git https://github.com/org/repo --only-verified
tools/trufflehog/trufflehog.exe filesystem /path/to/code
tools/trufflehog/trufflehog.exe s3 --bucket target-bucket
```

### Manual SAST Patterns

| Vuln | Grep pattern | CWE |
|---|---|---|
| SQLi | `rg -i "execute\|query.*\+\|format.*select\|f\".*select" --type py` | CWE-89 |
| XSS | `rg "innerHTML\|dangerouslySetInnerHTML\|v-html\|\.html\(" --type js` | CWE-79 |
| Hardcoded secrets | `rg -i "password\s*=\s*[\"'][^\"']+[\"']\|api.?key\s*=\s*[\"']"` | CWE-798 |
| Deserialization | `rg "pickle\.loads\|yaml\.load\|unserialize\|readObject\|BinaryFormatter"` | CWE-502 |
| Command injection | `rg "os\.system\|subprocess\.call\|exec\(\|eval\(\|Runtime\.exec"` | CWE-78 |
| Path traversal | `rg "\.\./\|\.\.\\\\\\\\|path\.join.*user" --type py` | CWE-22 |
| SSRF | `rg "requests\.get\(.*user\|fetch\(.*url\|http\.get\(.*param"` | CWE-918 |
| XXE | `rg "XMLParser\|etree\.parse\|DocumentBuilder\|SAXParser" --type java` | CWE-611 |
| Open redirect | `rg "redirect\(.*request\|Location.*param\|header.*Location"` | CWE-601 |
| Weak crypto | `rg "MD5\|SHA1\|DES\|RC4\|Math\.random\(\)" ` | CWE-327 |

## DAST (Dynamic — app en vivo)

### Nuclei (scan templates)

```bash
# Full scan
nuclei -u https://target.com -severity critical,high,medium

# Specific categories
nuclei -u https://target.com -t exposures/
nuclei -u https://target.com -t misconfiguration/
nuclei -u https://target.com -t vulnerabilities/
nuclei -u https://target.com -t cves/
nuclei -u https://target.com -t default-logins/

# Multiple targets
nuclei -l alive.txt -severity critical,high -o results.txt

# Custom templates (crew)
nuclei -u https://target.com -t osint_knowledge/nuclei-templates/http/

# Rate limited (stealth)
nuclei -u https://target.com -rl 10 -c 3 -severity critical,high
```

### Dalfox (XSS)

```bash
tools/dalfox/dalfox-v3.0.2-windows-x86_64/dalfox.exe url "https://target.com/search?q=test"
echo "https://target.com/search?q=test" | tools/dalfox/dalfox.exe pipe
tools/dalfox/dalfox.exe url "URL" --blind https://OAST_URL
```

### SQLMap (SQLi)

```bash
python tools/sqlmap/sqlmap.py -u "https://target.com/api?id=1" --dbs --batch --level 3
python tools/sqlmap/sqlmap.py -r request.txt --batch --level 5 --risk 3
python tools/sqlmap/sqlmap.py -u "URL" --os-shell  # RCE if stacked queries
python tools/sqlmap/sqlmap.py -u "URL" --file-read="/etc/passwd"
```

### CRLFuzz

```bash
tools/crlfuzz/crlfuzz.exe -u "https://target.com"
```

### Arjun (parameter discovery)

```bash
arjun -u https://target.com/api --stable -oJ params.json
```

### OWASP ZAP (spider + active scan)

```bash
# Docker ZAP (headless)
docker run -t owasp/zap2docker-stable zap-full-scan.py -t https://target.com -r report.html

# Python API (if ZAP running locally)
# from zapv2 import ZAPv2
# zap = ZAPv2(apikey='key'); zap.spider.scan(url); zap.ascan.scan(url)
```

### Burp Suite (via MCP — si BurpGate activo)

```
# Desde Cursor chat (72 tools):
- Proxy history: ver requests interceptados
- Scanner: lanzar scan activo
- Repeater: re-enviar requests modificados
- Collaborator: generar payloads OOB
- Sitemap: extraer mapa del sitio
- Decoder: encode/decode payloads
```

## Orchestrator Python

```python
import subprocess, json, sys
from dataclasses import dataclass
from typing import List, Optional
from enum import Enum

class Severity(Enum):
    CRITICAL = "critical"
    HIGH = "high"
    MEDIUM = "medium"
    LOW = "low"
    INFO = "info"

@dataclass
class Finding:
    tool: str
    rule_id: str
    severity: Severity
    message: str
    file_path: Optional[str]
    line_number: Optional[int]
    cwe: Optional[str]
    fix_suggestion: Optional[str]

class SecurityScanner:
    def __init__(self, project_path: str):
        self.project_path = project_path
        self.findings: List[Finding] = []

    def run_semgrep(self, config="auto"):
        cmd = ["semgrep", "scan", "--config", config, "--json", self.project_path]
        result = subprocess.run(cmd, capture_output=True, text=True)
        data = json.loads(result.stdout)
        for r in data.get("results", []):
            self.findings.append(Finding(
                tool="semgrep", rule_id=r.get("check_id", "?"),
                severity=self._sev(r.get("extra",{}).get("severity","INFO")),
                message=r.get("extra",{}).get("message",""),
                file_path=r.get("path"), line_number=r.get("start",{}).get("line"),
                cwe=r.get("extra",{}).get("metadata",{}).get("cwe"),
                fix_suggestion=r.get("extra",{}).get("fix")))

    def run_trivy(self, scan_type="fs"):
        cmd = ["tools/trivy/trivy.exe", scan_type, "--format","json",
               "--severity","CRITICAL,HIGH,MEDIUM", self.project_path]
        result = subprocess.run(cmd, capture_output=True, text=True)
        data = json.loads(result.stdout)
        for res in data.get("Results", []):
            for v in res.get("Vulnerabilities", []):
                self.findings.append(Finding(
                    tool="trivy", rule_id=v.get("VulnerabilityID","?"),
                    severity=Severity(v.get("Severity","low").lower()),
                    message=v.get("Title",""), file_path=res.get("Target"),
                    line_number=None, cwe=None, fix_suggestion=v.get("FixedVersion")))

    def run_nuclei(self, target, severity="critical,high"):
        cmd = ["nuclei", "-u", target, "-severity", severity, "-jsonl", "-silent"]
        result = subprocess.run(cmd, capture_output=True, text=True)
        for line in result.stdout.strip().split("\n"):
            if not line: continue
            j = json.loads(line)
            self.findings.append(Finding(
                tool="nuclei", rule_id=j.get("template-id","?"),
                severity=Severity(j.get("info",{}).get("severity","info")),
                message=j.get("info",{}).get("name",""),
                file_path=j.get("matched-at"), line_number=None,
                cwe=None, fix_suggestion=None))

    def report(self):
        by_sev = {}
        for f in self.findings:
            by_sev.setdefault(f.severity.value, []).append(f)
        return {"summary": {s: len(by_sev.get(s,[])) for s in
                ["critical","high","medium","low","info"]},
                "total": len(self.findings),
                "findings": [vars(f) for f in sorted(
                    self.findings, key=lambda x: list(Severity).index(x.severity))]}

    def should_fail(self, threshold=["critical","high"]):
        return any(f.severity.value in threshold for f in self.findings)

    @staticmethod
    def _sev(s):
        return {"ERROR":Severity.HIGH,"WARNING":Severity.MEDIUM,
                "INFO":Severity.LOW}.get(s.upper(), Severity.INFO)
```

## Workflow Completo

```
1. RECON        → subdomain + port scan (alive.txt)
2. DAST PASIVO  → nuclei -t exposures/ + misconfiguration/ + default-logins/
3. DAST ACTIVO  → nuclei -t cves/ + vulnerabilities/
4. PARAMS       → arjun + kiterunner (hidden params/endpoints)
5. XSS          → dalfox en params descubiertos
6. SQLi         → sqlmap en params sospechosos
7. SAST         → si hay source code (git, APK decompiled, JS bundles)
8. SECRETS      → trufflehog + trivy + semgrep p/secrets
9. BURP         → active scan via MCP (si BurpGate habilitado)
10. REPORT      → consolidar en JSON + markdown
```

## CI/CD Integration (GitHub Actions)

```yaml
name: Security Scan
on:
  push:
    branches: [main, develop]
  pull_request:
    branches: [main]
  schedule:
    - cron: "0 0 * * *"
jobs:
  sast:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - name: Semgrep
        uses: returntocorp/semgrep-action@v1
        with:
          config: p/security-audit p/secrets p/owasp-top-ten
          generateSarif: true
      - name: Upload SARIF
        uses: github/codeql-action/upload-sarif@v2
        with:
          sarif_file: semgrep.sarif
  dast:
    runs-on: ubuntu-latest
    if: github.event_name == 'schedule'
    steps:
      - name: ZAP Scan
        uses: zaproxy/action-full-scan@v0.7.0
        with:
          target: "https://staging.example.com"
```

## Decision Tree

```
¿Tienes source code?
├── SÍ → SAST primero
│   ├── Semgrep (reglas custom + auto)
│   ├── TruffleHog (git secrets)
│   ├── Trivy (deps + IaC)
│   └── Manual grep patterns
├── NO → DAST directo
│   ├── Nuclei (templates)
│   ├── SQLMap (params)
│   ├── Dalfox (XSS)
│   └── Burp MCP (active scan)
└── AMBOS → Pipeline completo (10 pasos)
```

## Output Format

```json
{
  "target": "https://target.com",
  "scan_type": "full",
  "timestamp": "2026-08-25T17:30:00Z",
  "findings": [
    {
      "severity": "critical",
      "type": "sqli",
      "cwe": "CWE-89",
      "endpoint": "/api/users?id=1",
      "evidence": "parameter 'id' vulnerable to time-based blind",
      "tool": "sqlmap",
      "fix": "Use parameterized queries"
    }
  ],
  "summary": {"critical": 1, "high": 3, "medium": 5, "low": 2, "info": 0}
}
```
