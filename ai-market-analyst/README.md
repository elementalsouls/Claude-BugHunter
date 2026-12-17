# AI Market Analyst

Application web d'**analyse du forex et de la crypto** qui aide à prendre des décisions :
un moteur de signaux calcule un score, un plan de trade (entrée, stop, objectifs) et un niveau de confiance
pour 21 marchés, et un **analyste IA (Claude)** relit cette analyse pour rendre un verdict argumenté.

> ⚠️ Outil d'aide à la décision, pas un conseil en investissement. Un signal ou un backtest positif ne garantit
> rien pour la suite ; le trading à effet de levier peut faire perdre plus que la mise.

## Fonctionnalités

| Onglet | Ce qu'il fait |
|---|---|
| **Tableau de bord** | Carte de chaleur du sentiment (score de −100 à +100) des 10 cryptos et 11 paires forex/or, nombre de signaux d'achat/vente, sentiment moyen crypto et forex, meilleures opportunités, plus fortes variations sur 24 h. |
| **Analyse** | Graphique en chandeliers (EMA 20/50/200, Bollinger, RSI, supports/résistances, stop et objectifs tracés, flèches des signaux passés), verdict et jauge, confiance, régime de marché, plan de trade, synthèse multi-unités de temps (15m, 1h, 4h, 1d), raisons du signal, résumé technique par famille d'indicateurs, niveaux clés, figures de chandeliers. |
| **Avis de l'IA** | Claude reçoit l'analyse de toutes les unités de temps et rend un verdict structuré : ACHAT / VENTE / ATTENDRE, conviction, scénarios haussier et baissier, plan, niveaux clés, conditions d'invalidation, risques. |
| **Scanner** | Tous les marchés sur une unité de temps, triables et filtrables (type, sens, confiance minimale). |
| **Signaux** | Cartes de signaux prêts à l'emploi (entrée, stop, TP1, TP2, R:R) et **historique** des signaux avec leur issue réelle (TP1/TP2 atteint, stop touché, expiré). |
| **Backtest** | Rejoue exactement les signaux que l'application aurait affichés à chaque bougie, sans regard vers le futur : taux de réussite, résultat en R, espérance, profit factor, drawdown, comparaison à l'achat-conservation, courbe et liste des trades. |
| **Alertes** | Prix au-dessus / en dessous, RSI, ou nouveau signal IA ; vérifiées chaque minute, notification du navigateur. |
| **Journal** | Paper trading en un clic depuis un signal, ou position manuelle ; suivi du latent, clôture automatique au stop ou à l'objectif, statistiques, export CSV. |
| **Calculateur** | Taille de position selon le capital et le risque (unités, lots forex, pips), notionnel, marge selon le levier, R:R, taux de réussite minimal. |
| **Assistant IA** | Conversation avec Claude sur le marché choisi, avec l'analyse technique en contexte. |

## Comment le moteur décide

Pour chaque bougie, une vingtaine de votants donnent un avis entre −1 et +1, regroupés en quatre familles :

- **Tendance** : croisements EMA 9/20, 20/50, 50/200, prix contre EMA 200, ADX/DMI ;
- **Momentum** : MACD (croisements, pente de l'histogramme), ROC, RSI au-dessus ou sous 50 ;
- **Oscillateurs** : RSI extrêmes, stochastique, %B de Bollinger, CCI, Williams %R ;
- **Structure** : supports et résistances (sommets/creux fractals regroupés), cassures avec volume, figures de chandeliers (avalements, marteau, étoile filante, étoiles du matin et du soir, trois soldats / corbeaux).

Le poids de chaque famille dépend du **régime de marché** (ADX et percentile de volatilité) : en tendance, la tendance
et le momentum comptent le plus ; en range, ce sont les oscillateurs et la structure. Le score va de −100 à +100 ;
au-delà de ±25 il devient un signal. La **confiance** combine l'intensité du score, l'accord entre familles et la volatilité.

Le **plan de trade** place le stop derrière le support ou la résistance le plus proche (entre 1,2 et 3 ATR, sinon 1,5 ATR),
l'objectif 1 à 1,5 R et l'objectif 2 à 3 R, ramené avant le prochain obstacle s'il est plus proche.

Le calcul est **causal** (le score d'une bougie n'utilise que les bougies précédentes), ce que vérifient les tests :
le backtest mesure donc exactement ce que l'application aurait affiché.

## Données

- **Crypto** : API publique Binance, appelée depuis le navigateur.
- **Forex et or** : fonction serveur `api/forex.js` (relais Yahoo Finance limité aux symboles de l'application), puis en secours
  les taux journaliers de la BCE (Frankfurter, en 1d uniquement).
- Si aucune source ne répond, une **série simulée** est utilisée. Elle est toujours signalée par une pastille « Démo »,
  et elle n'est jamais archivée dans l'historique des signaux ni utilisée pour déclencher une alerte.

Aucune clé n'est nécessaire pour les données. Alertes, journal et historique restent dans le `localStorage` du navigateur.

## Lancer l'application

### Sur Vercel (recommandé)

1. Importer le dépôt dans Vercel avec `ai-market-analyst` comme dossier racine du projet.
2. Ajouter la variable d'environnement `ANTHROPIC_API_KEY` (clé créée sur console.anthropic.com) pour l'analyste IA.
3. Facultatif : `APP_TOKEN` pour exiger un jeton d'accès (à saisir dans Assistant IA › Réglages), afin que des inconnus
   ne consomment pas votre crédit d'API ; `AI_MODEL` pour changer de modèle (par défaut `claude-opus-5-5`).

### En local

```bash
cd ai-market-analyst
npm install
npx vercel dev          # sert la page ET les fonctions /api (forex, IA)
# ou, sans les fonctions serveur (crypto seulement, forex en 1d via la BCE, pas d'IA) :
python3 -m http.server 8000
```

Tests : `npm test`.

## Structure

```
index.html            interface (9 onglets)
css/style.css         thème sombre
js/data.js            marchés, sources de données, série de démonstration
js/indicators.js      SMA, EMA, RSI, MACD, Bollinger, ATR, stochastique, ADX, CCI, Williams %R, ROC
js/engine.js          moteur de signaux, régimes, supports/résistances, figures, plan de trade, backtest
js/outcome.js         issue d'un signal ou d'une position (stop / objectifs)
js/app.js             interface : tableau de bord, analyse, scanner, signaux, backtest, alertes, journal, calculateur, assistant
api/forex.js          relais forex (Yahoo Finance)
api/ai.js             analyste IA (Claude, sortie JSON structurée + conversation)
vendor/               Lightweight Charts (Apache 2.0)
tests/                tests node --test
```

## Coût de l'IA

Chaque clic sur « Demander l'avis de l'IA » ou message de l'assistant est un appel à l'API Anthropic, facturé à
l'usage sur votre compte. L'analyse envoie un contexte compact (quelques milliers de jetons).
