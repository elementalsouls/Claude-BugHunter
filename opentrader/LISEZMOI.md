# OpenTrader (copie intégrale)

Copie complète du bot de trading crypto open source **OpenTrader**
(<https://github.com/Open-Trader/opentrader>, commit `8b8e245`, juin 2025),
distribué sous licence **Apache 2.0** — voir `LICENSE`. Auteur d'origine : bludnic.

Seule modification : le dossier vide `pro/` (édition commerciale, non publiée) a été
retiré des workspaces, et `pnpm-workspace.yaml` autorise les scripts de build
(Prisma, CCXT, esbuild, moon). Un script `setup.sh` a été ajouté.

## Fonctionnalités
- Interface web (Bots, Stratégies, Comptes d'échange, Réglages) sur le port 8000
- Stratégies : GRID, DCA, RSI + stratégies personnalisées
- 100+ plateformes via CCXT (OKX, Bybit, Binance, Kraken, Coinbase, Gate.io, Bitget…)
- Paper trading et backtesting

## Démarrage rapide (Node 22, pnpm 10)
```bash
./setup.sh MonMotDePasse
node app/bin/opentrader.mjs up      # puis http://localhost:8000
```
La base SQLite et le mot de passe sont stockés dans `~/.opentrader/`.

## Hébergement gratuit
- **Render + Supabase** (le plus simple, depuis un téléphone) : `deploy/RENDER.md`
- VM (Oracle Cloud / Google Cloud) : `deploy/DEPLOIEMENT.md`

L'interface utilise désormais l'adresse du site qui l'affiche pour joindre l'API
(correctif de `app/frontend/assets/index-DTKnr6h1.js`, qui visait `http://localhost:8000`).

⚠️ Le trading réel engage de l'argent réel : commencez en paper trading.
Voir `README.md` (original, en anglais) pour la CLI et le backtesting.
