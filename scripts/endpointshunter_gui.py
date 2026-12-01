#!/usr/bin/env python3
"""
EndpointsHunter — DESKTOP GUI (single file).

Run the file, a window opens, you drive everything from it. No browser, no web
server, no pip install: Tkinter + the Python standard library only.

    python3 scripts/endpointshunter_gui.py      # Linux
    python  scripts\\endpointshunter_gui.py      # Windows

If Tkinter is missing on Linux:  sudo apt install python3-tk

API keys (all optional) come from a gitignored .env at the repo root or next to
this script — see the "API KEYS" block below and .env.example for the variable
names. Never hardcode a real key into this file: it is tracked by git.

⚠ Authorized testing only. Only scan assets you own or may test.
"""

import base64
import json
import os
import queue
import re
import socket
import ssl
import threading
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import dataclass, field
from datetime import datetime
from urllib.parse import urlparse, parse_qs, urlencode

import tkinter as tk
from tkinter import ttk, filedialog, messagebox

# ══════════════════════════════════════════════════════════════════
#  API KEYS — loaded from environment / a local .env, never hardcoded here.
#
#  Every source that needs one (virustotal, otx, github) degrades to "skipped"
#  (see NEEDS_KEY) when its variable is unset — the tool still works key-free
#  on wayback/commoncrawl/urlscan/hackertarget/sitemap/robots/jsfiles/openbugbounty.
#  Copy .env.example (repo root) to .env and fill in real values; .env is
#  already gitignored, so keys never enter version control.
#
#    ENDPOINTSHUNTER_VT_KEYS       comma-separated VirusTotal API keys (rotated across)
#    ENDPOINTSHUNTER_OTX_KEY       AlienVault OTX API key
#    ENDPOINTSHUNTER_URLSCAN_KEY   urlscan.io API key (optional — public search works key-free)
#    ENDPOINTSHUNTER_GITHUB_TOKEN  GitHub PAT with public code-search scope
# ══════════════════════════════════════════════════════════════════
def _load_dotenv(path):
    """Minimal stdlib .env loader: KEY=VALUE per line, '#' comments. A variable
    already set in the real environment always wins over the file."""
    try:
        with open(path, encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                k, _, v = line.partition("=")
                os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))
    except OSError:
        pass


_HERE = os.path.dirname(os.path.abspath(__file__))
_load_dotenv(os.path.join(os.path.dirname(_HERE), ".env"))   # repo root .env
_load_dotenv(os.path.join(_HERE, ".env"))                    # scripts/.env also honored


def _env_list(name):
    return [k.strip() for k in os.environ.get(name, "").split(",") if k.strip()]


API_KEYS = {
    "virustotal": _env_list("ENDPOINTSHUNTER_VT_KEYS"),
    "otx": os.environ.get("ENDPOINTSHUNTER_OTX_KEY", ""),
    "urlscan": os.environ.get("ENDPOINTSHUNTER_URLSCAN_KEY", ""),
    "github": os.environ.get("ENDPOINTSHUNTER_GITHUB_TOKEN", ""),
}
KEY_STATUS = {
    "virustotal": bool(API_KEYS.get("virustotal")),
    "otx": bool(API_KEYS.get("otx")),
    "urlscan": bool(API_KEYS.get("urlscan")),
    "github": bool(API_KEYS.get("github")),
}

USER_AGENT = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36"

