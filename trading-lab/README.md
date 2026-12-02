# Trading Lab

Application web de **backtesting de stratégies** et de **suivi des portefeuilles « smart money »**
(Hyperliquid et Polymarket), avec des alertes dans le navigateur ou sur Telegram.

Elle s'exécute entièrement dans le navigateur, sans compte, sans clé API ni base de données :
elle appelle directement les API publiques. Rien n'est envoyé ailleurs.

> ⚠️ C'est un outil d'analyse, pas un conseil en investissement. Un bon backtest ou un portefeuille
> rentable par le passé ne garantit rien pour la suite.

## Lancer l'application

Les modules ES ne se chargent pas depuis `file://`. Il faut donc un petit serveur local :

```bash
cd trading-lab
python3 -m http.server 8000     # ou : npm start
# puis ouvre http://localhost:8000
```

Il n'y a aucune dépendance à installer : la seule bibliothèque utilisée,
[Lightweight Charts](https://github.com/tradingview/lightweight-charts) (Apache 2.0), est fournie dans `vendor/`.
Le site étant statique, on peut aussi l'héberger tel quel sur Vercel, Netlify ou GitHub Pages.

## 1. Backtest

| | |
|---|---|
| **Données** | Hyperliquid (perps, ex. `BTC`, `ETH`, `SOL`, `HYPE`), Binance spot (`BTCUSDT`…), fichier CSV ou série de démonstration hors ligne |
| **Stratégies** | Croisement de moyennes mobiles (SMA/EMA), RSI, Bollinger, cassure de Donchian, MACD, achat et conservation |
| **Exécution réaliste** | Signal pris à la clôture et exécuté à l'ouverture suivante (aucun regard vers le futur), frais et slippage, taille de position, stop-loss et take-profit intra-barre (le stop l'emporte si les deux sont touchés), sortie à l'ouverture en cas de gap |
| **Résultats** | Rendement, CAGR, drawdown max., Sharpe, Sortino, Calmar, taux de réussite, profit factor, exposition, comparaison à l'achat-conservation, graphiques synchronisés, export CSV des transactions |
| **Optimisation** | Recherche en grille sur deux paramètres. Les paramètres sont choisis *in-sample*, puis **vérifiés hors échantillon** sur la fin de l'historique, jamais vue. Un verdict signale le surapprentissage. |

Format CSV accepté : un en-tête contenant `date` (ou `time`, `timestamp`), `open`, `high`, `low`, `close` et,
facultativement, `volume`. Séparateur `,` ou `;`. Le temps peut être une date ISO ou un timestamp en secondes ou en millisecondes.

## 2. Smart money

- **Hyperliquid** : classement public filtré pour ne garder que des comptes sérieux, selon la taille du compte, le ROI,
  le volume et la **régularité** (rentables sur la semaine, le mois *et* depuis le début, pour écarter les coups de chance).
- **Polymarket** : classement par PnL sur le jour, la semaine, le mois ou depuis le début.
- **Analyse d'un portefeuille** : positions ouvertes (levier, prix de liquidation), PnL réalisé net de frais,
  taux de clôtures gagnantes, actifs favoris et dernières exécutions.
- **Passerelle vers le backtest** : le bouton « Backtester » à côté d'un actif d'un portefeuille lance le backtest sur cet actif.

## 3. Surveillance et alertes

Ajoute des portefeuilles avec « + Suivre », puis démarre la surveillance. Chaque nouvel ordre au-dessus du montant
minimum s'affiche dans le flux et, selon tes réglages, déclenche une **notification du navigateur** et/ou un **message Telegram**.

Pour Telegram :
1. crée un bot avec [@BotFather](https://t.me/BotFather) et copie son jeton ;
2. écris un message à ton bot, puis récupère ton chat ID (par exemple avec [@userinfobot](https://t.me/userinfobot)) ;
3. colle les deux dans l'onglet Surveillance et clique sur « Envoyer un message test ».

### Surveillance 24h/24 avec `watcher.py`

Les alertes de la page s'arrêtent quand l'onglet est fermé. Pour une surveillance permanente sur un serveur ou un Raspberry Pi :

```bash
# 1. Onglet Surveillance → « Exporter la liste » → watchlist.json
export TELEGRAM_BOT_TOKEN="123456:ABC..."
export TELEGRAM_CHAT_ID="123456789"
python3 watcher.py watchlist.json            # boucle infinie
python3 watcher.py watchlist.json --once     # une seule passe (pour cron)
```

Le script n'utilise que la bibliothèque standard de Python 3.9 ou plus. Au premier passage, il mémorise l'historique
existant sans envoyer d'alerte. Son état est conservé dans `.watcher-state.json`.

## Tests

```bash
npm test     # node --test : indicateurs, moteur, frais, stops, optimisation, CSV, filtres smart money
```

## Structure

```
index.html            interface (3 onglets)
css/style.css         thème clair/sombre automatique, responsive
js/indicators.js      SMA, EMA, RSI, Bollinger, Donchian, MACD
js/backtest.js        stratégies, simulateur, métriques, optimisation IS/OOS (fonctions pures)
js/data.js            bougies Hyperliquid / Binance / CSV / démo
js/smartmoney.js      classements, portefeuilles, détection des nouveaux ordres, Telegram
js/app.js             logique de l'interface
watcher.py            surveillance sans navigateur
vendor/               Lightweight Charts v4.1.3 (Apache 2.0)
```

## Limites à connaître

- Le backtest ne modélise ni le **funding** des perps, ni les liquidations, ni la profondeur du carnet d'ordres.
- Copier un portefeuille se fait toujours **en retard** et à un moins bon prix. Une baleine peut aussi couvrir
  ailleurs une position visible ici.
- Les points d'accès publics (classement Hyperliquid, `data-api` Polymarket) ne sont pas versionnés et peuvent changer.
  Si un classement ne charge plus, l'analyse d'une adresse précise reste possible.
