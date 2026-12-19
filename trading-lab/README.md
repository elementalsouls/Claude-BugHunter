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

Sur Vercel, les fonctions du dossier `api/` sont déployées automatiquement. Elles sont nécessaires pour
charger les classements sur mobile. En local, l'application télécharge le classement directement, ce qui ne
fonctionne que si le navigateur l'autorise.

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

**Tous les symboles** : le champ Symbole propose la liste complète des actifs de la source (tous les perps Hyperliquid,
y compris les marchés HIP-3 comme `xyz:GOLD`, ou toutes les paires Binance en USDT), triée par volume.

**Mode automatique** (activé par défaut) : changer d'actif, d'intervalle, de stratégie ou d'un paramètre recharge les
données si besoin et relance le backtest, sans clic. Les bougies téléchargées restent en cache 10 minutes.

**Scanner automatique** : teste toutes les stratégies cochées sur les 10 à 80 actifs les plus échangés (ou ta liste).
Les paramètres sont optimisés sur le début de l'historique, puis le classement se fait sur le Sharpe **hors échantillon**.
Le bouton « Ouvrir » charge la combinaison dans le backtest.

**Funding des perps** : avec la source Hyperliquid, le backtest applique les taux de funding horaires réels.
Un long paie quand le taux est positif, un short encaisse. Le montant total apparaît dans l'indicateur « Funding ».
Pour les autres sources, tu peux choisir un taux annuel fixe, ou ignorer le funding.

## 2. Smart money

- **Hyperliquid** : classement public filtré pour ne garder que des comptes sérieux, selon la taille du compte, le ROI,
  le volume et la **régularité** (rentables sur la semaine, le mois *et* depuis le début, pour écarter les coups de chance).
- **Polymarket** : classement par PnL sur le jour, la semaine, le mois ou depuis le début.
- **Analyse d'un portefeuille** : positions ouvertes (levier, prix de liquidation), PnL réalisé net de frais,
  taux de clôtures gagnantes, actifs favoris et dernières exécutions.
- **Copiabilité** : « Si tu l'avais copié » rejoue l'historique d'un portefeuille comme le ferait le copy-trading
  (entrée quand il ouvre, sortie quand il ferme), avec le spread, le retard et les frais de nuit de Capital.com, sur tes
  marchés associés. Une note de 0 à 100 résume le résultat. « Noter la copiabilité » fait de même pour les 20 premiers
  du classement et les reclasse.
- **Copier une adresse** : chaque adresse du classement et de l'analyse se copie d'un clic ; « Copier toutes les adresses »
  copie la liste entière, une par ligne.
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

## 4. Serveur 24h/24 et copy-trading vers Capital.com

### Activer le fonctionnement 24h/24 (téléphone éteint)

