#!/bin/sh
# Démarrage du conteneur Render : synchronise le schéma PostgreSQL, initialise, puis lance OpenTrader.
set -e
: "${ADMIN_PASSWORD:?ADMIN_PASSWORD manquant}"
: "${DATABASE_URL:?DATABASE_URL manquant}"

cd /app/packages/prisma
push() { DATABASE_URL="$1" pnpm exec prisma db push --skip-generate --schema src/schema.prisma; }

# Le relais Supabase s'appelle aws-0-<région> ou aws-1-<région> selon le projet : on essaie les deux.
if ! push "$DATABASE_URL"; then
  case "$DATABASE_URL" in
    *aws-0-*) ALT=$(echo "$DATABASE_URL" | sed 's/aws-0-/aws-1-/') ;;
    *aws-1-*) ALT=$(echo "$DATABASE_URL" | sed 's/aws-1-/aws-0-/') ;;
    *) ALT="" ;;
  esac
  if [ -n "$ALT" ] && push "$ALT"; then
    echo "Connexion réussie avec l'autre adresse du relais Supabase."
    DATABASE_URL="$ALT"; export DATABASE_URL
  else
    echo "Impossible de se connecter à la base : vérifiez DATABASE_URL." >&2
    exit 1
  fi
fi

node seed.mjs
cd /app/app
exec node dist/standalone.mjs
