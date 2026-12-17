# AI Market Analyst

Application web d'**analyse du forex et de la crypto** qui aide à prendre des décisions :
un moteur de signaux calcule un score, un plan de trade (entrée, stop, objectifs) et un niveau de confiance
pour 21 marchés, et un **analyste IA** relit cette analyse pour rendre un verdict argumenté. L'IA peut être
**gratuite** : analyste local intégré (sans clé), ou offre gratuite de Groq, Gemini ou OpenRouter.

> ⚠️ Outil d'aide à la décision, pas un conseil en investissement. Un signal ou un backtest positif ne garantit
> rien pour la suite ; le trading à effet de levier peut faire perdre plus que la mise.

## Fonctionnalités

| Onglet | Ce qu'il fait |
|---|---|
| **Tableau de bord** | Carte de chaleur du sentiment (score de −100 à +100) des 10 cryptos et 11 paires forex/or, nombre de signaux d'achat/vente, sentiment moyen crypto et forex, meilleures opportunités, plus fortes variations sur 24 h. |
| **Analyse** | Graphique en chandeliers (EMA 20/50/200, Bollinger, RSI, supports/résistances, stop et objectifs tracés, flèches des signaux passés), verdict et jauge, confiance, régime de marché, plan de trade, synthèse multi-unités de temps (15m, 1h, 4h, 1d), raisons du signal, résumé technique par famille d'indicateurs, niveaux clés, figures de chandeliers. |
| **Avis de l'IA** | L'IA reçoit l'analyse de toutes les unités de temps et rend un verdict structuré : ACHAT / VENTE / ATTENDRE, conviction, scénarios haussier et baissier, plan, niveaux clés, conditions d'invalidation, risques. |
| **Scanner** | Tous les marchés sur une unité de temps, triables et filtrables (type, sens, confiance minimale). |
| **Signaux** | Cartes de signaux prêts à l'emploi (entrée, stop, TP1, TP2, R:R) et **historique** des signaux avec leur issue réelle (TP1/TP2 atteint, stop touché, expiré). |
| **Backtest** | Rejoue exactement les signaux que l'application aurait affichés à chaque bougie, sans regard vers le futur : taux de réussite, résultat en R, espérance, profit factor, drawdown, comparaison à l'achat-conservation, courbe et liste des trades. |
| **Alertes** | Prix au-dessus / en dessous, RSI, ou nouveau signal IA ; vérifiées chaque minute, notification du navigateur. |
| **Journal** | Paper trading en un clic depuis un signal, ou position manuelle ; suivi du latent, clôture automatique au stop ou à l'objectif, statistiques, export CSV. |
| **Calculateur** | Taille de position selon le capital et le risque (unités, lots forex, pips), notionnel, marge selon le levier, R:R, taux de réussite minimal. |
| **Assistant IA** | Conversation avec l'IA sur le marché choisi, avec l'analyse technique en contexte. |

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

## Choisir l'IA (gratuite par défaut)

La fonction `api/ai.js` choisit le fournisseur selon les variables d'environnement présentes :

| Variable | Fournisseur | Coût |
|---|---|---|
| *(aucune)* | **Analyste local** intégré : avis rédigé à partir du moteur, réponses aux questions courantes (stop, objectifs, unités de temps, risque, régime) | Gratuit, sans compte, sans appel réseau |
| `GROQ_API_KEY` | Groq, modèle par défaut `llama-3.3-70b-versatile` | Offre gratuite avec quotas |
| `GEMINI_API_KEY` | Google Gemini, modèle par défaut `gemini-2.5-flash` | Offre gratuite avec quotas |
| `OPENROUTER_API_KEY` | OpenRouter, modèle par défaut `meta-llama/llama-3.3-70b-instruct:free` | Modèles « :free » limités en nombre de requêtes |
| `AI_API_KEY` + `AI_BASE_URL` + `AI_MODEL` | Tout service compatible OpenAI (Mistral, Ollama sur votre machine…) | Selon le service |
| `ANTHROPIC_API_KEY` | Claude | Payant, utilisé seulement si aucune clé gratuite n'est définie |

- Les fournisseurs retirent ou renomment souvent leurs modèles gratuits. Si le modèle par défaut n'existe plus,
  le serveur demande au fournisseur la liste de ses modèles et choisit le plus adapté (par exemple le dernier
  « flash » chez Gemini), sans action de votre part.
- Si ce modèle est saturé (erreur 503 ou 429) ou ne répond pas en 32 s, le serveur réessaie aussitôt
  avec une version plus légère de la même famille (par exemple « flash-lite »), pour cet appel seulement.
- `AI_MODEL` impose un modèle précis ; il n'est alors jamais remplacé automatiquement.
- `AI_PROVIDER` force un choix (`groq`, `gemini`, `openrouter`, `custom`, `anthropic` ou `local`).
- Si le fournisseur ne répond pas (quota gratuit épuisé, panne, modèle renommé), **l'analyste local prend le
  relais** et l'interface l'indique.
- Sans fonction serveur (site statique), le navigateur utilise directement l'analyste local.
- Les offres gratuites changent : vérifiez leurs quotas et leurs conditions sur le site de chaque fournisseur.
  Certaines offres gratuites autorisent le fournisseur à réutiliser les données envoyées ; ici, seule l'analyse
  technique du marché est envoyée, aucune donnée personnelle.

## Lancer l'application

### Sur Vercel (recommandé)

1. Importer le dépôt dans Vercel avec `ai-market-analyst` comme dossier racine du projet.
2. Facultatif : ajouter une clé d'IA gratuite (`GROQ_API_KEY` ou `GEMINI_API_KEY`, voir ci-dessus). Sans clé,
   l'analyste local fonctionne déjà.
3. Facultatif : `APP_TOKEN` pour exiger un jeton d'accès (à saisir dans Assistant IA › Réglages), afin que des
   inconnus n'épuisent pas votre quota d'API.

### En local

```bash
cd ai-market-analyst
npm install
npx vercel dev          # sert la page ET les fonctions /api (forex, IA)
# ou, sans les fonctions serveur (crypto, forex en 1d via la BCE, analyste local) :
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
js/localAnalyst.js    analyste local gratuit (avis et réponses sans IA générative)
js/app.js             interface : tableau de bord, analyse, scanner, signaux, backtest, alertes, journal, calculateur, assistant
api/forex.js          relais forex (Yahoo Finance)
api/ai.js             analyste IA : Groq, Gemini, OpenRouter, compatible OpenAI, Claude, ou local
vendor/               Lightweight Charts (Apache 2.0)
tests/                tests node --test
```

## Coût de l'IA

Gratuit avec l'analyste local ou une offre gratuite (dans la limite de ses quotas). Avec Claude, chaque avis ou
message est facturé à l'usage sur votre compte Anthropic. L'analyse envoie un contexte compact (quelques milliers de jetons).