# ══════════════════════════════════════════════════════════════════
#  WORDLIST
# ══════════════════════════════════════════════════════════════════
COMMON_PATHS = [
    # -- auth / identity (classic) --
    "/login","/signin","/sign-in","/log-in","/auth","/auth/login","/auth/token","/auth/refresh",
    "/auth/callback","/auth/logout","/oauth/token","/oauth/authorize","/oauth/callback","/oauth2/token",
    "/oauth2/authorize","/logout","/signout","/sign-out","/connect/token","/connect/authorize",
    "/connect/userinfo","/sso/login","/sso/callback","/saml/acs","/saml/metadata","/saml/sso",
    "/magic-link","/token/verify","/session/refresh","/session","/whoami",
    # -- auth / identity (modern providers) --
    "/api/auth/login","/api/auth/token","/api/auth/refresh","/api/auth/logout","/api/auth/session",
    "/api/auth/csrf","/api/auth/providers","/api/auth/signin","/api/auth/signout","/api/auth/callback",
    "/api/auth/callback/google","/api/auth/callback/github","/api/auth/callback/credentials",
    "/api/auth/me","/api/v1/auth/login","/api/v1/auth/token","/api/v1/auth/refresh","/api/v2/auth/login",
    "/v1/client","/v1/client/sessions","/__clerk","/clerk","/auth/v1/token","/auth/v1/user","/auth/v1/signup",
    "/.well-known/openid-configuration","/.well-known/oauth-authorization-server","/.well-known/jwks.json",
    "/oauth2/.well-known/jwks.json","/userinfo",
    # -- password / 2fa / recovery --
    "/forgot-password","/reset-password","/password/reset","/password/forgot","/password/change",
    "/api/v1/password/reset","/api/v1/password/forgot","/verify-email","/email/verify","/confirm-email",
    "/2fa/verify","/mfa/verify","/otp/verify","/api/2fa","/api/mfa","/recovery","/account/recovery",
    # -- api roots / versions --
    "/api","/api/v1","/api/v2","/api/v3","/api/v4","/api/internal","/api/private","/api/public",
    "/api/latest","/api/beta","/api/graphql","/rest","/rest/v1","/graphql","/v1","/v2",
    # -- api: user / account / IDOR objects --
    "/api/me","/api/profile","/api/user","/api/users","/api/account","/api/accounts","/api/settings",
    "/api/v1/users","/api/v1/users/me","/api/v1/user","/api/v1/user/me","/api/v2/users","/api/v2/users/me",
    "/api/v1/accounts","/api/v1/account","/api/v1/profile","/api/v1/me","/api/v1/user/1","/api/v1/user/2",
    "/api/v1/users/1","/api/v1/users/123","/api/v1/account/1","/api/v1/accounts/123","/user/1","/user/123",
    "/users/1","/profile/1","/account/1","/api/v1/orders/1","/api/v1/orders/123","/api/v1/invoice/1",
    "/api/v1/payment/1","/api/v1/transaction/1","/api/v1/orders","/api/v1/invoices","/api/v1/payments",
    "/api/v1/transactions","/api/v1/billing","/api/v1/documents/1","/api/v1/files/1",
    # -- api: config / secrets / keys --
    "/api/config","/api/keys","/api/tokens","/api/secrets","/api/credentials","/api/v1/keys",
    "/api/v1/tokens","/api/v1/secrets","/api/v1/api-keys","/api/v1/service-account","/api/v1/access-token",
    "/api/v1/refresh-token","/api/settings/keys","/api/apikeys","/api/client-secret",
    # -- api: admin / roles / impersonation --
    "/api/admin","/api/v1/admin","/api/v2/admin","/api/v1/admin/users","/api/v1/admin/config",
    "/api/internal/users","/api/internal/admin","/api/internal/config","/api/v1/admin/roles",
    "/api/v1/admin/permissions","/api/v1/admin/grants","/api/v1/roles","/api/v1/permissions",
    "/api/v1/grants","/api/admin/impersonate","/api/v1/impersonate","/api/v1/users/me/roles",
    "/api/v1/users/me/permissions","/api/v1/feature-flags","/api/flags","/api/features",
    # -- webhooks / events / notifications --
    "/api/webhooks","/api/v1/webhooks","/webhook","/webhooks","/api/events","/api/notifications",
    "/api/logs","/api/audit","/webhook/github","/webhook/stripe","/webhook/paypal","/webhook/slack",
    "/ipn","/callback","/callbacks","/notify","/push/notify",
    # -- graphql --
    "/graphiql","/graphql/console","/graphql/playground","/api/graphql","/api/v1/graphql","/api/v2/graphql",
    "/v1/graphql","/v2/graphql","/gql","/query","/graphql/schema","/graphql/introspection","/subscriptions",
    # -- modern BaaS / serverless / edge (Supabase, Firebase, Vercel, Netlify, tRPC) --
    "/rest/v1/","/auth/v1/","/storage/v1/","/functions/v1/","/realtime/v1/","/pg/","/graphql/v1",
    "/api/trpc","/api/trpc/healthz",".netlify/functions","/.netlify/functions/","/.vercel/insights",
    "/.vercel/speed-insights","/api/edge","/_vercel/insights","/cdn-cgi/trace","/__/firebase/init.json",
    "/firebase-messaging-sw.js","/.firebaserc","/firebase.json","/api/functions","/functions",
    # -- AI / LLM endpoints (2024-2026) --
    "/v1/chat/completions","/v1/completions","/v1/embeddings","/v1/models","/v1/responses",
    "/api/chat","/api/ai","/api/llm","/api/generate","/api/completion","/api/completions","/api/embeddings",
    "/api/assistant","/api/assistants","/api/copilot","/api/rag","/api/vector","/api/search/semantic",
    "/api/v1/chat","/api/v1/ai","/api/v1/generate","/.well-known/ai-plugin.json","/api/agent","/api/prompt",
    "/api/moderations","/api/transcriptions","/openai","/api/openai","/api/anthropic","/api/stream",
    # -- admin panels / consoles --
    "/admin","/admin/login","/admin/dashboard","/admin/users","/admin/config","/admin/settings",
    "/admin/panel","/admin/api","/administrator","/manage","/management","/manager","/panel","/cp",
    "/console","/dashboard","/backend","/backoffice","/internal","/internal/admin","/internal/api",
    "/internal/console","/superuser","/superadmin","/staff","/staff/login","/control","/control-panel",
    # -- secrets / config files --
    "/.env","/.env.local","/.env.dev","/.env.prod","/.env.staging","/.env.example","/.env.backup",
    "/.env.test","/.env.production","/.env.development","/.env.vault","/.envrc","/config","/config.json",
    "/config.yml","/config.yaml","/config.js","/config.php","/config.xml","/config.ini","/configuration",
    "/settings","/settings.json","/settings.py","/app.config","/local.settings.json","/application.yml",
    "/application.properties","/application-dev.yml","/web.config","/appsettings.json",
    "/appsettings.Development.json","/secrets.json","/secrets.yml","/secrets.yaml","/credentials.json",
    "/.aws/credentials","/.aws/config","/server.properties","/database.yml","/wp-config.php",
    "/config/database.php","/database.json","/connection.json","/db.json","/db.yml","/.npmrc","/.netrc",
    "/.dockercfg","/.docker/config.json","/.kube/config","/.terraform/terraform.tfstate","/terraform.tfstate",
    "/terraform.tfstate.backup","/.pypirc","/credentials.xml","/sftp-config.json","/.vscode/settings.json",
    "/.idea/workspace.xml","/.DS_Store","/Dockerfile","/docker-compose.yml","/docker-compose.yaml",
    # -- VCS / source exposure --
    "/.git","/.git/config","/.git/HEAD","/.git/index","/.git/logs/HEAD","/.git/refs/heads/main",
    "/.git/refs/heads/master","/.gitignore","/.gitlab-ci.yml","/.github/workflows","/.svn/entries",
    "/.svn/wc.db","/.hg/hgrc","/.hg/store","/CVS/Root","/.bzr/branch-format",
    # -- debug / dev tooling --
    "/debug","/debug/pprof","/debug/pprof/heap","/debug/pprof/goroutine","/debug/vars","/debug/stack",
    "/debug/routes","/__debug__","/_debugbar","/_debugbar/open","/_profiler","/phpinfo.php","/phpinfo",
    "/info.php","/test.php","/trace","/profiler","/profiling","/dev","/development","/staging","/api/debug",
    "/api/dev","/api/test","/laravel/telescope","/telescope","/telescope/requests","/horizon",
    "/horizon/api/jobs","/__clockwork","/__clockwork/latest","/rails/info/routes","/rails/info/properties",
    "/sidekiq","/sidekiq/api","/__nextjs_original-stack-frame","/@vite/client",
    "/@vite/env","/@fs/","/@id/","/.vite/","/node_modules/.vite","/__vite_ping","/_nuxt","/__nuxt_devtools__",
    # -- health / metrics / actuator --
    "/health","/healthz","/health/live","/health/ready","/livez","/readyz","/ping","/status","/ready",
    "/alive","/version","/metrics","/metrics/json","/actuator","/actuator/health","/actuator/info",
    "/actuator/env","/actuator/configprops","/actuator/loggers","/actuator/heapdump","/actuator/threaddump",
    "/actuator/httptrace","/actuator/httpexchanges","/actuator/auditevents","/actuator/mappings",
    "/actuator/beans","/actuator/caches","/actuator/scheduledtasks","/actuator/logfile","/actuator/shutdown",
    "/actuator/gateway/routes","/manage/health","/manage/info","/manage/env","/server-status","/nginx_status",
    "/fpm-status","/stats","/api/health","/api/status","/api/metrics","/api/ping","/api/version",
    # -- api docs / schema --
    "/swagger","/swagger-ui","/swagger-ui.html","/swagger-ui/index.html","/swagger/index.html",
    "/swagger/v1/swagger.json","/swagger/v2/swagger.json","/api-docs","/api/docs","/docs","/doc",
    "/openapi.json","/openapi.yaml","/openapi/v2","/openapi/v3","/redoc","/api/redoc","/apidoc",
    "/api/swagger","/api/openapi","/v1/swagger.json","/v2/swagger.json","/v3/api-docs","/spec","/schema",
    "/graphql/voyager","/postman","/api-docs.json","/scalar","/reference","/stoplight",
    # -- file upload / storage / media --
    "/upload","/uploads","/file","/files","/media","/download","/api/upload","/api/files","/api/download",
    "/api/media","/api/attachments","/storage","/storage/app","/storage/logs","/storage/uploads",
    "/public/uploads","/filemanager","/elfinder","/ckfinder","/ckfinder/connector","/assets","/static",
    "/presigned","/api/presign","/api/s3/presign","/signed-url","/api/v1/upload","/api/v1/files",
    # -- backups / archives / dumps --
    "/backup.sql","/backup.zip","/backup.tar.gz","/dump.sql","/database.sql","/db.sql","/db.dump",
    "/site.zip","/www.zip","/app.zip","/source.zip","/www.tar.gz","/backup/","/backups/","/old/",
    "/archive/","/bak/","/export.sql","/data.sql","/full-backup.zip","/latest.sql.gz",
    # -- SSRF-prone proxy / fetch / redirect --
    "/proxy","/redirect","/fetch","/api/proxy","/api/fetch","/api/redirect","/open","/goto","/link","/out",
    "/external","/load","/api/v1/proxy","/api/v1/fetch","/url","/api/url","/render","/screenshot","/thumbnail",
    "/api/screenshot","/api/preview","/image-proxy","/api/image","/convert","/api/convert","/webhook-test",
    # -- payments / commerce --
    "/payment","/payments","/checkout","/cart","/order","/orders","/invoice","/invoices","/billing",
    "/billing/info","/billing/history","/stripe","/stripe/webhook","/paypal","/paypal/webhook",
    "/api/payment","/api/billing","/api/checkout","/api/orders","/api/v1/payment","/api/v1/billing",
    "/api/v1/checkout","/api/subscriptions","/api/v1/subscriptions","/coupons","/api/coupons","/refund",
    # -- CMS / headless (WP + modern) --
    "/wp-admin","/wp-login.php","/wp-json","/wp-json/wp/v2/users","/wp-content/uploads","/wp-config.php.bak",
    "/xmlrpc.php","/typo3/install.php","/typo3conf/LocalConfiguration.php","/umbraco/backoffice","/ghost/api",
    "/ghost/api/admin","/ghost/api/content","/strapi/admin","/admin/strapi","/directus/auth/login",
    "/directus/server/info","/nova-api","/nova-api/users","/laravel/horizon","/payload/api","/api/payload",
    "/admin/payload","/sanity","/api/sanity","/_sanity","/contentful","/api/contentful","/storyblok",
    # -- cloud metadata / IMDS --
    "/metadata","/metadata/instance","/latest/meta-data","/latest/meta-data/iam/security-credentials/",
    "/latest/user-data","/latest/api/token","/computeMetadata/v1","/computeMetadata/v1/instance",
    "/metadata/identity/oauth2/token","/opc/v1/instance",
    # -- source maps / build manifests --
    "/app.js.map","/main.js.map","/bundle.js.map","/vendor.js.map","/static/js/main.chunk.js.map",
    "/webpack-stats.json","/asset-manifest.json","/manifest.json","/package.json","/yarn.lock",
    "/package-lock.json","/pnpm-lock.yaml","/composer.json","/composer.lock","/requirements.txt","/Pipfile",
    "/Gemfile","/Gemfile.lock","/go.mod","/go.sum","/Cargo.toml","/_next/static","/_next/data",
    "/_next/image","/_buildManifest.js","/_ssgManifest.js","/.next/build-manifest.json","/build/manifest.json",
    # -- admin / infra consoles --
    "/socket.io","/sockjs-node","/sockjs","/jolokia","/jolokia/exec","/druid","/druid/index.html",
    "/solr/admin","/solr/admin/cores","/h2-console","/console/login","/phpmyadmin","/pma","/adminer",
    "/adminer.php","/pgadmin","/pgadmin4","/dbadmin","/redis-commander","/elasticsearch","/_cat/indices",
    "/_cluster/health","/mongo-express","/kibana","/app/kibana","/grafana","/grafana/api/health",
    "/prometheus","/rabbitmq","/api/queues","/consul/v1/catalog/services","/v2/keys","/traefik/api",
    # -- kubernetes / container --
    "/apis","/api/v1/namespaces","/api/v1/pods","/.well-known/terraform.json","/openapi/v2",
    # -- logs --
    "/logs","/error_log","/access_log","/debug.log","/error.log","/app.log","/laravel.log",
    "/storage/logs/laravel.log","/api/logs","/api/audit-log","/var/log","/log",
    # -- dangerous / command-ish api --
    "/api/v1/exec","/api/v1/run","/api/v1/eval","/api/v1/cmd","/api/v1/shell","/api/v1/sql","/api/v1/query",
    "/api/exec","/api/run","/api/command","/api/debug/exec","/rpc","/json-rpc","/jsonrpc","/jrpc","/soap",
    "/services","/api/rpc","/invoke","/api/invoke",
    # -- keys / certs / ssh --
    "/.htaccess","/.htpasswd","/private.key","/server.key","/id_rsa","/.ssh/id_rsa","/.ssh/authorized_keys",
    "/ssl.key","/private.pem","/cert.pem","/key.pem","/jwt_private.pem",
    # -- well-known / robots / seo --
    "/robots.txt","/sitemap.xml","/sitemap_index.xml","/crossdomain.xml","/clientaccesspolicy.xml",
    "/.well-known/security.txt","/.well-known/assetlinks.json","/.well-known/apple-app-site-association",
    "/.well-known/change-password","/.well-known/host-meta","/humans.txt","/ads.txt","/app-ads.txt",
    # -- install / setup / maintenance --
    "/install","/setup","/install.php","/setup.php","/update","/upgrade","/migrate","/cron","/jobs",
    "/queue","/tasks","/worker","/feed","/rss","/atom","/changelog","/CHANGELOG.md","/README.md",
    # -- extended: more API objects / IDOR surface --
    "/api/v2/users/1","/api/v2/user/me","/api/v3/users","/api/v1/teams","/api/v1/teams/1",
    "/api/v1/organizations/1","/api/v1/projects","/api/v1/projects/1","/api/v1/workspaces",
    "/api/v1/groups","/api/v1/groups/1","/api/v1/members","/api/v1/messages","/api/v1/messages/1",
    "/api/v1/comments","/api/v1/export","/api/v1/import","/api/v1/search","/api/v1/me/settings",
    "/api/v1/me/tokens","/api/v1/me/sessions","/api/v1/sessions","/api/v1/devices",
    "/api/v1/audit-logs","/api/v1/activity","/api/v1/notifications/settings",
    # -- extended: graphql / realtime / rpc --
    "/api/graphql/v1","/graphql/api","/v3/graphql","/admin/graphql","/graphql-explorer","/altair",
    "/grpc","/ws","/wss","/websocket","/cable","/events/stream","/stream/events","/sse",
    "/api/stream/events","/hub","/signalr","/signalr/negotiate","/mqtt",
    # -- extended: CI/CD & devops consoles --
    "/jenkins","/jenkins/script","/gitlab","/gitea","/argocd","/argo","/.circleci/config.yml",
    "/.drone.yml","/Jenkinsfile","/teamcity","/spinnaker","/tekton","/concourse","/.buildkite/pipeline.yml",
    # -- extended: cloud / storage / k8s --
    "/minio","/minio/health/live","/api/storage","/blob","/api/blob","/api/v1/nodes",
    "/api/v1/services","/api/v1/configmaps","/apis/apps/v1/deployments","/metrics/cadvisor",
    "/v1/instances","/api/aws","/api/azure","/api/gcp","/.aws/sso/cache",
    # -- extended: secrets / vault --
    "/v1/sys/health","/v1/sys/seal-status","/v1/secret","/v1/auth/token/lookup-self","/vault",
    "/vault/ui","/.vault-token","/consul/v1/kv","/api/v1/sys/health",
    # -- extended: AI / LLM / MCP --
    "/v1/images/generations","/v1/audio/speech","/v1/audio/transcriptions","/v1/fine_tuning/jobs",
    "/v1/files","/v1/assistants","/v1/threads","/api/ask","/api/vectorstore","/api/pinecone",
    "/api/weaviate","/api/qdrant","/mcp","/api/mcp","/.well-known/mcp.json","/sse/mcp",
    # -- extended: headless CMS / framework routes --
    "/api/cms","/wp-json/wp/v2/posts","/wp-json/jwt-auth/v1/token","/wp-json/wc/v3",
    "/api/collections","/api/globals","/api/preview","/api/draft","/api/revalidate","/api/og",
    "/api/cron","/api/webhook","/api/inngest","/x-api","/api/sitemap",
    # -- extended: auth / SSO / IdP --
    "/oauth/revoke","/oauth/introspect","/.well-known/webfinger","/login/callback","/auth/google",
    "/auth/github","/auth/microsoft","/auth/apple","/saml2/idp/metadata","/simplesaml","/adfs/ls",
    "/cas/login","/realms/master","/auth/realms/master","/auth/admin",
    # -- extended: payments / wallet --
    "/api/v1/wallet","/wallet","/api/payout","/payouts","/api/v1/cards","/api/charge","/api/refunds",
    "/webhooks/stripe","/api/plaid","/plaid/webhook","/api/square","/api/adyen",
    # -- extended: SSRF / render / preview --
    "/api/pdf","/api/html2pdf","/api/render-pdf","/api/export/pdf","/oembed","/api/oembed",
    "/api/unfurl","/api/link-preview","/api/proxy/image",
    # -- extended: backups / data dumps --
    "/.env.save","/config.php.bak","/web.config.bak","/backup.json","/export.json","/users.json",
    "/accounts.csv","/export.csv","/data.json","/db-backup.sql","/sql.gz","/.env.bak",
    # -- extended: dev / debug / build artifacts --
    "/_ignition/health-check","/_ignition/execute-solution","/server-info","/.vite/manifest.json",
    "/assets/manifest.json","/coverage","/storybook","/storybook-static","/wp-json/wp/v2/plugins",
    # -- extended: observability / analytics --
    "/v1/traces","/v1/metrics","/v1/logs","/otlp","/api/sentry","/api/errors","/api/events/track",
    "/collect","/api/analytics/track","/matomo.php","/piwik.php",
    # -- extended: misc modern well-known / PWA --
    "/.well-known/nodeinfo","/nodeinfo/2.0","/.well-known/matrix/client","/.well-known/caldav",
    "/.well-known/carddav","/manifest.webmanifest","/service-worker.js","/sw.js","/browserconfig.xml",
    "/opensearch.xml",
]
COMMON_PATHS = list(dict.fromkeys(COMMON_PATHS))  # order-preserving dedupe

