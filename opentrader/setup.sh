#!/usr/bin/env bash
# Installe, compile et initialise OpenTrader (copie locale), puis affiche la commande de lancement.
# Usage : ./setup.sh [mot_de_passe_admin]
set -euo pipefail
cd "$(dirname "$0")"
DB="$HOME/.opentrader/dev.db"
mkdir -p "$HOME/.opentrader/strategies"

pnpm install --config.engine-strict=false
(cd app && pnpm exec tsup)
(cd packages/prisma && DATABASE_URL="file:$DB" pnpm exec prisma migrate deploy --schema src/schema.prisma \
  && DATABASE_URL="file:$DB" node seed.mjs)

if [ -n "${1:-}" ]; then
  node app/bin/opentrader.mjs set-password "$1" || node app/dist/cli.mjs set-password "$1"
elif [ ! -f "$HOME/.opentrader/pass" ]; then
  echo "Définissez un mot de passe : node app/dist/cli.mjs set-password <mot_de_passe>"
fi

echo "Lancement : node app/bin/opentrader.mjs up   →  http://localhost:8000"
