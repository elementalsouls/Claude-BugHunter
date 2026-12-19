#!/usr/bin/env bash
# Installe OpenTrader sur une VM Ubuntu (ex. Oracle Cloud « Always Free ») et le lance en permanence.
# Usage (sur la VM) :
#   curl -fsSL https://raw.githubusercontent.com/visoraaiapp-rgb/Claude-BugHunter/claude/charming-ritchie-f4sfh3/opentrader/deploy/install-vps.sh | sudo bash -s -- 'MotDePasseAdminRobuste'
set -euo pipefail
PASS="${1:?Donnez le mot de passe admin en argument}"
BRANCH="${BRANCH:-claude/charming-ritchie-f4sfh3}"
REPO="https://github.com/visoraaiapp-rgb/Claude-BugHunter.git"
DIR=/opt/opentrader-src

# 1. Docker
if ! command -v docker >/dev/null; then
  apt-get update && apt-get install -y docker.io git
  systemctl enable --now docker
fi
command -v git >/dev/null || apt-get install -y git

# 2. Mémoire d'échange (utile sur les petites VM à 1 Go)
if [ ! -f /swapfile ]; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

# 3. Code source (seul le dossier opentrader est récupéré)
if [ -d "$DIR/.git" ]; then
  git -C "$DIR" fetch --depth 1 origin "$BRANCH" && git -C "$DIR" reset --hard FETCH_HEAD
else
  git clone --depth 1 --filter=blob:none --sparse -b "$BRANCH" "$REPO" "$DIR"
  git -C "$DIR" sparse-checkout set opentrader
fi

# 4. Image + conteneur (redémarre tout seul, base conservée dans /opt/opentrader-data)
docker build -f "$DIR/opentrader/Dockerfile.deploy" -t opentrader "$DIR/opentrader"
docker rm -f opentrader 2>/dev/null || true
mkdir -p /opt/opentrader-data
docker run -d --name opentrader --restart unless-stopped \
  -p 8000:8000 -v /opt/opentrader-data:/app/data \
  -e ADMIN_PASSWORD="$PASS" opentrader

# 5. Pare-feu local (les images Oracle bloquent tout sauf SSH par défaut)
if command -v iptables >/dev/null; then
  iptables -C INPUT -p tcp --dport 8000 -j ACCEPT 2>/dev/null || iptables -I INPUT 6 -p tcp --dport 8000 -j ACCEPT
  command -v netfilter-persistent >/dev/null && netfilter-persistent save || true
fi

IP=$(curl -fsS https://api.ipify.org || hostname -I | awk '{print $1}')
echo "OpenTrader démarre : http://$IP:8000  (logs : docker logs -f opentrader)"