# ══════════════════════════════════════════════════════════════════
#  STDLIB HTTP  (no requests dependency)
# ══════════════════════════════════════════════════════════════════
_SSL = ssl.create_default_context()
_SSL.check_hostname = False
_SSL.verify_mode = ssl.CERT_NONE


class Resp:
    __slots__ = ("status_code", "content", "headers", "url")
    def __init__(self, status, content, headers, url):
        self.status_code, self.content, self.headers, self.url = status, content, headers, url
    @property
    def text(self):
        return self.content.decode("utf-8", "ignore")
    def json(self):
        return json.loads(self.text)


def http_get(url, headers=None, timeout=20):
    h = {"User-Agent": USER_AGENT, "Accept-Encoding": "identity"}
    if headers:
        h.update(headers)
    req = urllib.request.Request(url, headers=h)
    try:
        r = urllib.request.urlopen(req, timeout=timeout, context=_SSL)
        return Resp(r.status, r.read(), r.headers, r.geturl())
    except urllib.error.HTTPError as e:         # 4xx/5xx still carry a body + code
        try:
            body = e.read()
        except Exception:
            body = b""
        return Resp(e.code, body, e.headers, url)


def _retry(fn, *a, retries=2, **kw):
    for i in range(retries):
        try:
            return fn(*a, **kw)
        except Exception:
            if i == retries - 1:
                raise
            time.sleep(0.3)
    return None


# ══════════════════════════════════════════════════════════════════
#  ENGINE
# ══════════════════════════════════════════════════════════════════
class Endpoint:
    __slots__ = ("path", "params", "full_url", "source")
    def __init__(self, path, params=None, full_url="", source=""):
        self.path, self.params, self.full_url, self.source = path, params or {}, full_url, source
    @property
    def full_path(self):
        return f"{self.path}?{urlencode(self.params, doseq=True)}" if self.params else self.path
    @property
    def param_keys(self):
        return sorted(self.params.keys())
    def dedup_key(self):
        # Match the browser extension: dedup on the FULL url (path + full query,
        # values included), not path+param-names. So /p/p.aspx?key=A and
        # /p/p.aspx?key=B stay as two endpoints instead of collapsing to one.
        # The bare root "/" is already dropped in parse_endpoint_from_url().
        return self.full_path


@dataclass
class ScanConfig:
    sources: list = field(default_factory=list)
    do_livecheck: bool = True
    do_fuzz: bool = False
    check_all: bool = False
    max_check: int = 1500
    workers: int = 60
    timeout: int = 7
    wayback_limit: int = 15000
    only_200_archive: bool = False
    wordlist: list = field(default_factory=list)


def clean_domain(raw):
    raw = (raw or "").strip()
    if "://" in raw:
        raw = urlparse(raw).netloc or raw
    elif raw.startswith("//"):
        raw = raw[2:]
    return raw.split("/")[0].split(":")[0].lower().strip()


def is_valid_path(path):
    if not path or not path.startswith("/") or path == "/":
        return False
    first = path.lstrip("/").split("/")[0]
    if "." in first and not first.startswith("."):
        return False
    return len(path.rstrip("/")) >= 2


def is_subdomain_match(url, target):
    try:
        if "://" in url:
            netloc = urlparse(url).netloc
        elif url.startswith("//"):
            netloc = url[2:].split("/")[0]
        else:
            netloc = url.split("/")[0]
        netloc = netloc.split(":")[0].lower()
        target = target.lower()
        return netloc == target or netloc.endswith("." + target)
    except Exception:
        return False


def parse_endpoint_from_url(raw_url, target, source=""):
    if not raw_url:
        return None
    try:
        raw_url = raw_url.strip()
        if not is_subdomain_match(raw_url, target):
            return None
        if "://" in raw_url:
            parsed = urlparse(raw_url)
        elif raw_url.startswith("//"):
            parsed = urlparse("https:" + raw_url)
        else:
            parsed = urlparse("https://" + target + "/" + raw_url.lstrip("/"))
        path = parsed.path or "/"
        if len(path) > 1:
            path = path.rstrip("/")
        params = parse_qs(parsed.query, keep_blank_values=False)
        if path == "/" and not params:
            return None
        if path != "/" and not is_valid_path(path):
            return None
        return Endpoint(path, params, raw_url, source)
    except Exception:
        return None


def deduplicate(endpoints):
    seen = {}
    for ep in endpoints:
        k = ep.dedup_key()
        if k not in seen or len(str(ep.params)) > len(str(seen[k].params)):
            seen[k] = ep
    return list(seen.values())


# ── sources ──
# Per-source diagnostic notes (sid -> short reason), shown in the harvest log so an
# empty source explains itself (e.g. VirusTotal 403) instead of looking broken.
SOURCE_NOTES = {}

# VirusTotal key rotation: each scan starts on a different key so the free-tier daily
# quota (per key) is spread across keys instead of draining the first one every time.
_VT_ROT = [0]


def _vt_keys():
    keys = list(API_KEYS.get("virustotal", []) or [])
    if len(keys) > 1:
        off = _VT_ROT[0] % len(keys)
        keys = keys[off:] + keys[:off]
        _VT_ROT[0] = (_VT_ROT[0] + 1) % len(keys)
    return keys


def src_wayback(domain, cfg):
    out = []
    base = (f"https://web.archive.org/cdx/search/cdx?url={domain}/*"
            f"&output=json&fl=original&collapse=urlkey&limit={cfg.wayback_limit}")
    if cfg.only_200_archive:
        base += "&filter=statuscode:200"
    try:
        r = _retry(http_get, base, timeout=60)
        if r and r.status_code == 200:
            for item in r.json()[1:]:
                raw = item[0] if isinstance(item, list) else item
                ep = parse_endpoint_from_url(raw, domain, "Wayback Machine")
                if ep:
                    out.append(ep)
    except Exception:
        pass
    return out


def src_wayback_params(domain, cfg):
    out = []
    url = (f"https://web.archive.org/cdx/search/cdx?url={domain}/*%3F*"
           f"&output=json&fl=original&collapse=urlkey&limit={min(cfg.wayback_limit, 8000)}")
    try:
        r = _retry(http_get, url, timeout=60)
        if r and r.status_code == 200:
            for item in r.json()[1:]:
                raw = item[0] if isinstance(item, list) else item
                ep = parse_endpoint_from_url(raw, domain, "Wayback (params)")
                if ep and ep.params:
                    out.append(ep)
    except Exception:
        pass
    return out


def src_commoncrawl(domain, cfg):
    out = []
    for idx in ("CC-MAIN-2025-05-index", "CC-MAIN-2024-51-index", "CC-MAIN-2024-10-index"):
        try:
            r = http_get(f"http://index.commoncrawl.org/{idx}?url={domain}/*&output=json&limit=2000", timeout=40)
            if r.status_code != 200:
                continue
            for line in r.text.splitlines():
                if not line:
                    continue
                try:
                    ep = parse_endpoint_from_url(json.loads(line).get("url", ""), domain, "CommonCrawl")
                    if ep:
                        out.append(ep)
                except Exception:
                    continue
            if out:
                break
        except Exception:
            continue
    return out


def src_otx(domain, cfg):
    out = []
    key = API_KEYS.get("otx")
    if not key:
        return out
    try:
        for page in range(1, 11):
            r = _retry(http_get, f"https://otx.alienvault.com/api/v1/indicators/hostname/{domain}/url_list?limit=200&page={page}",
                       headers={"X-OTX-API-KEY": key}, timeout=15)
            if not r or r.status_code != 200:
                break
            items = r.json().get("url_list", [])
            if not items:
                break
            for it in items:
                ep = parse_endpoint_from_url(it.get("url", ""), domain, "AlienVault OTX")
                if ep:
                    out.append(ep)
            time.sleep(0.25)
    except Exception:
        pass
    return out


