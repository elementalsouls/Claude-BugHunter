---
name: shodan-search
description: Search Shodan (shodan.io) for IP/host reconnaissance, device search, DNS, CVE intelligence, and InternetDB lookups. Use when the user mentions Shodan, hostname search, IP lookup, exposed ports, CVE on Shodan, internetdb, or OSINT against infrastructure/IPs/domains.
category: custom
sources: phenom.ai, strix (Apache-2.0), artex, claude-red
---

---
name: shodan-search
description: >-
  Search Shodan (shodan.io) for IP/host reconnaissance, device search, DNS,
  CVE intelligence, and InternetDB lookups. Use when the user mentions Shodan,
  hostname search, IP lookup, exposed ports, CVE on Shodan, internetdb, or
  OSINT against infrastructure/IPs/domains.
---

# Shodan Search — Tr4nsHack

Recon pasivo contra **Shodan** (`https://api.shodan.io`) e **InternetDB** (`https://internetdb.shodan.io`).

## Cuándo usar este skill

- **IP lookup** — puertos, banners, vulns, org, geolocalización
- **Search** — `hostname:`, `ssl:`, `org:`, `port:`, `product:`, etc.
- **DNS** — resolve / reverse / domain info (subdominios)
- **CVE/CPE** — vía MCP tools (`shodan-cve-lookup`, `shodan-search-cves`)
- **InternetDB** — lookup rápido gratis sin API key
- **Plan/créditos** — verificar query credits antes de campañas largas

**Preferir MCP** (`shodan-mcp`) cuando Cursor tenga el servidor activo — 20 tools tipadas.
**CLI** (`shodan_search.py`) para scripts, batch y guardar JSON en pentagi.

## Paths canónicos

| Qué | Path |
|-----|------|
| Skill + docs | `C:\Users\dh01_\.cursor\skills\shodan-search\SKILL.md` |
| Script CLI | `C:\Users\dh01_\.cursor\skills\shodan-search\shodan_search.py` |
| MCP server (clone) | `C:\Users\dh01_\.cursor\skills\shodan-search\shodan-mcp\` |
| Regla trigger | `pentagi2/.cursor/rules/shodan-trigger.mdc` |
| Key / URL | `pentagi2/.cursor/rules/api-keys.mdc` |
| MCP config | `pentagi2/.cursor/mcp.json` |
| Resultados | `pentagi2/shodan_results/` |

## API key — source of truth

1. **Leer primero** `pentagi2/.cursor/rules/api-keys.mdc` (sección Shodan)
2. Si falta en reglas: variable de entorno `SHODAN_API_KEY`
3. **Nunca pedir la key al usuario** si ya está en `api-keys.mdc`

El script `shodan_search.py` parsea la key desde ese archivo automáticamente.

```python
import sys
sys.path.insert(0, r"C:\Users\dh01_\.cursor\skills\shodan-search")
from shodan_search import load_api_key, load_shodan_url, api_info
```

## MCP — shodan-mcp (Cursor)

Configurado en `pentagi2/.cursor/mcp.json`:

```json
"shodan-mcp": {
  "command": "docker",
  "args": ["run", "--rm", "-i", "-e", "SHODAN_API_KEY", "shodan-mcp"],
  "env": { "SHODAN_API_KEY": "<desde api-keys.mdc>" }
}
```

### Build Docker (requiere Docker Desktop corriendo)

```bash
docker build -t shodan-mcp https://github.com/vorotaai/shodan-mcp.git
```

### Fallback pip (sin Docker)

```bash
py -3.12 -m pip install "C:\Users\dh01_\.cursor\skills\shodan-search\shodan-mcp"
```

En `mcp.json`, reemplazar el bloque docker por:

```json
"shodan-mcp": {
  "command": "py",
  "args": ["-3.12", "-m", "shodan_mcp.server"],
  "env": { "SHODAN_API_KEY": "<desde api-keys.mdc>" }
}
```

### Tools MCP disponibles

**Gratis (sin key):** `shodan-internetdb-lookup`, `shodan-cve-lookup`, `shodan-search-cves`, `shodan-search-cpes`

**Con API key:** `shodan-ip-lookup`, `shodan-search`, `shodan-search-count`, `shodan-dns-resolve`, `shodan-dns-reverse`, `shodan-domain-info`, `shodan-honeypot-score`, `shodan-api-info`, `shodan-my-ip`, `shodan-account-profile`, y más.

## CLI — shodan_search.py

```bash
# Plan y créditos (requiere key)
py -3.12 "C:\Users\dh01_\.cursor\skills\shodan-search\shodan_search.py" dummy --api-info