Dans l'onglet Copy-trading, carte **Arrière-plan 24h/24** :
1. crée un compte gratuit sur [cron-job.org](https://cron-job.org), puis **Settings → API → Create API key** ;
2. colle la clé dans l'application et clique sur **« Activer le fonctionnement 24h/24 »**.

L'application crée (ou met à jour) une tâche cron-job.org qui appelle le serveur **chaque minute**, avec tes réglages
(portefeuilles surveillés et copy-trading) dans le corps de la requête : rien à recopier dans Vercel.
« Vérifier les exécutions » affiche les derniers appels. « Mettre en pause » désactive la tâche.
Après une modification des réglages, clique à nouveau sur « Activer » pour les envoyer.

Pour le **compte réel** : `CAPITAL_ENV=live` sur Vercel (puis Redeploy) et « Mode simulation » décoché.
Une erreur persistante n'est signalée sur Telegram qu'à :00 et :30, pour ne pas t'inonder de messages.

### Fonctionnement

La fonction `api/cron.js` s'exécute **sans navigateur ouvert**. Elle doit être appelée chaque minute par un planificateur,
par exemple [cron-job.org](https://cron-job.org) (gratuit), avec l'en-tête `Authorization: Bearer <CRON_SECRET>`.
À chaque appel, elle :

1. envoie sur Telegram les mouvements de la minute écoulée des portefeuilles suivis ;
2. aligne tes positions Capital.com sur la **direction** des positions d'un portefeuille Hyperliquid « leader »,
   avec un montant fixe par trade, sur les marchés que tu associes (par ex. `BTC=BTCUSD`).

L'onglet **Copy-trading** génère la configuration et liste les étapes.

- **Marchés copiables** : « Détecter tous les marchés compatibles » passe en revue tous les perps Hyperliquid et garde
  ceux qui ont un epic Capital.com (cryptos, actions, or, pétrole, indices…). Tu coches ceux à copier. Une recherche
  Capital.com permet d'ajouter un marché à la main.
- **Lancer le copy-trading** : le bouton calcule les ordres sans rien envoyer, les affiche, puis demande une confirmation
  qui précise le mode (simulation, démo ou **réel**). Par défaut, il copie aussi les positions déjà ouvertes du leader.
  La passe de chaque minute prend ensuite le relais avec `TL_CONFIG` : copie la nouvelle valeur sur Vercel après un lancement. Les variables Vercel nécessaires :

| Variable | Rôle |
|---|---|
| `CRON_SECRET` | clé d'accès (16 caractères minimum). Sans elle, toutes les routes serveur refusent. |
| `TL_CONFIG` | JSON généré par l'application : réglages et portefeuilles suivis |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | alertes |
| `CAPITAL_API_KEY`, `CAPITAL_IDENTIFIER`, `CAPITAL_PASSWORD` | accès API Capital.com, stockés uniquement sur Vercel |
| `CAPITAL_ENV` | `demo` par défaut ; `live` pour le compte réel |
| `CRONJOB_API_KEY` | facultatif : clé API cron-job.org, si tu préfères ne pas la saisir dans l'application |
| `COPY_MAX_USD` | facultatif : abaisse le plafond serveur par trade (100 000 $ maximum absolu) |

**Plusieurs leaders en même temps :** colle jusqu'à 20 adresses Hyperliquid (une par ligne), ou clique sur
« Ajouter tous les portefeuilles suivis ». Le serveur lit tous les leaders à chaque minute. Ton compte n'ayant qu'une
position par marché, il suit la **majorité** des leaders positionnés sur ce marché :
- « Accord minimum » = nombre de leaders qui doivent être dans le même sens pour ouvrir (1 par défaut) ;
- en cas d'égalité, rien n'est ouvert et une position existante est conservée ;
- si un leader est illisible pendant un passage, aucune position n'est fermée par précaution ;
- la taille suit le leader le plus convaincu (mode « conviction ») ; pense à relever « Positions max. ».

**Taille et protection :**
- **Montant fixe** ou **selon la conviction du leader** : 10 % de son compte engagé = montant de base, jusqu'à ×3
  (réglable) quand il engage beaucoup plus, ×0,25 au minimum. Toujours sous le plafond.
- **TP / SL identiques aux leaders** (par défaut) : le serveur lit les ordres take-profit et stop-loss posés par le
  leader sur Hyperliquid, les transpose à la même distance du prix sur Capital.com à l'ouverture, puis les réaligne
  (5 positions max. par passage) si le leader les déplace. Si le leader n'en a pas, repli sur les % ci-dessous ;
  si Capital.com refuse les niveaux (distance minimale), la position est ouverte sans eux et c'est signalé.
- Mode **pourcentages fixes** : **stop-loss**, **take-profit** et **stop suiveur** en % du prix d'entrée. Mode **aucun**.

**Clôtures :** une position copiée n'est fermée que si un leader suivi **vient réellement de clôturer** ce marché
(exécution de clôture de moins de 3 minutes) ou s'il **se retourne**. Une position sans leader en face mais sans
clôture récente (lecture Hyperliquid manquée, trade passé à la main, réglage différent) est **conservée**.

**Débit Hyperliquid :** l'API limite le nombre de requêtes par adresse IP (partagée sur Vercel). Le serveur fait au
plus 4 requêtes simultanées, ne lit les ordres TP/SL que pour les positions qui comptent, lit les 2000 dernières
exécutions de chaque leader (un leader très actif n'est plus « en retard »), et une plateforme HIP-3 illisible
n'empêche plus de copier ses autres signaux.

**Toujours actif :** la tâche tourne sur cron-job.org et Vercel ; fermer l'application, effacer la page ou éteindre le
téléphone n'arrête rien. À l'activation, une seconde tâche « gardien » (une fois par heure) réactive la tâche principale
si cron-job.org l'a désactivée après des échecs ; « Mettre en pause » arrête les deux. À l'ouverture, l'application
reprend les réglages enregistrés dans la tâche (jamais l'inverse : rouvrir l'app ne modifie pas la tâche), même si iOS a
effacé le stockage de la page — il suffit que le CRON_SECRET et la clé cron-job.org soient encore renseignés.

**Places et ordres refusés :** les ouvertures sont classées (la plus récente d'abord, puis le nombre de leaders
d'accord, puis la taille). Un ordre refusé (marché fermé, minimum, stop…) ne bloque plus une place : un candidat de
réserve le remplace dans le même passage. Si le compte Capital.com exige un **stop garanti**, l'ordre est renvoyé avec
un stop garanti (stop du leader, sinon le stop-loss %, sinon 10 %). Passé 22 s, les ordres restants attendent le
passage suivant pour ne pas dépasser les 30 s de cron-job.org.

**Rapport du serveur :** « Vérifier les exécutions » affiche ce que le serveur a réellement fait au dernier passage
automatique (mode, leaders lisibles, positions vues, ordres ouverts ou refusés, raisons des positions non copiées) et
signale une tâche désactivée par cron-job.org après des échecs.

**Réactivité :** cron-job.org appelle le serveur une fois par minute ; chaque appel fait 1 à 3 vérifications
(« Vérification » : toutes les 60, 30 ou 20 s), sans jamais dépasser 25 s au total (alertes lues en parallèle, délais sur Hyperliquid, Capital.com et Telegram) pour rester sous les 30 s de cron-job.org ; une erreur passagère est renvoyée en HTTP 200 avec son message pour ne pas faire désactiver la tâche. Hyperliquid limite chaque adresse IP à 1 200 points de requêtes par minute (IP Vercel partagée) : le serveur ne lit que les exécutions de la période utile (≈ 20 points par leader au lieu de 120) et réduit le nombre de passages par minute pour rester sous 800 points avec tous tes leaders et portefeuilles d'alertes. Une copie strictement instantanée n'est pas possible sans serveur
permanent ; le délai typique est de 10 à 30 s. À l'activation, les autres tâches cron-job.org qui appellent aussi
`/api/cron` (anciennes tâches, autres réglages) sont mises en pause : elles pouvaient fermer les positions.

**Journal de performance** : résultats réels du compte (gains et pertes réalisés, frais de nuit) par marché sur 7, 30
ou 90 jours, comparés à la copie théorique du leader sur la même période.

**Garde-fous :**
- **Plafond par trade** : le serveur refuse tout ordre au-dessus de **100 000 $**, quoi qu'il arrive. Dans l'application,
  le sélecteur « Plafond par trade » permet de choisir un plafond plus bas (100 $ à 100 000 $). Le plus petit
  des deux s'applique, et la valeur réelle de chaque ordre est revérifiée avant l'envoi.
- La **simulation** est activée par défaut. Le compte **démo** est utilisé tant que `CAPITAL_ENV` ne vaut pas `live`.
- Le copy-trading n'entre pas sur une position ouverte par le leader depuis plus de N minutes. Il respecte un nombre
  maximal de positions et envoie au plus 10 actions par passage.
- Il refuse un ordre dont la taille serait sous le minimum du marché, au lieu de l'augmenter.
- Chaque ordre est confirmé via `/confirms`.
- Toutes les positions ouvertes sur un epic associé sont gérées par le copy-trading : **utilise un compte dédié**.

Sans base de données, les alertes portent sur la minute pleine précédente. Une minute sautée par le planificateur
n'est pas rattrapée.

## 5. Application mobile

Le site s'installe comme une application :
- **iOS** (Safari) : Partager → « Sur l'écran d'accueil » ;
- **Android** (Chrome) : menu ⋮ → « Installer l'application ».

Le manifeste et les icônes sont dans `manifest.webmanifest` et `icons/`. Le service worker `sw.js` charge toujours
la dernière version en ligne et ne se sert du cache qu'hors connexion.

Le bouton en haut à droite bascule entre les thèmes automatique, clair et sombre.

## Tests

```bash
npm test     # node --test : moteur, funding, stops, optimisation, CSV, smart money, serveur, copy-trading, client Capital.com
```

## Structure

```
index.html            interface (4 onglets)
css/style.css         thème clair/sombre automatique, responsive
js/indicators.js      SMA, EMA, RSI, Bollinger, Donchian, MACD
js/backtest.js        stratégies, simulateur, métriques, optimisation IS/OOS (fonctions pures)
js/data.js            bougies Hyperliquid / Binance / CSV / démo
js/smartmoney.js      classements, portefeuilles, détection des nouveaux ordres, Telegram
js/copysim.js         simulation réaliste de la copie d'un leader, taille selon la conviction
js/app.js             logique de l'interface
api/hl-leaderboard.js fonction Vercel : classement Hyperliquid filtré côté serveur (fichier énorme, sans CORS)
api/polymarket.js     fonction Vercel : relais en lecture seule vers l'API Polymarket (CORS)
api/cron.js           fonction Vercel : passe automatique (GET) et lancement manuel du copy-trading (POST)
api/scheduler.js      fonction Vercel : création et suivi de la tâche cron-job.org (arrière-plan 24h/24)
api/capital.js        fonction Vercel : état du compte, détection et recherche de marchés Capital.com
lib/                  code serveur : client Capital.com, copy-trading, correspondance des marchés
watcher.py            surveillance sans navigateur
vendor/               Lightweight Charts v4.1.3 (Apache 2.0)
```

## Limites à connaître

- Le backtest ne modélise ni les liquidations, ni la profondeur du carnet d'ordres.
- L'intégration Capital.com suit leur API REST publique mais n'a pas pu être testée sur un vrai compte depuis
  l'environnement de développement : commence par le compte démo.
- Copier un portefeuille se fait toujours **en retard** et à un moins bon prix. Une baleine peut aussi couvrir
  ailleurs une position visible ici.
- Les points d'accès publics (classement Hyperliquid, `data-api` Polymarket) ne sont pas versionnés et peuvent changer.
  Si un classement ne charge plus, l'analyse d'une adresse précise reste possible.