def src_vt(domain, cfg):
    """VirusTotal-observed URLs for the host.

    Two feeds, tried in order:
      1. API v3  /domains/{d}/relationships/urls  — richer, but the urls relationship
         is a PREMIUM privilege; free keys get HTTP 403 here.
      2. API v2  /vtapi/v2/domain/report          — detected_urls + undetected_urls.
         This one WORKS on free/public keys and is what returns data for most hosts.
    We paginate v3 when a privileged key is present, otherwise fall straight back to v2
    (same behavior as the original v6 CLI). Only if BOTH feeds yield nothing on every
    key do we leave a SOURCE_NOTES entry explaining the empty result.
    """
    SOURCE_NOTES.pop("virustotal", None)
    out = []
    last_status = None
    keys = _vt_keys()           # rotated per scan to spread free-tier quota

    # ── Feed 1: API v3 relationship (premium) ──
    for key in keys:
        h = {"x-apikey": key}
        url = f"https://www.virustotal.com/api/v3/domains/{domain}/relationships/urls?limit=40"
        pages = 0
        try:
            while url and len(out) < 800 and pages < 25:
                r = http_get(url, headers=h, timeout=15)
                last_status = r.status_code
                if r.status_code != 200:          # 401/403 (free key) or other → try v2
                    break
                data = r.json()
                for it in data.get("data", []):
                    attrs = it.get("attributes") or {}
                    ctx = it.get("context_attributes") or {}
                    raw = attrs.get("url") or ctx.get("url") or ""
                    ep = parse_endpoint_from_url(raw, domain, "VirusTotal")
                    if ep:
                        out.append(ep)
                url = (data.get("links") or {}).get("next")
                pages += 1
                if url:
                    time.sleep(0.4)
            if out:
                return out
        except Exception:
            continue

    # ── Feed 2: API v2 domain report (works on public keys) ──
    for key in keys:
        try:
            r = http_get(f"https://www.virustotal.com/vtapi/v2/domain/report?apikey={key}&domain={domain}", timeout=15)
            last_status = r.status_code
            if r.status_code != 200:
                continue
            data = r.json()
            if data.get("response_code") != 1:
                continue
            for item in (data.get("detected_urls", []) or []) + (data.get("undetected_urls", []) or []):
                if isinstance(item, dict):
                    raw = item.get("url", "")
                elif isinstance(item, (list, tuple)) and item:
                    raw = item[0]
                else:
                    raw = ""
                ep = parse_endpoint_from_url(raw, domain, "VirusTotal")
                if ep:
                    out.append(ep)
            if out:
                return out
        except Exception:
            continue

    if not out and last_status not in (200, None):
        SOURCE_NOTES["virustotal"] = f"no URLs (HTTP {last_status})"
    return out


def src_urlscan(domain, cfg):
    out = []
    key = API_KEYS.get("urlscan")
    try:
        h = {"API-Key": key} if key else {}
        r = _retry(http_get, f"https://urlscan.io/api/v1/search/?q=page.domain:{domain}&size=1000", headers=h, timeout=25)
        if r and r.status_code == 200:
            for res in r.json().get("results", []):
                raw = res.get("task", {}).get("url") or res.get("page", {}).get("url")
                ep = parse_endpoint_from_url(raw, domain, "URLScan.io")
                if ep:
                    out.append(ep)
    except Exception:
        pass
    return out


def src_github(domain, cfg):
    out = []
    key = API_KEYS.get("github")
    if not key:
        return out
    try:
        h = {"Authorization": f"token {key}", "Accept": "application/vnd.github.v3+json"}
        r = _retry(http_get, f'https://api.github.com/search/code?q="{domain}" in:file&per_page=30', headers=h, timeout=15)
        if not r or r.status_code != 200:
            return out
        pat = re.compile(r'(?:"|\'|`)(/[a-zA-Z0-9_\-/\.]+)(?:"|\'|`)')
        for item in r.json().get("items", [])[:10]:
            try:
                fr = http_get(item.get("url", ""), headers=h, timeout=10)
                if fr.status_code != 200:
                    continue
                content = base64.b64decode(fr.json().get("content", "")).decode("utf-8", "ignore")
                for m in pat.findall(content):
                    if is_valid_path(m):
                        out.append(Endpoint(m, source="GitHub"))
                time.sleep(0.4)
            except Exception:
                continue
    except Exception:
        pass
    return out


def src_hackertarget(domain, cfg):
    out = []
    try:
        r = http_get(f"https://api.hackertarget.com/pagelinks/?q={domain}", timeout=20)
        if r.status_code == 200 and "API count exceeded" not in r.text:
            for line in r.text.splitlines():
                line = line.strip()
                if line and domain in line:
                    ep = parse_endpoint_from_url(line, domain, "HackerTarget")
                    if ep:
                        out.append(ep)
    except Exception:
        pass
    return out


def src_sitemap(domain, cfg):
    out = []
    for proto in ("https", "http"):
        for path in ("/sitemap.xml", "/sitemap_index.xml", "/sitemap.json"):
            try:
                r = http_get(f"{proto}://{domain}{path}", timeout=10)
                if r.status_code == 200 and "<url" in r.text:
                    for raw in re.findall(r"<loc>(.*?)</loc>", r.text, re.I):
                        ep = parse_endpoint_from_url(raw.strip(), domain, "Sitemap.xml")
                        if ep:
                            out.append(ep)
                    if out:
                        return out
            except Exception:
                pass
    return out


def src_robots(domain, cfg):
    out = []
    try:
        r = http_get(f"https://{domain}/robots.txt", timeout=10)
        if r.status_code == 200:
            for line in r.text.splitlines():
                parts = line.strip().split(":", 1)
                if len(parts) == 2 and parts[0].strip().lower() in ("disallow", "allow", "sitemap"):
                    val = parts[1].strip()
                    if val.startswith("/"):
                        ep = Endpoint(val.split("?")[0], source="robots.txt")
                        if is_valid_path(ep.path):
                            out.append(ep)
    except Exception:
        pass
    return out


def src_jsfiles(domain, cfg):
    out = []
    try:
        r = http_get(f"https://{domain}", timeout=12)
        if r.status_code != 200:
            return out
        js_urls = re.findall(r'src=["\']([^"\']*\.js[^"\']*)["\']', r.text)
        path_re = re.compile(r'["\`\'](\/[a-zA-Z0-9_\-\/\.]+(?:\?[a-zA-Z0-9_\-=&%]+)?)["\`\']')
        for js in js_urls[:25]:
            try:
                if js.startswith("//"):
                    js = "https:" + js
                elif js.startswith("/"):
                    js = f"https://{domain}{js}"
                elif not js.startswith("http"):
                    js = f"https://{domain}/{js}"
                jr = http_get(js, timeout=10)
                if jr.status_code == 200:
                    for m in path_re.findall(jr.text):
                        ep = parse_endpoint_from_url(m if "://" in m else f"https://{domain}{m}", domain, "JS File")
                        if ep:
                            out.append(ep)
            except Exception:
                continue
    except Exception:
        pass
    return out


def src_openbugbounty(domain, cfg):
    out = []
    try:
        r = http_get(f"https://www.openbugbounty.org/api/1/search/?domain={domain}", timeout=15)
        if r.status_code == 200:
            for e in r.json().get("results", []):
                ep = parse_endpoint_from_url(e.get("url", ""), domain, "OpenBugBounty")
                if ep:
                    out.append(ep)
    except Exception:
        pass
    return out


SOURCES = {
    "wayback":        ("Wayback Machine",    src_wayback),
    "wayback_params": ("Wayback (params)",   src_wayback_params),
    "commoncrawl":    ("CommonCrawl",        src_commoncrawl),
    "otx":            ("AlienVault OTX",      src_otx),
    "virustotal":     ("VirusTotal",         src_vt),
    "urlscan":        ("URLScan.io",         src_urlscan),
    "github":         ("GitHub Code Search", src_github),
    "hackertarget":   ("HackerTarget",       src_hackertarget),
    "sitemap":        ("Sitemap.xml",        src_sitemap),
    "robots":         ("robots.txt",         src_robots),
    "jsfiles":        ("JS File Mining",     src_jsfiles),
    "openbugbounty":  ("OpenBugBounty",      src_openbugbounty),
}
NEEDS_KEY = {"virustotal", "otx", "github"}


def check_live(full_path, domain, timeout, source="", cancel=None):
    res = {"path": full_path, "domain": domain, "source": source, "status": None,
           "length": 0, "title": "", "content_type": "", "redirect": ""}
    # short-circuit queued work the instant a stop is requested — no network call
    if cancel is not None and cancel.is_set():
        return res
    url = f"https://{domain}{full_path}"
    try:
        r = http_get(url, timeout=timeout)
        res["status"] = r.status_code
        res["length"] = len(r.content)
        try:
            res["content_type"] = (r.headers.get("Content-Type", "") or "").split(";")[0]
        except Exception:
            pass
        if r.url and r.url != url:
            res["redirect"] = r.url
        try:
            m = re.search(r"<title>(.*?)</title>", r.text, re.I | re.S)
            if m:
                res["title"] = m.group(1).strip()[:120]
        except Exception:
            pass
    except (socket.timeout, TimeoutError):
        res["status"] = "TIMEOUT"
    except urllib.error.URLError:
        res["status"] = "CONN_ERR"
    except Exception:
        res["status"] = "ERR"
    return res


def _drain(ex):
    """Stop an executor without waiting for its queued tasks. cancel_futures drops
    everything not yet started (Py3.9+); the few already-running requests finish on
    their own daemon threads, so Stop returns in ~one request timeout, not minutes."""
    try:
        ex.shutdown(wait=False, cancel_futures=True)
    except TypeError:  # Python < 3.9
        ex.shutdown(wait=False)


class Scanner:
    def __init__(self, emit, cancel):
        self.emit, self.cancel = emit, cancel

    def run(self, domain, cfg):
        domain = clean_domain(domain)
        if not domain:
            return
        self.emit("target_start", {"domain": domain})
        active = [(sid, SOURCES[sid]) for sid in cfg.sources if sid in SOURCES]
        all_raw = []
        if active:
            self.emit("phase", {"name": "harvest", "domain": domain, "total_sources": len(active)})
            ex = ThreadPoolExecutor(max_workers=min(12, len(active)))
            try:
                futs = {ex.submit(fn, domain, cfg): (sid, label) for sid, (label, fn) in active}
                for fut in as_completed(futs):
                    if self.cancel.is_set():
                        break
                    sid, label = futs[fut]
                    try:
                        eps = fut.result()
                    except Exception:
                        eps = []
                    all_raw.extend(eps)
                    self.emit("source_done", {"domain": domain, "source": label,
                                              "count": len(eps), "note": SOURCE_NOTES.get(sid)})
            finally:
                _drain(ex)
        deduped = deduplicate(all_raw)
        for ep in deduped:
            self.emit("harvested", {"domain": domain, "path": ep.path, "full_path": ep.full_path,
                                    "params": list(ep.params.keys()), "source": ep.source})
        self.emit("harvest_done", {"domain": domain, "unique": len(deduped),
                                   "with_params": sum(1 for e in deduped if e.params)})
        if cfg.do_livecheck and deduped and not self.cancel.is_set():
            self._live(domain, deduped, cfg)
        if cfg.do_fuzz and not self.cancel.is_set():
            self._fuzz(domain, cfg)
        self.emit("target_done", {"domain": domain})

    def _live(self, domain, deduped, cfg):
        prio_kw = ["/api","/graphql","/admin","/login","/auth","/config","/swagger","/v1","/v2",
                   "/token","/user","/upload","/secret","/key","/debug","/internal","/backup"]
        prio = [e for e in deduped if any(k in e.path.lower() for k in prio_kw)]
        other = [e for e in deduped if e not in prio]
        ordered = prio + other
        targets = ordered if cfg.check_all else ordered[:cfg.max_check]
        self.emit("phase", {"name": "livecheck", "domain": domain, "total": len(targets)})
        done = [0]
        lock = threading.Lock()
        ex = ThreadPoolExecutor(max_workers=cfg.workers)
        try:
            futs = {ex.submit(check_live, e.full_path, domain, cfg.timeout, e.source, self.cancel): e
                    for e in targets}
            for fut in as_completed(futs):
                if self.cancel.is_set():
                    break
                ep = futs[fut]
                try:
                    res = fut.result()
                except Exception:
                    continue
                with lock:
                    done[0] += 1
                    n = done[0]
                res.update({"params": list(ep.params.keys()), "kind": "archive", "done": n, "total": len(targets)})
                if isinstance(res["status"], int):
                    self.emit("live", res)
                else:
                    self.emit("progress", {"kind": "archive", "done": n, "total": len(targets)})
        finally:
            _drain(ex)

    def _fuzz(self, domain, cfg):
        paths = cfg.wordlist or []
        if not paths:
            return
        self.emit("phase", {"name": "fuzz", "domain": domain, "total": len(paths)})
        done = [0]
        lock = threading.Lock()
        ex = ThreadPoolExecutor(max_workers=min(cfg.workers, 40))
        try:
            futs = {ex.submit(check_live, p, domain, cfg.timeout, "Active Fuzz", self.cancel): p
                    for p in paths}
            for fut in as_completed(futs):
                if self.cancel.is_set():
                    break
                try:
                    res = fut.result()
                except Exception:
                    continue
                with lock:
                    done[0] += 1
                    n = done[0]
                res.update({"params": [], "kind": "fuzz", "done": n, "total": len(paths)})
                if isinstance(res["status"], int) and res["status"] != 404:
                    self.emit("live", res)
                else:
                    self.emit("progress", {"kind": "fuzz", "done": n, "total": len(paths)})
        finally:
            _drain(ex)