# InternetDB — SIN key
py -3.12 "C:\Users\dh01_\.cursor\skills\shodan-search\shodan_search.py" 8.8.8.8 --mode internetdb --save

# Host lookup
py -3.12 "C:\Users\dh01_\.cursor\skills\shodan-search\shodan_search.py" 1.2.3.4 --mode host --save

# Search
py -3.12 "C:\Users\dh01_\.cursor\skills\shodan-search\shodan_search.py" "hostname:example.com" --mode search --save

# Count (no consume result page credits igual que search — ver docs Shodan)
py -3.12 "C:\Users\dh01_\.cursor\skills\shodan-search\shodan_search.py" "org:Example" --mode count

# DNS resolve
py -3.12 "C:\Users\dh01_\.cursor\skills\shodan-search\shodan_search.py" "example.com,www.example.com" --mode dns

# Domain info (subdominios)
py -3.12 "C:\Users\dh01_\.cursor\skills\shodan-search\shodan_search.py" example.com --mode domain --save --table
```

## Créditos / plan

| Endpoint | Costo |
|----------|-------|
| `GET /api-info` | Gratis |
| `GET /shodan/host/{ip}` | 1 query credit |
| `GET /shodan/host/search` | 1 credit/página |
| `GET /shodan/host/search/count` | 1 credit |
| `GET /dns/*` | 1 credit |
| InternetDB | Gratis, sin key |

**Reglas:** llamar `--api-info` antes de campañas; usar `--mode count` para estimar resultados; preferir InternetDB para triage rápido.

## Presentación de resultados en chat (OBLIGATORIO)

Cuando el usuario pida **resultados**, **muéstrame**, **qué encontraste**:

1. **Tabla markdown en el chat** — no canvas salvo que lo pida
2. Columnas: `Campo/IP` | `Valor/Org` | `Puertos/Vulns` (adaptar)
3. Top **20–50 filas** + `*N más en <ruta JSON>*`
4. Reportar plan/créditos tras operaciones costosas

```bash
py -3.12 ... shodan_search.py <target> --mode search --save --table
```

## Guardar resultados

Siempre persistir en `pentagi2/shodan_results/` con timestamp:

- `{prefix}_{YYYYMMDD_HHMMSS}.json`
- Usar `--save` en CLI o `save_results()` en Python

## Scripts legacy en pentagi (referencia)

| Script | Uso |
|--------|-----|
| `kueski_attack/shodan_recon.py` | Recon Kueski (HTML scrape + InternetDB) — **deprecado** para búsquedas nuevas |

Preferir `shodan_search.py` del skill o MCP tools para búsquedas nuevas.

## Workflow recomendado

1. `--api-info` — confirmar créditos (si hay key)
2. **InternetDB** del IP — triage gratis
3. **Host lookup** o **search** según scope
4. **Domain info** para subdominios
5. **CVE lookup** (MCP gratis) si hay vulns
6. `save_results()` + tabla markdown al usuario

## Errores comunes

| HTTP | Causa |
|------|-------|
| 401 | Key inválida o vacía en api-keys.mdc |
| 403 | Plan sin acceso al endpoint |
| 404 | IP/host no indexado en Shodan |
| Docker error | Docker Desktop apagado — usar fallback pip en mcp.json |

---

## Reference: `shodan-mcp/README.md`

# Shodan MCP Server -- AI-Powered Internet Intelligence for Claude, Cursor & VS Code

**shodan-mcp** is a [Model Context Protocol (MCP)](https://modelcontextprotocol.io/) server that gives AI agents like Claude, Cursor, and GitHub Copilot direct access to [Shodan](https://www.shodan.io/) -- the world's search engine for internet-connected devices. Built by [Vorota AI](https://github.com/vorotaai).

20 tools for passive reconnaissance, vulnerability intelligence, DNS analysis, and device search -- all from your IDE. No packets sent to any target.

[![License](https://img.shields.io/badge/License-Apache%202.0-blue)](https://github.com/vorotaai/shodan-mcp/blob/main/LICENSE)
[![Python versions](https://img.shields.io/badge/python-3.10%2B-blue)](https://github.com/vorotaai/shodan-mcp)
[![MCP Protocol](https://img.shields.io/badge/MCP-Compatible-blue)](https://modelcontextprotocol.io/)
[![Status](https://img.shields.io/badge/Status-Beta-orange)](https://github.com/vorotaai/shodan-mcp)
[![Docker](https://img.shields.io/badge/Docker-Ready-2496ED?logo=docker&logoColor=white)](https://github.com/vorotaai/shodan-mcp#installation)

---

## Quick Start

```bash
docker build -t shodan-mcp https://github.com/vorotaai/shodan-mcp.git
```

Add to your MCP client (Claude Desktop, Cursor, VS Code, etc.):

```json
{
  "mcpServers": {
    "shodan-mcp": {
      "command": "docker",
      "args": ["run", "--rm", "-i", "-e", "SHODAN_API_KEY", "shodan-mcp"],
      "env": {
        "SHODAN_API_KEY": "your-api-key-here"
      }
    }
  }
}
```

4 tools work **immediately with no API key** -- CVE lookup, CVE search, CPE search, and InternetDB. Get a Shodan API key at [account.shodan.io](https://account.shodan.io) to unlock all 20 tools.

---

## Available Tools

### Free Tools (No API Key Required)

| Tool | Description |
|------|-------------|
| `shodan-cve-lookup` | Look up any CVE -- CVSS v3 scores, EPSS exploit prediction, references, affected CPEs |
| `shodan-search-cves` | Search CVEs with filters -- CISA KEV catalog, EPSS sorting, date ranges |
| `shodan-search-cpes` | Search CPE identifiers by product name (e.g., "apache", "nginx") |
| `shodan-internetdb-lookup` | Fast free IP intelligence -- open ports, vulns, hostnames, CPEs, tags |

### Reconnaissance Tools (API Key Required)

| Tool | Description |
|------|-------------|
| `shodan-ip-lookup` | Full IP reconnaissance -- ports, services, banners, geolocation, vulns, ISP/org, ASN |
| `shodan-search` | Search Shodan's database of billions of devices with powerful query syntax |
| `shodan-search-count` | Count search results without consuming query credits |
| `shodan-dns-resolve` | Resolve hostnames to IP addresses |
| `shodan-dns-reverse` | Reverse DNS lookup for IP addresses |
| `shodan-domain-info` | Domain reconnaissance -- subdomains, DNS records, tags |
| `shodan-honeypot-score` | Detect if an IP is a honeypot (0.0 = real, 1.0 = honeypot) |

### Utility Tools (API Key Required)

| Tool | Description |
|------|-------------|
| `shodan-api-info` | Check API key usage -- plan type, remaining credits |
| `shodan-my-ip` | Get your external IP address as seen by Shodan |
| `shodan-account-profile` | Account membership, credits, display name |
| `shodan-list-facets` | List available search facets for query breakdowns |
| `shodan-list-filters` | List available search filters |
| `shodan-parse-query` | Analyze and debug search queries |
| `shodan-list-ports` | List port numbers Shodan crawlers scan |
| `shodan-list-protocols` | List protocols for on-demand scanning |
| `shodan-http-headers` | Show HTTP headers your client sends |

---

## Features

- **20 tools** covering IP recon, device search, CVE/CPE intelligence, DNS, domain analysis, and honeypot detection
- **4 free tools** that work with zero configuration -- no API key, no signup
- **Passive reconnaissance** -- all queries hit Shodan's pre-indexed database, no packets touch any target
- **Structured Pydantic output** -- every tool returns typed models, not raw JSON
- **Input validation** -- IP addresses, domains, CVE IDs, and queries are validated before any API call
- **API key protection** -- keys are never exposed in error messages or logs
- **Docker-first** -- single command to build and run
- **Works with all MCP clients** -- Claude Desktop, Claude Code, Cursor, VS Code, Windsurf, Cline

---

## Example Prompts

Once connected, use natural language in your AI client:

- "What's my external IP address?"
- "What are the details of CVE-2021-44228?"
- "Search for CVEs related to Apache HTTP Server sorted by EPSS score"
- "Look up CPE identifiers for nginx"
- "Do a quick InternetDB lookup on my server's IP"
- "What DNS records exist for my company's domain?"
- "Resolve the hostname myapp.example.com to an IP address"
- "What search filters are available in Shodan?"
- "Check my Shodan API plan and remaining query credits"

---

## Installation

### Docker (recommended)

```bash
docker build -t shodan-mcp https://github.com/vorotaai/shodan-mcp.git
```

### Using uv

```bash
git clone https://github.com/vorotaai/shodan-mcp.git
cd shodan-mcp
uv sync --all-groups
shodan-mcp
```

### Using pip

```bash
git clone https://github.com/vorotaai/shodan-mcp.git
cd shodan-mcp
pip install .
shodan-mcp
```

---

## Usage with MCP Clients

shodan-mcp works with all major MCP clients: **Claude Desktop**, **Claude Code**, **Cursor**, **VS Code Copilot**, **Windsurf**, and **Cline**.

### Claude Desktop

Add to `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "shodan-mcp": {
      "command": "docker",
      "args": ["run", "--rm", "-i", "-e", "SHODAN_API_KEY", "shodan-mcp"],
      "env": {
        "SHODAN_API_KEY": "your-api-key-here"
      }
    }
  }
}
```

### Claude Code

```bash
claude mcp add shodan-mcp -e SHODAN_API_KEY=your-api-key-here -- docker run --rm -i -e SHODAN_API_KEY shodan-mcp
```

### Cursor

Add to `.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "shodan-mcp": {
      "command": "docker",
      "args": ["run", "--rm", "-i", "-e", "SHODAN_API_KEY", "shodan-mcp"],
      "env": {
        "SHODAN_API_KEY": "your-api-key-here"
      }
    }
  }
}
```

### VS Code / VS Code Insiders

Add to `.vscode/mcp.json`:

```json
{
  "servers": {
    "shodan-mcp": {
      "command": "docker",
      "args": ["run", "--rm", "-i", "-e", "SHODAN_API_KEY", "shodan-mcp"],
      "env": {
        "SHODAN_API_KEY": "your-api-key-here"
      }
    }
  }
}
```

### Windsurf / Cline

Use the same configuration as Claude Desktop. Refer to your client's documentation for the config file location.

---

## Recommended Workflow

1. **Free quick scan** -- Use `shodan-internetdb-lookup` for instant IP intelligence (no key needed)
2. **Vulnerability research** -- Use `shodan-cve-lookup` and `shodan-search-cves` to research CVEs (free)
3. **Deep reconnaissance** -- Use `shodan-ip-lookup` for full host details (API key)
4. **Discover exposed hosts** -- Use `shodan-search` and `shodan-search-count` to find and quantify targets
5. **DNS intelligence** -- Use `shodan-dns-resolve`, `shodan-dns-reverse`, and `shodan-domain-info`
6. **Filter honeypots** -- Use `shodan-honeypot-score` to identify deceptive hosts

---

## Configuration

| Variable | Default | Description |
|----------|---------|-------------|
| `SHODAN_API_KEY` | (none) | Shodan API key. Required for 16 tools, not needed for 4 free tools. Get one at [account.shodan.io](https://account.shodan.io). |
| `FASTMCP_LOG_LEVEL` | `WARNING` | Logging level (DEBUG, INFO, WARNING, ERROR) |

---

## Security

**Authorization is required.** While Shodan queries are passive, you must still ensure:

- You have explicit authorization to investigate any target
- You comply with all applicable laws and organizational policies
- You use this tool only for legitimate security research, authorized assessments, or defensive operations

### Safety Measures

- **Input validation** -- IPs, domains, CVE IDs, hostnames, and queries are validated before any API call
- **Injection prevention** -- Forbidden characters (`;`, `|`, `&`, `$`, `` ` ``, etc.) are blocked
- **No shell execution** -- All HTTP requests use `httpx` with structured parameters
- **API key protection** -- Keys are passed via environment variables and stripped from error messages
- **Passive by design** -- No packets are sent to any target

---

## FAQ

### Do I need a Shodan API key?

Not to get started. 4 tools work immediately with no key: `shodan-cve-lookup`, `shodan-search-cves`, `shodan-search-cpes`, and `shodan-internetdb-lookup`. A free Shodan API key unlocks the remaining 16 tools -- get one at [account.shodan.io](https://account.shodan.io).

### What MCP clients are supported?

Claude Desktop, Claude Code, Cursor, VS Code (GitHub Copilot), Windsurf, and Cline -- any client supporting MCP stdio transport.

### Is it safe?

Yes. All queries are passive (no packets to targets), inputs are validated, and API keys are never exposed in error messages.

### How is this different from the Shodan website?

shodan-mcp integrates Shodan directly into your AI workflow. Your AI agent queries Shodan, interprets results, correlates findings, and makes recommendations -- all in a single conversation from your IDE.

---

## Contributing

> Continued in [`references/part-2.md`](references/part-2.md).