def run_scan(targets, cfg, emit, cancel):
    emit("scan_start", {"targets": targets})
    sc = Scanner(emit, cancel)
    for t in targets:
        if cancel.is_set():
            break
        try:
            sc.run(t, cfg)
        except Exception as e:
            emit("error", {"message": f"{t}: {e}"})
    emit("scan_done", {"cancelled": cancel.is_set()})


# ══════════════════════════════════════════════════════════════════
#  GUI  (Tkinter)
# ══════════════════════════════════════════════════════════════════
BG      = "#090d15"
PANEL   = "#0d1420"
CARD    = "#131c2b"
CARD2   = "#0b1320"
LINE    = "#202d42"
TXT     = "#e6edf7"
MUTED   = "#7488a6"
FAINT   = "#44546e"
CYAN    = "#2ee6d6"
VIOLET  = "#9b8cff"
GREEN   = "#46e08a"
BLUE    = "#4aa8ff"
AMBER   = "#ffb347"
RED     = "#ff5c6c"
MONO    = ("Consolas", 10)
UI      = ("Segoe UI", 10)
UIB     = ("Segoe UI", 10, "bold")


class App:
    def __init__(self, root):
        self.root = root
        root.title("EndpointsHunter Tess3ract_X — Archive Recon")
        root.geometry("1300x820")
        root.minsize(880, 480)
        root.configure(bg=BG)
        self.active_tab = "scan"

        self.q = queue.Queue()
        self.cancel = threading.Event()
        self.worker = None
        self.rows = {}        # key -> record
        self.order = []
        self.harvested = 0
        self.dirty = False
        self.src_vars = {}
        self.status_vars = {}
        self.sort_col = None
        self.sort_rev = False

        self._style()
        self._build()
        self.root.after(120, self._pump)
        self.root.protocol("WM_DELETE_WINDOW", self._on_close)

    # ── ttk dark style ──
    def _style(self):
        s = ttk.Style()
        try:
            s.theme_use("clam")
        except Exception:
            pass
        s.configure("Treeview", background=PANEL, fieldbackground=PANEL, foreground=TXT,
                    rowheight=26, borderwidth=0, font=MONO)
        s.configure("Treeview.Heading", background=CARD, foreground=MUTED, relief="flat",
                    padding=(8, 7), font=("Segoe UI", 9, "bold"))
        s.map("Treeview.Heading", background=[("active", LINE)], foreground=[("active", CYAN)])
        s.map("Treeview", background=[("selected", "#1d3a55")], foreground=[("selected", TXT)])
        s.configure("H.Horizontal.TProgressbar", troughcolor="#0a121e", background=CYAN,
                    bordercolor=BG, lightcolor=CYAN, darkcolor=CYAN, thickness=9)
        for nm in ("Side.Vertical.TScrollbar", "Vertical.TScrollbar", "Horizontal.TScrollbar"):
            s.configure(nm, background=CARD, troughcolor=BG, bordercolor=BG,
                        arrowcolor=MUTED, relief="flat")
            s.map(nm, background=[("active", LINE)])
        s.configure("TPanedwindow", background=LINE)
        s.configure("Sash", sashthickness=8, gripcount=0, background=LINE)

    # ── helpers ──
    def _card(self, parent, title, accent=CYAN):
        wrap = tk.Frame(parent, bg=CARD, highlightbackground=LINE, highlightthickness=1)
        if title:
            h = tk.Frame(wrap, bg=CARD); h.pack(fill="x", padx=12, pady=(10, 4))
            tk.Frame(h, bg=accent, width=3, height=12).pack(side="left", padx=(0, 8))
            tk.Label(h, text=title.upper(), bg=CARD, fg=MUTED, font=("Segoe UI", 9, "bold"),
                     anchor="w").pack(side="left")
        return wrap

    def _chk(self, parent, text, var, **kw):
        return tk.Checkbutton(parent, text=text, variable=var, bg=CARD, fg=TXT, font=UI,
                              selectcolor=PANEL, activebackground=CARD, activeforeground=CYAN,
                              highlightthickness=0, bd=0, anchor="w", **kw)

    def _btn(self, parent, text, cmd, fg=TXT, bg=CARD, **kw):
        return tk.Button(parent, text=text, command=cmd, bg=bg, fg=fg, font=UI, relief="flat",
                         activebackground=LINE, activeforeground=CYAN, cursor="hand2",
                         bd=0, padx=10, pady=5, **kw)

    def _tip(self, widget, text):
        state = {"win": None}

        def show(_e):
            if state["win"] or not text:
                return
            x = widget.winfo_rootx() + 10
            y = widget.winfo_rooty() + widget.winfo_height() + 4
            w = tk.Toplevel(widget)
            w.wm_overrideredirect(True)
            w.wm_geometry("+%d+%d" % (x, y))
            tk.Label(w, text=text, bg="#1b2638", fg=TXT, font=("Segoe UI", 8),
                     bd=0, padx=8, pady=4).pack()
            state["win"] = w

        def hide(_e):
            if state["win"]:
                state["win"].destroy()
                state["win"] = None
        widget.bind("<Enter>", show, add="+")
        widget.bind("<Leave>", hide, add="+")

    @staticmethod
    def _parse_kb(s):
        """Parse the 'hide KB' box into a list of float KB values. Accepts commas,
        spaces, and an optional 'kb'/'k' suffix, e.g. '47.3, 5.5 kb  200k'."""
        out = []
        for tok in re.split(r"[,\s]+", (s or "").strip()):
            if not tok:
                continue
            tok = tok.lower().replace("kb", "").replace("k", "")
            try:
                out.append(float(tok))
            except ValueError:
                pass
        return out

    def _hide_sel_size(self):
        """Context-menu action: add the selected rows' sizes to the 'hide KB' box."""
        kbs = []
        for iid in self.tree.selection():
            r = self._row_rec.get(iid)
            if r and isinstance(r.get("length"), int):
                kbs.append("%.1f" % (r["length"] / 1024.0))
        if not kbs:
            return
        cur = self.hide_kb.get().strip()
        have = set(re.split(r"[,\s]+", cur)) if cur else set()
        add = [k for k in dict.fromkeys(kbs) if k not in have]
        if add:
            self.hide_kb.delete(0, "end")
            self.hide_kb.insert(0, (cur + ", " if cur else "") + ", ".join(add))
            self._mark_dirty()

    # ── layout ──
    def _build(self):
        # ───────────── header ─────────────
        hdr = tk.Frame(self.root, bg=PANEL, height=60); hdr.pack(fill="x", side="top")
        hdr.pack_propagate(False)
        badge = tk.Label(hdr, text="⌁", bg=PANEL, fg=CYAN, font=("Segoe UI", 24, "bold"))
        badge.pack(side="left", padx=(18, 10))
        tf = tk.Frame(hdr, bg=PANEL); tf.pack(side="left", pady=10)
        tk.Label(tf, text="EndpointsHunter Tess3ract_X", bg=PANEL, fg=TXT,
                 font=("Segoe UI", 16, "bold")).pack(anchor="w")
        tk.Label(tf, text="archive-sourced endpoint recon  ·  desktop edition", bg=PANEL,
                 fg=MUTED, font=("Segoe UI", 8)).pack(anchor="w")
        chips = tk.Frame(hdr, bg=PANEL); chips.pack(side="right", padx=16)
        tk.Label(chips, text="API KEYS", bg=PANEL, fg=FAINT,
                 font=("Segoe UI", 7, "bold")).pack(side="left", padx=(0, 8))
        for name, present in KEY_STATUS.items():
            tk.Label(chips, text=("● " if present else "○ ") + name, bg=PANEL,
                     fg=GREEN if present else FAINT, font=("Consolas", 8, "bold"),
                     padx=5).pack(side="left", padx=2)
        tk.Frame(self.root, bg=CYAN, height=2).pack(fill="x", side="top")

        # horizontal split: drag the sash to resize controls vs results
        body = tk.PanedWindow(self.root, orient="horizontal", bg=LINE, bd=0,
                              sashwidth=8, sashpad=0, sashrelief="flat",
                              showhandle=False, opaqueresize=True)
        body.pack(fill="both", expand=True, padx=12, pady=12)
        self.body_pane = body

        # ───────────── LEFT control column (draggable width) ─────────────
        left = tk.Frame(body, bg=BG); left.pack_propagate(False)
        body.add(left, minsize=250, width=352, stretch="never", padx=0, pady=0)

        # segmented tab switch
        seg = tk.Frame(left, bg=CARD2, highlightbackground=LINE, highlightthickness=1)
        seg.pack(fill="x")
        self.tab_btns = {}
        for key, label in (("scan", "◆  Scan"), ("adv", "⚙  Advanced")):
            b = tk.Button(seg, text=label, bd=0, relief="flat", cursor="hand2",
                          font=("Segoe UI", 11, "bold"), pady=11,
                          command=lambda k=key: self._show_tab(k))
            b.pack(side="left", fill="x", expand=True, padx=3, pady=3)
            self.tab_btns[key] = b

        # pinned action bar — packed to the BOTTOM before the scroll area, so the
        # Launch / Stop buttons are NEVER clipped no matter how small the window gets.
        action = tk.Frame(left, bg=BG); action.pack(side="bottom", fill="x", pady=(10, 0))
        rr = tk.Frame(action, bg=BG); rr.pack(fill="x")
        self.run_btn = tk.Button(rr, text="▶  Launch scan", command=self.start, bg=CYAN,
                                 fg="#041014", font=UIB, relief="flat",
                                 activebackground="#18b9ab", cursor="hand2", bd=0, pady=10)
        self.run_btn.pack(side="left", fill="x", expand=True)
        self.stop_btn = tk.Button(rr, text="■ Stop", command=self.stop, bg="#1c1014", fg=RED,
                                  font=UIB, relief="flat", activebackground="#2a141a",
                                  cursor="hand2", bd=0, padx=16, pady=10, state="disabled")
        self.stop_btn.pack(side="left", padx=(8, 0))
        tk.Label(action, text="⚠  authorized targets only — scan assets you may test",
                 bg=BG, fg=FAINT, font=("Segoe UI", 8)).pack(pady=(7, 0))

        # scrollable middle — everything here can scroll, so no control is ever lost
        sb = ttk.Scrollbar(left, orient="vertical", style="Side.Vertical.TScrollbar")
        canvas = tk.Canvas(left, bg=BG, highlightthickness=0, bd=0)
        sb.configure(command=canvas.yview); canvas.configure(yscrollcommand=sb.set)
        sb.pack(side="right", fill="y"); canvas.pack(side="left", fill="both", expand=True)
        inner = tk.Frame(canvas, bg=BG)
        win = canvas.create_window((0, 0), window=inner, anchor="nw")
        inner.bind("<Configure>", lambda e: canvas.configure(scrollregion=canvas.bbox("all")))
        canvas.bind("<Configure>", lambda e: canvas.itemconfig(win, width=e.width))

        def _wheel(e):
            d = -1 * (e.delta // 120) if getattr(e, "delta", 0) else (1 if getattr(e, "num", 0) == 5 else -1)
            canvas.yview_scroll(d, "units")
        canvas.bind("<Enter>", lambda e: (canvas.bind_all("<MouseWheel>", _wheel),
                                          canvas.bind_all("<Button-4>", _wheel),
                                          canvas.bind_all("<Button-5>", _wheel)))
        canvas.bind("<Leave>", lambda e: (canvas.unbind_all("<MouseWheel>"),
                                          canvas.unbind_all("<Button-4>"),
                                          canvas.unbind_all("<Button-5>")))

        # ── tab pages (only one packed at a time) ──
        self.pages = {}
        scan = tk.Frame(inner, bg=BG); self.pages["scan"] = scan
        adv = tk.Frame(inner, bg=BG);  self.pages["adv"] = adv

        # Scan ▸ targets
        tgt = self._card(scan, "Targets", CYAN); tgt.pack(fill="x", pady=(0, 10))
        tk.Label(tgt, text="one domain / subdomain per line", bg=CARD, fg=MUTED,
                 font=("Segoe UI", 8)).pack(anchor="w", padx=12)
        self.targets = tk.Text(tgt, height=5, bg=CARD2, fg=TXT, insertbackground=CYAN,
                               font=MONO, relief="flat", highlightbackground=LINE,
                               highlightthickness=1)
        self.targets.pack(fill="x", padx=12, pady=(4, 12))

        # Scan ▸ archive sources
        scard = self._card(scan, "Archive sources", VIOLET); scard.pack(fill="x", pady=(0, 10))
        bar = tk.Frame(scard, bg=CARD); bar.pack(fill="x", padx=10)
        self._btn(bar, "all", lambda: self._set_all_sources(True)).pack(side="left")
        self._btn(bar, "none", lambda: self._set_all_sources(False)).pack(side="left", padx=4)
        grid = tk.Frame(scard, bg=CARD); grid.pack(fill="x", padx=8, pady=(6, 4))
        grid.columnconfigure(0, weight=1); grid.columnconfigure(1, weight=1)
        for i, (sid, (label, _fn)) in enumerate(SOURCES.items()):
            var = tk.BooleanVar(value=True); self.src_vars[sid] = var
            nokey = sid in NEEDS_KEY and not KEY_STATUS.get(sid)
            self._chk(grid, label + ("  ⚿" if nokey else ""), var).grid(
                row=i // 2, column=i % 2, sticky="w", padx=4, pady=1)
        tk.Label(scard, text="⚿  needs an API key — others work key-free", bg=CARD, fg=FAINT,
                 font=("Segoe UI", 8)).pack(anchor="w", padx=12, pady=(2, 8))

        # Scan ▸ behaviour
        beh = self._card(scan, "Scan behaviour", BLUE); beh.pack(fill="x", pady=(0, 10))
        self.v_live = tk.BooleanVar(value=True)
        self.v_all = tk.BooleanVar(value=False)
        self.v_fuzz = tk.BooleanVar(value=False)
        self.v_200 = tk.BooleanVar(value=False)
        self._chk(beh, "Live-check harvested endpoints", self.v_live).pack(anchor="w", padx=10)
        self._chk(beh, "Live-check ALL (ignore cap)", self.v_all).pack(anchor="w", padx=10)
        self._chk(beh, "Active fuzzing  (%d paths)" % len(COMMON_PATHS), self.v_fuzz).pack(anchor="w", padx=10)
        self._chk(beh, "Wayback: only HTTP 200", self.v_200).pack(anchor="w", padx=10, pady=(0, 8))

        # Advanced ▸ performance
        perf = self._card(adv, "Performance", AMBER); perf.pack(fill="x", pady=(0, 10))
        self.e_workers = self._spin(perf, "Concurrency", 5, 300, 60)
        self.e_timeout = self._spin(perf, "Timeout (s)", 2, 30, 7)
        self.e_cap = self._spin(perf, "Live-check cap", 100, 50000, 1500, inc=100)
        self.e_wb = self._spin(perf, "Wayback limit", 1000, 100000, 15000, inc=1000)
        tk.Label(perf, text="higher concurrency is faster but noisier", bg=CARD, fg=FAINT,
                 font=("Segoe UI", 8)).pack(anchor="w", padx=12, pady=(3, 10))

        # Advanced ▸ custom wordlist
        wlc = self._card(adv, "Custom fuzz wordlist", GREEN); wlc.pack(fill="x", pady=(0, 10))
        tk.Label(wlc, text="optional · one /path per line · overrides the built-in list",
                 bg=CARD, fg=MUTED, font=("Segoe UI", 8)).pack(anchor="w", padx=12)
        self.wordlist = tk.Text(wlc, height=9, bg=CARD2, fg=TXT, insertbackground=CYAN,
                                font=MONO, relief="flat", highlightbackground=LINE,
                                highlightthickness=1)
        self.wordlist.pack(fill="x", padx=12, pady=(4, 12))

        self._show_tab("scan")

        # ───────────── RIGHT results column ─────────────
        right = tk.Frame(body, bg=BG)
        body.add(right, minsize=420, stretch="always", padx=0, pady=0)

        # stat tiles — responsive grid, shrink evenly on resize
        self.stat_lbls = {}
        stat = tk.Frame(right, bg=BG); stat.pack(fill="x")
        tiles = [("harv", "harvested", CYAN), ("live", "live", GREEN), ("shown", "shown", BLUE),
                 ("params", "w/ params", VIOLET), ("fuzz", "fuzz hits", AMBER)]
        for i, (key, cap, col) in enumerate(tiles):
            stat.columnconfigure(i, weight=1, uniform="stat")
            c = tk.Frame(stat, bg=CARD, highlightbackground=LINE, highlightthickness=1)
            c.grid(row=0, column=i, sticky="nsew", padx=(0 if i == 0 else 8, 0))
            l = tk.Label(c, text="0", bg=CARD, fg=col, font=("Consolas", 20, "bold"))
            l.pack(pady=(10, 0)); self.stat_lbls[key] = l
            tk.Label(c, text=cap, bg=CARD, fg=MUTED, font=("Segoe UI", 8)).pack(pady=(0, 9))

        # progress
        pf = tk.Frame(right, bg=CARD, highlightbackground=LINE, highlightthickness=1)
        pf.pack(fill="x", pady=(10, 0))
        self.prog_lbl = tk.Label(pf, text="idle · configure a scan on the left", bg=CARD,
                                 fg=MUTED, font=MONO, anchor="w")
        self.prog_lbl.pack(fill="x", padx=12, pady=(8, 3))
        self.prog = ttk.Progressbar(pf, style="H.Horizontal.TProgressbar", maximum=100)
        self.prog.pack(fill="x", padx=12, pady=(0, 11))

        # filter bar — two rows so nothing clips when the window is narrow
        fb = tk.Frame(right, bg=CARD, highlightbackground=LINE, highlightthickness=1)
        fb.pack(fill="x", pady=(10, 0))
        r1 = tk.Frame(fb, bg=CARD); r1.pack(fill="x", padx=10, pady=(8, 4))
        tk.Label(r1, text="⌕", bg=CARD, fg=MUTED, font=("Segoe UI", 11)).pack(side="left")
        self.search = tk.Entry(r1, bg=CARD2, fg=TXT, insertbackground=CYAN, font=MONO,
                               relief="flat", highlightbackground=LINE, highlightthickness=1)
        self.search.pack(side="left", fill="x", expand=True, padx=(6, 10), ipady=3)
        self.search.bind("<KeyRelease>", lambda e: self._mark_dirty())
        exp = tk.Frame(r1, bg=CARD); exp.pack(side="right")
        self._btn(exp, "copy", self.copy_shown).pack(side="left", padx=2)
        self._btn(exp, "csv", lambda: self.export("csv")).pack(side="left", padx=2)
        self._btn(exp, "json", lambda: self.export("json")).pack(side="left", padx=2)
        self._btn(exp, "txt", lambda: self.export("txt")).pack(side="left", padx=2)

        r2 = tk.Frame(fb, bg=CARD); r2.pack(fill="x", padx=10, pady=(0, 8))
        self.v_dedupe = tk.BooleanVar(value=False)
        self.v_dupname = tk.BooleanVar(value=False)
        self.v_params = tk.BooleanVar(value=False)
        self._chk(r2, "hide same-size", self.v_dedupe, command=self._mark_dirty).pack(side="left")
        self._chk(r2, "hide dup URLs", self.v_dupname, command=self._mark_dirty).pack(side="left", padx=(10, 0))
        self._chk(r2, "params only", self.v_params, command=self._mark_dirty).pack(side="left", padx=(10, 0))
        tk.Label(r2, text="hide KB", bg=CARD, fg=MUTED, font=("Segoe UI", 8)).pack(side="left", padx=(12, 4))
        self.hide_kb = tk.Entry(r2, width=14, bg=CARD2, fg=TXT, insertbackground=CYAN, font=MONO,
                                relief="flat", highlightbackground=LINE, highlightthickness=1)
        self.hide_kb.pack(side="left", ipady=2)
        self.hide_kb.bind("<KeyRelease>", lambda e: self._mark_dirty())
        self._tip(self.hide_kb, "sizes to hide, e.g. 47.3, 5.5  (comma/space separated)")
        pills = tk.Frame(r2, bg=CARD); pills.pack(side="right")
        tk.Label(pills, text="status", bg=CARD, fg=FAINT, font=("Segoe UI", 8)).pack(side="left", padx=(0, 6))
        for code, col in [("2", GREEN), ("3", BLUE), ("4", AMBER), ("5", RED)]:
            v = tk.BooleanVar(value=False); self.status_vars[code] = v
            tk.Checkbutton(pills, text=code + "xx", variable=v, bg=CARD, fg=col,
                           selectcolor=CARD2, activebackground=CARD, activeforeground=col,
                           font=("Consolas", 9, "bold"), bd=0, highlightthickness=0,
                           command=self._mark_dirty).pack(side="left", padx=2)

        # results table + activity log in a user-resizable split
        split = tk.PanedWindow(right, orient="vertical", bg=LINE, bd=0,
                               sashwidth=8, sashpad=0, sashrelief="flat",
                               showhandle=False, opaqueresize=True)
        split.pack(fill="both", expand=True, pady=(10, 0))

        tw = tk.Frame(split, bg=PANEL, highlightbackground=LINE, highlightthickness=1)
        cols = ("status", "endpoint", "size", "dupes", "type", "title", "source")
        self.tree = ttk.Treeview(tw, columns=cols, show="headings", selectmode="extended")
        widths = {"status": 58, "endpoint": 400, "size": 72, "dupes": 60,
                  "type": 108, "title": 200, "source": 108}
        anchors = {"size": "e", "dupes": "center"}
        for c in cols:
            self.tree.heading(c, text=c.title(), command=lambda cc=c: self._sort(cc))
            self.tree.column(c, width=widths[c], minwidth=44, anchor=anchors.get(c, "w"),
                             stretch=(c in ("endpoint", "title")))
        vs = ttk.Scrollbar(tw, orient="vertical", command=self.tree.yview)
        hs = ttk.Scrollbar(tw, orient="horizontal", command=self.tree.xview)
        self.tree.configure(yscrollcommand=vs.set, xscrollcommand=hs.set)
        vs.pack(side="right", fill="y"); hs.pack(side="bottom", fill="x")
        self.tree.pack(side="left", fill="both", expand=True)
        for t, col in (("s2", GREEN), ("s3", BLUE), ("s4", AMBER), ("s5", RED), ("s0", MUTED)):
            self.tree.tag_configure(t, foreground=col)
        self.tree.tag_configure("even", background=PANEL)
        self.tree.tag_configure("odd", background="#10192a")
        self._row_rec = {}
        self.tree.bind("<Double-1>", self._open_url)
        self.tree.bind("<Button-3>", self._popup)
        self.tree.bind("<Control-c>", lambda e: self._copy_sel("url"))
        self.tree.bind("<Control-C>", lambda e: self._copy_sel("url"))
        self.tree.bind("<Control-a>", lambda e: (self.tree.selection_set(self.tree.get_children()), "break")[1])
        self.tree.bind("<Return>", self._open_url)
        self.row_menu = tk.Menu(self.root, tearoff=0, bg=CARD, fg=TXT, font=UI,
                                activebackground=CYAN, activeforeground="#041014", bd=0)
        self.row_menu.add_command(label="Copy URL", command=lambda: self._copy_sel("url"))
        self.row_menu.add_command(label="Copy path", command=lambda: self._copy_sel("path"))
        self.row_menu.add_command(label="Copy host + path", command=lambda: self._copy_sel("host"))
        self.row_menu.add_command(label="Copy row (TSV)", command=lambda: self._copy_sel("row"))
        self.row_menu.add_separator()
        self.row_menu.add_command(label="Hide this size", command=self._hide_sel_size)
        self.row_menu.add_command(label="Open in browser", command=lambda: self._open_url(None))
        self.row_menu.add_separator()
        self.row_menu.add_command(label="Select all",
                                  command=lambda: self.tree.selection_set(self.tree.get_children()))

        lw = tk.Frame(split, bg=PANEL, highlightbackground=LINE, highlightthickness=1)
        lh = tk.Frame(lw, bg=CARD); lh.pack(fill="x")
        tk.Frame(lh, bg=CYAN, width=3, height=12).pack(side="left", padx=(12, 8), pady=4)
        tk.Label(lh, text="ACTIVITY LOG", bg=CARD, fg=MUTED,
                 font=("Segoe UI", 9, "bold")).pack(side="left", pady=4)
        self._btn(lh, "clear", lambda: (self.log.config(state="normal"),
                                        self.log.delete("1.0", "end"),
                                        self.log.config(state="disabled"))).pack(side="right", padx=8)
        logf = tk.Frame(lw, bg=PANEL); logf.pack(fill="both", expand=True)
        self.log = tk.Text(logf, height=8, bg=CARD2, fg=MUTED, font=("Consolas", 9),
                           relief="flat", highlightthickness=0, wrap="none", state="disabled",
                           padx=10, pady=6)
        lsb = ttk.Scrollbar(logf, orient="vertical", command=self.log.yview)
        self.log.configure(yscrollcommand=lsb.set)
        lsb.pack(side="right", fill="y"); self.log.pack(side="left", fill="both", expand=True)
        self.log.tag_configure("head", foreground=CYAN, font=("Consolas", 9, "bold"))
        self.log.tag_configure("ok", foreground=GREEN)
        self.log.tag_configure("dim", foreground=MUTED)
        self.log.tag_configure("warn", foreground=AMBER)
        self.log.tag_configure("err", foreground=RED)

        split.add(tw, minsize=150, stretch="always")
        split.add(lw, minsize=90, height=190, stretch="never")

    def _show_tab(self, key):
        self.active_tab = key
        for p in self.pages.values():
            p.pack_forget()
        self.pages[key].pack(fill="both", expand=True)
        for k, b in self.tab_btns.items():
            if k == key:
                b.config(bg=CYAN, fg="#041014", activebackground=CYAN, activeforeground="#041014")
            else:
                b.config(bg=CARD2, fg=MUTED, activebackground=LINE, activeforeground=CYAN)

    def _spin(self, parent, label, lo, hi, val, inc=1):
        f = tk.Frame(parent, bg=CARD); f.pack(fill="x", padx=12, pady=3)
        tk.Label(f, text=label, bg=CARD, fg=MUTED, font=("Segoe UI", 9)).pack(side="left")
        sv = tk.StringVar(value=str(val))
        sp = tk.Spinbox(f, from_=lo, to=hi, increment=inc, textvariable=sv, width=8, bg=CARD2,
                        fg=CYAN, buttonbackground=LINE, relief="flat", font=MONO,
                        insertbackground=CYAN, justify="right", highlightthickness=1,
                        highlightbackground=LINE)
        sp.pack(side="right")
        return sv

    # ── config / run ──
    def _set_all_sources(self, on):
        for v in self.src_vars.values():
            v.set(on)

    def _cfg(self):
        def _i(sv, d):
            try:
                return int(sv.get())
            except Exception:
                return d
        sources = [sid for sid, v in self.src_vars.items() if v.get()]
        cwl = self.wordlist.get("1.0", "end").strip()
        wl = [l.strip() for l in cwl.splitlines() if l.strip().startswith("/")] if cwl else COMMON_PATHS
        return ScanConfig(
            sources=sources, do_livecheck=self.v_live.get(), do_fuzz=self.v_fuzz.get(),
            check_all=self.v_all.get(), only_200_archive=self.v_200.get(),
            workers=_i(self.e_workers, 60), timeout=_i(self.e_timeout, 7),
            max_check=_i(self.e_cap, 1500), wayback_limit=_i(self.e_wb, 15000), wordlist=wl,
        )

    def start(self):
        raw = self.targets.get("1.0", "end")
        targets, seen = [], set()
        for ln in raw.replace(",", "\n").splitlines():
            d = clean_domain(ln)
            if d and "." in d and d not in seen:
                seen.add(d); targets.append(d)
        if not targets:
            messagebox.showwarning("No targets", "Enter at least one domain / subdomain.")
            return
        cfg = self._cfg()
        if not cfg.sources and not cfg.do_fuzz:
            messagebox.showwarning("Nothing to do", "Select at least one source or enable fuzzing.")
            return
        self._reset()
        self.cancel.clear()
        self.run_btn.config(state="disabled", text="◌ scanning…")
        self.stop_btn.config(state="normal")

        def emit(t, p):
            self.q.put((t, p))
        self.worker = threading.Thread(target=run_scan, args=(targets[:200], cfg, emit, self.cancel), daemon=True)
        self.worker.start()

    def stop(self):
        self.cancel.set()
        self.prog_lbl.config(text="■ stopping…")

    def _reset(self):
        self.rows.clear(); self.order = []; self.harvested = 0
        self.tree.delete(*self.tree.get_children())
        self.prog["value"] = 0
        for l in self.stat_lbls.values():
            l.config(text="0")
        self.log.config(state="normal"); self.log.delete("1.0", "end"); self.log.config(state="disabled")

    def _log(self, msg, tag="dim"):
        self.log.config(state="normal")
        self.log.insert("end", msg + "\n", tag)
        self.log.see("end")
        self.log.config(state="disabled")

    # ── event pump (main thread) ──
    def _pump(self):
        try:
            for _ in range(2000):
                t, d = self.q.get_nowait()
                self._handle(t, d)
        except queue.Empty:
            pass
        if self.dirty:
            self.dirty = False
            self._render()
        self.root.after(120, self._pump)

    def _handle(self, t, d):
        if t == "harvested":
            k = d["domain"] + "|" + d["full_path"]
            if k not in self.rows:
                self.rows[k] = {"domain": d["domain"], "path": d["full_path"], "params": d["params"],
                                "source": d["source"], "status": None, "length": None, "title": "",
                                "type": "", "kind": "archive"}
                self.order.append(k); self.harvested += 1
                self.dirty = True
        elif t == "live":
            fuzz = d.get("kind") == "fuzz"
            k = d["domain"] + "|" + d["path"] + ("#f" if fuzz else "")
            rec = self.rows.get(k)
            if rec is None:
                rec = {"domain": d["domain"], "path": d["path"], "params": d.get("params", []),
                       "source": d.get("source", ""), "kind": d.get("kind", "archive")}
                self.rows[k] = rec; self.order.append(k)
                if not fuzz:
                    self.harvested += 1
            rec["status"] = d["status"]; rec["length"] = d["length"]
            rec["title"] = d.get("title", ""); rec["type"] = d.get("content_type", "")
            self._progress(d.get("done"), d.get("total"),
                           f"{'fuzz' if fuzz else 'live-check'} {d['domain']} · {d.get('done')}/{d.get('total')}")
            self.dirty = True
        elif t == "progress":
            self._progress(d.get("done"), d.get("total"),
                           f"{'fuzz' if d.get('kind') == 'fuzz' else 'live-check'} · {d.get('done')}/{d.get('total')}")
        elif t == "source_done":
            cnt = d["count"]
            note = d.get("note")
            line = f"   {'✓' if cnt else '·'} {d['source']:<22}{cnt:>5}"
            if note and not cnt:
                line += f"  — {note}"
            self._log(line, "ok" if cnt else ("warn" if note else "dim"))
            self.prog_lbl.config(text=f"harvest · {d['source']}: {cnt}")
        elif t == "harvest_done":
            self._log(f"   ► {d['unique']} unique endpoints  ({d.get('with_params', 0)} with params)", "head")
            self.prog_lbl.config(text=f"{d['domain']} · {d['unique']} unique harvested")
        elif t == "phase":
            nm = d.get("name")
            if nm == "harvest":
                self._log(f"── PASSIVE HARVESTING · {d['domain']}  ({d['total_sources']} sources) ──", "head")
                self.prog_lbl.config(text=f"harvesting {d['domain']} · {d['total_sources']} sources")
            elif nm == "livecheck":
                self._log(f"── LIVE CHECK · {d['domain']}  ({d['total']} endpoints) ──", "head")
                self.prog_lbl.config(text=f"live-check {d['domain']} · 0/{d['total']}")
            elif nm == "fuzz":
                self._log(f"── FUZZING · {d['domain']}  ({d['total']} paths) ──", "head")
                self.prog_lbl.config(text=f"fuzzing {d['domain']} · 0/{d['total']}")
        elif t == "target_start":
            self._log(f"▶ target: {d['domain']}", "warn")
        elif t == "target_done":
            self._log(f"✓ {d['domain']} complete", "ok")
            self.prog_lbl.config(text=f"✓ {d['domain']} complete")
        elif t == "error":
            self._log("⚠ " + d.get("message", "error"), "err")
            self.prog_lbl.config(text="⚠ " + d.get("message", "error"))
        elif t == "scan_done":
            self.run_btn.config(state="normal", text="▶  Launch scan")
            self.stop_btn.config(state="disabled")
            self.prog["value"] = 100
            cancelled = d.get("cancelled")
            self._log("■ scan stopped" if cancelled else "✓ all targets complete", "warn" if cancelled else "ok")
            self.prog_lbl.config(text="■ scan stopped" if cancelled else "✓ scan complete")
            self.dirty = True

    def _progress(self, done, total, label):
        if total:
            self.prog["value"] = min(100, done / total * 100)
        if label:
            self.prog_lbl.config(text=label)

    # ── filtering + render ──
    def _mark_dirty(self):
        self.dirty = True

    def _status_class(self, s):
        return str(s // 100) if isinstance(s, int) else "0"

    def _dupe_map(self):
        """Cluster live rows by NEAR-equal response size so that pages a few bytes
        apart (the same login wall at 47.3KB vs 47.4KB, the same Cloudflare page at
        5.5KB vs 5.8KB) count as one 'size'. Clustering is per (domain, status) via
        single-linkage: a row joins the previous one when their byte gap is within
        max(512 B, 2%). Stamps each record with r['_cid'] (cluster id) and r['dupes']
        (how many rows fall in that cluster). A 200 and a 404 of equal size stay
        distinct because status is part of the group key."""
        groups = {}
        for k in self.order:
            r = self.rows.get(k)
            if not r:
                continue
            L = r.get("length")
            if isinstance(L, int):
                groups.setdefault((r["domain"], r.get("status")), []).append((L, k))
        cluster_of = {}
        counts = {}
        for (dom, st), items in groups.items():
            items.sort(key=lambda t: t[0])
            cid = None
            prev = None
            for L, k in items:
                if cid is None or (L - prev) > max(512, int(prev * 0.02)):
                    cid = (dom, st, L)
                    counts[cid] = 0
                cluster_of[k] = cid
                counts[cid] += 1
                prev = L
        for k in self.order:
            r = self.rows.get(k)
            if not r:
                continue
            cid = cluster_of.get(k)
            r["_cid"] = cid
            r["dupes"] = counts.get(cid, 1) if cid is not None else 1
        return cluster_of

    def _visible(self):
        q = self.search.get().strip().lower()
        active = {c for c, v in self.status_vars.items() if v.get()}
        dedupe = self.v_dedupe.get()
        dupname = self.v_dupname.get()
        params_only = self.v_params.get()
        hide_kb = self._parse_kb(self.hide_kb.get())
        self._dupe_map()  # stamps r["_cid"] and r["dupes"] on every record
        seen_sizes = set()
        seen_urls = set()
        out = []
        recs = [self.rows[k] for k in self.order if k in self.rows]
        if self.sort_col:
            def keyf(r):
                if self.sort_col == "dupes":
                    return (r.get("dupes", 1),)
                if self.sort_col in ("status", "size"):
                    v = r.get("length") if self.sort_col == "size" else r.get("status")
                    return (v if isinstance(v, int) else -1,)
                v = r.get(self.sort_col if self.sort_col != "endpoint" else "path")
                return (str(v or "").lower(),)
            recs.sort(key=keyf, reverse=self.sort_rev)
        for r in recs:
            if q:
                hay = (r["path"] + " " + (r.get("title") or "") + " " + (r.get("source") or "") + " " + r["domain"]).lower()
                if q not in hay:
                    continue
            if params_only and not r.get("params"):
                continue
            if active:
                if not isinstance(r.get("status"), int) or self._status_class(r["status"]) not in active:
                    continue
            if hide_kb and isinstance(r.get("length"), int):
                kb = r["length"] / 1024.0
                if any(abs(kb - t) <= max(0.5, t * 0.02) for t in hide_kb):
                    continue
            if dupname:
                uk = r["domain"] + r["path"]
                if uk in seen_urls:
                    continue
                seen_urls.add(uk)
            if dedupe:
                cid = r.get("_cid")
                if cid is not None:
                    if cid in seen_sizes:
                        continue
                    seen_sizes.add(cid)
            out.append(r)
        return out

    def _render(self):
        shown = self._visible()
        self.tree.delete(*self.tree.get_children())
        self._row_rec = {}
        live = params = fuzz = 0
        for k in self.order:
            r = self.rows.get(k)
            if not r:
                continue
            if isinstance(r.get("status"), int):
                live += 1
                if r.get("kind") == "fuzz":
                    fuzz += 1
            if r.get("params"):
                params += 1
        for i, r in enumerate(shown):
            st = r.get("status")
            sc = self._status_class(st)
            st_txt = st if isinstance(st, int) else (st or "–")
            ep = r["domain"] + r["path"]
            if r.get("params"):
                ep += f"  [{len(r['params'])}p]"
            if r.get("kind") == "fuzz":
                ep += "  ·fuzz"
            size = fmt_size(r["length"]) if isinstance(r.get("length"), int) else ""
            n = r.get("dupes", 1)
            dup_txt = ("×%d" % n) if isinstance(n, int) and n > 1 else ""
            stripe = "odd" if i % 2 else "even"
            iid = self.tree.insert("", "end", tags=(f"s{sc}", stripe),
                                   values=(st_txt, ep, size, dup_txt, r.get("type", ""),
                                           r.get("title", ""), r.get("source", "")))
            self._row_rec[iid] = r
        self.stat_lbls["harv"].config(text=str(self.harvested))
        self.stat_lbls["live"].config(text=str(live))
        self.stat_lbls["shown"].config(text=str(len(shown)))
        self.stat_lbls["params"].config(text=str(params))
        self.stat_lbls["fuzz"].config(text=str(fuzz))
        self._last_shown = shown

    def _sort(self, col):
        if self.sort_col == col:
            self.sort_rev = not self.sort_rev
        else:
            self.sort_col = col; self.sort_rev = False
        self._render()

    def _open_url(self, _evt):
        import webbrowser
        sel = self.tree.selection()
        if not sel:
            return
        r = self._row_rec.get(sel[0])
        if r:
            webbrowser.open("https://" + r["domain"] + r["path"])
            return
        vals = self.tree.item(sel[0], "values")
        ep = (vals[1] or "").split("  ")[0]
        if ep:
            webbrowser.open("https://" + ep)

    def _popup(self, event):
        iid = self.tree.identify_row(event.y)
        if iid and iid not in self.tree.selection():
            self.tree.selection_set(iid)
        if not self.tree.selection():
            return
        try:
            self.row_menu.tk_popup(event.x_root, event.y_root)
        finally:
            self.row_menu.grab_release()

    def _copy_sel(self, kind):
        sel = self.tree.selection()
        if not sel:
            return "break"
        lines = []
        for iid in sel:
            r = self._row_rec.get(iid)
            if r:
                dom, p = r["domain"], r["path"]
                if kind == "url":
                    lines.append("https://" + dom + p)
                elif kind == "path":
                    lines.append(p)
                elif kind == "host":
                    lines.append(dom + p)
                else:  # row → tab-separated, matches the visible columns
                    lines.append("\t".join(str(x) for x in self.tree.item(iid, "values")))
            else:
                vals = self.tree.item(iid, "values")
                ep = (vals[1] or "").split("  ")[0]
                lines.append(("https://" + ep) if kind == "url" else ep)
        text = "\n".join(lines)
        if text:
            self.root.clipboard_clear()
            self.root.clipboard_append(text)
            self.prog_lbl.config(text="⧉ copied %d %s%s" % (len(lines), kind, "" if len(lines) == 1 else "s"))
        return "break"

    # ── export ──
    def copy_shown(self):
        shown = getattr(self, "_last_shown", [])
        text = "\n".join("https://" + r["domain"] + r["path"] for r in shown)
        self.root.clipboard_clear(); self.root.clipboard_append(text)
        self.prog_lbl.config(text=f"⧉ copied {len(shown)} URLs")

    def export(self, kind):
        shown = getattr(self, "_last_shown", [])
        if not shown:
            messagebox.showinfo("Nothing to export", "No results shown.")
            return
        ext = {"csv": ".csv", "json": ".json", "txt": ".txt"}[kind]
        path = filedialog.asksaveasfilename(defaultextension=ext,
                                            initialfile="endpoints" + ext,
                                            filetypes=[(kind.upper(), "*" + ext), ("All", "*.*")])
        if not path:
            return
        with open(path, "w", encoding="utf-8") as f:
            if kind == "json":
                json.dump(shown, f, indent=2, default=str)
            elif kind == "csv":
                f.write("domain,path,status,length,size_dupes,content_type,params,source,title\n")
                for r in shown:
                    f.write(",".join(_csv(x) for x in [
                        r["domain"], r["path"], r.get("status", ""), r.get("length", ""),
                        r.get("dupes", 1), r.get("type", ""), "|".join(r.get("params", [])),
                        r.get("source", ""), (r.get("title") or "").replace('"', '""')]) + "\n")
            else:
                for r in shown:
                    line = f"[{r.get('status', '-')}] https://{r['domain']}{r['path']}"
                    if isinstance(r.get("length"), int):
                        line += f"  [{r['length']}b]"
                    n = r.get("dupes", 1)
                    if isinstance(n, int) and n > 1:
                        line += f"  (x{n} same-size)"
                    if r.get("title"):
                        line += f"  «{r['title']}»"
                    f.write(line + "\n")
        self.prog_lbl.config(text=f"✓ saved {len(shown)} → {path}")

    def _on_close(self):
        self.cancel.set()
        self.root.after(150, self.root.destroy)


def fmt_size(b):
    if b >= 1048576:
        return f"{b/1048576:.1f}MB"
    if b >= 1024:
        return f"{b/1024:.1f}KB"
    return f"{b}B"


def _csv(v):
    v = str(v)
    return f'"{v}"' if any(c in v for c in ',"\n') else v


def main():
    root = tk.Tk()
    App(root)
    root.mainloop()


if __name__ == "__main__":
    main()
