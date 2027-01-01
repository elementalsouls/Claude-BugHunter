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
| **Analyse** | Graphique en chandeliers (EMA 20/50/200, Bollinger, RSI, supports/résistances, stop et objectifs tracés, flèches des signaux passés), verdict et jauge, confiance, régime de marché, plan de trade, synthèse multi-unités de temps (1m, 15m, 1h, 4h, 1d), raisons du signal, résumé technique par famille d'indicateurs, niveaux clés, figures de chandeliers. |
| **Avis de l'IA** | L'IA reçoit l'analyse de toutes les unités de temps et rend un verdict structuré : ACHAT / VENTE / ATTENDRE, conviction, scénarios haussier et baissier, plan, niveaux clés, conditions d'invalidation, risques. |
| **Scanner** | Tous les marchés sur une unité de temps, triables et filtrables (type, sens, confiance minimale). |
| **Signaux** | Cartes de signaux prêts à l'emploi (entrée, stop, TP1, TP2, R:R) et **historique** des signaux avec leur issue réelle (TP1/TP2 atteint, stop touché, expiré). |
| **Backtest** | Rejoue exactement les signaux que l'application aurait affichés à chaque bougie, sans regard vers le futur : taux de réussite, résultat en R, espérance, profit factor, drawdown, comparaison à l'achat-conservation, courbe et liste des trades. |
| **Alertes** | Prix au-dessus / en dessous, RSI, nouveau signal IA, ou **stratégie 55/20 journalière** (or, achat uniquement : entrée sur clôture au-dessus du plus haut 55 jours, sortie sur clôture sous le plus bas 20 jours, état « investi / hors marché » affiché) ; vérifiées chaque minute, notification du navigateur. |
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
- **Or en temps réel** : si les identifiants Capital.com sont configurés dans Vercel (`CAPITAL_API_KEY`, `CAPITAL_IDENTIFIER`,
  `CAPITAL_PASSWORD`), `api/forex.js` sert le prix au comptant « GOLD » de Capital.com (médian bid/ask, toutes unités
  de temps de 1m à 1d). Lecture seule, session réutilisée, cache 10 s en 1m. Sans identifiants ou en cas d'échec :
  Yahoo (contrat à terme GC=F, environ 10 minutes de retard).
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
- Plusieurs clés gratuites se secourent : le premier fournisseur configuré (ordre Groq, Gemini, OpenRouter,
  compatible OpenAI) répond, et s'il échoue ou dépasse son temps, le suivant prend le relais dans la même requête
  (par exemple Groq puis Gemini). `AI_MODEL` et `AI_BASE_URL` ne concernent que le premier.
- `AI_PROVIDER` force un choix (`groq`, `gemini`, `openrouter`, `custom`, `anthropic` ou `local`), sans secours.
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

## Trading automatique sur Capital.com

> ⚠️ Ces ordres engagent de l'argent réel dès que le compte réel est activé. Les signaux sont issus d'une analyse
> technique ; ils peuvent perdre, et les CFD sont à effet de levier. Commencez par le compte **démo**.

`api/autotrade.js` exécute sur votre compte Capital.com les signaux **« Achat fort »** et **« Vente forte »**
(score ≥ +55 ou ≤ −55) et seulement eux :

- les bougies viennent de Capital.com (les prix que vous tradez) et passent par le même moteur que l'application ;
- seule la dernière bougie **close** compte, et un signal n'est exécuté qu'à son apparition : il doit être
  repassé sous ±25 avant de pouvoir se redéclencher ;
- chaque signal ouvre **deux positions de demi-taille** avec le **même stop** : l'une vise **TP1** (1,5 R),
  l'autre **TP2** (3 R ou avant l'obstacle suivant). Les distances du stop et des objectifs sont exactement
  celles du plan de l'application, appliquées au prix d'exécution réel ;
- la taille totale risque `RISK_PERCENT` % du solde si le stop est touché (devise de cotation convertie dans
  celle du compte) ; si la demi-taille est sous le minimum du courtier, une seule position vise TP2 ; si même la
  taille minimale dépasse le risque voulu, le trade est ignoré ;
- jamais deux expositions sur un même marché, et au plus `MAX_OPEN_MARKETS` marchés ouverts.

Les signaux de l'application (Binance / Yahoo) et ceux du robot (Capital.com) peuvent légèrement différer, car
les flux de prix ne sont pas identiques.

### Mise en route

1. Sur Capital.com : activez la double authentification, puis **Paramètres > Intégrations API > Générer une clé**
   (choisissez un mot de passe propre à la clé).
2. Sur Vercel, projet `ai-market-analyst` > **Settings > Environment Variables** :

   | Variable | Valeur |
   | --- | --- |
   | `CAPITAL_API_KEY` | la clé d'API |
   | `CAPITAL_IDENTIFIER` | l'e-mail du compte Capital.com |
   | `CAPITAL_PASSWORD` | le mot de passe **de la clé d'API** |
   | `CRON_SECRET` | une longue chaîne aléatoire (protège l'adresse `/api/autotrade`) |
   | `CAPITAL_ENV` | `demo` (défaut) ; `live` pour le compte réel |
   | `AUTOTRADE_ENABLED` | `true` pour envoyer les ordres ; sinon simulation (le rapport dit ce qui serait fait) |
   | `RISK_PERCENT` | risque par signal en % du solde (défaut 1, plafonné à 5) |
   | `MAX_OPEN_MARKETS` | nombre maximal de marchés ouverts (défaut 5) |
   | `CAPITAL_ACCOUNT_ID` | facultatif, sous-compte à utiliser |
   | `COPY_ENABLED` | copie automatique du meilleur trader du jour (Hyperliquid → Capital.com) en marche par défaut ; `false` pour la désactiver. **Seule la copie passe des ordres** : le robot or 1h et la 55/20 ne sont plus lancés |
   | `COPY_MAX_EXPOSURE` | exposition totale maximale de la copie, en % du solde (défaut 100) |
   | `COPY_STOP_PCT` | stop de protection de chaque position copiée, en % du prix (défaut 10) |
   | `COPY_MAX_IDLE_MIN` | un trader sans aucun trade exécuté depuis plus de ce nombre de minutes n'est jamais choisi (défaut 120 = 2 h) |
   | `COPY_MIN_ACCOUNT` | valeur minimale du compte du trader copié, en USD (défaut 10 000) |
   | `ROBOT_1H_ENABLED` | robot **or 1h** en marche par défaut (or uniquement, signaux forts 1h sans seuil de conviction) ; `false` pour le désactiver |
   | `ROBOT_RISK_PERCENT` | risque par trade du robot or 1h en % du solde (défaut 0,5) |
   | `SUPABASE_URL` / `SUPABASE_SECRET_KEY` | facultatif : chaque ordre est aussi écrit dans la table privée `ama_robot_orders`, lue chaque heure par une tâche planifiée Claude qui envoie la notification |
   | `STRAT5520_EXPOSURE` | stratégie 55/20 : valeur de la position en % du solde (défaut 100 = sans levier, plafonné à 200) |
   | `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | facultatifs : message Telegram à chaque ordre (robot 1h, stratégie 55/20, « Suivre le plan analyste IA ») ; bouton « Envoyer un message test » dans l'onglet Robot |

   Puis redéployez.
3. Planification 24 h/24 : un service comme cron-job.org appelle `/api/autotrade` chaque minute avec l'en-tête
   `Authorization: Bearer <CRON_SECRET>` (recommandé). À défaut, le workflow `.github/workflows/ai-market-analyst-autotrade.yml` appelle
   `/api/autotrade` chaque minute pendant 5 h 45, puis se relance lui-même ; une planification horaire le relance
   s'il s'est arrêté. Dans GitHub, **Settings > Secrets and variables > Actions**, créez le secret
   `AUTOTRADE_CRON_SECRET` avec la même valeur que `CRON_SECRET`, puis lancez-le une fois (**Actions > Run workflow**).
   Un signal ne change qu'à la clôture d'une bougie : l'analyse complète n'a lieu que dans les 6 minutes qui
   suivent chaque clôture ; les autres appels répondent aussitôt (`?force=1` force une analyse).
4. Bouton marche / arrêt : onglet **Robot** de l'application. Saisissez une fois `CRON_SECRET` (gardé sur
   l'appareil), puis **Démarrer** ou **Arrêter le robot**. L'état est conservé dans votre compte Capital.com sous la
   forme d'une liste de suivi nommée « Robot IA actif » (la supprimer arrête aussi le robot). `AUTOTRADE_ENABLED`
   reste l'interrupteur général : à `false`, aucun ordre n'est envoyé même si le robot est en marche.
5. Stratégie 55/20 sur l'or (journalier, achat uniquement) : second bouton de l'onglet **Robot**, indépendant du
   premier (liste de suivi « Strategie 5520 »). Vérifiée à la minute 2 de chaque heure : achat quand la
   clôture journalière dépasse le plus haut des 55 jours précédents, fermeture de cette position quand elle passe
   sous le plus bas des 20 jours précédents. Position sans objectif, avec un stop de protection 3 % sous le plus bas
   20 jours, remonté chaque jour (jamais descendu) : c'est ainsi que le robot reconnaît sa position (n'ouvrez pas à la
   main d'achat sur l'or sans objectif). Tant qu'elle est en marche, le robot 1h ne trade plus l'or. Elle suit aussi
   `AUTOTRADE_ENABLED`. Les ordres passent quand le marché de l'or est ouvert (un signal du vendredi s'exécute à la
   réouverture du dimanche soir).
6. Suivi : chaque exécution écrit son rapport dans les journaux de la fonction (Vercel > Logs).

### Suivre le plan analyste IA (ordre manuel)

Onglet **Analyse**, bouton **Suivre le plan analyste IA** : après confirmation (marché, sens, entrée, stop, objectifs,
et avis de l'IA s'il a été demandé), `api/trade.js` passe le plan affiché sur le compte Capital.com réglé dans Vercel :
deux positions de demi-taille, stop et objectifs aux niveaux du plan, taille pour risquer `RISK_PERCENT` % du solde.
Même clé que l'onglet Robot (`CRON_SECRET`). Refus si `AUTOTRADE_ENABLED` n'est pas `true` (simulation), si une
position est déjà ouverte sur ce marché, si le marché est fermé ou si le prix a déjà dépassé le stop ou l'objectif 1.
La position est aussi notée dans le Journal.

### Backtest du robot

Onglet **Robot > Backtest du robot** : rejoue exactement les règles du robot sur 1 an à 2 ans d'historique 1h
des 21 marchés (`api/history.js` : Binance pour la crypto, Yahoo Finance pour le forex et l'or). Taux de réussite,
rendement, drawdown, profit factor, TP1 / TP2 atteints, résultat par marché, courbe du capital. Spread déduit ;
frais overnight et glissement non simulés. Un résultat passé ne garantit rien.

Ordre conseillé : démo en simulation, démo avec `AUTOTRADE_ENABLED=true` pendant quelques jours, puis
`CAPITAL_ENV=live`.

## Structure

```
index.html            interface (9 onglets)
css/style.css         thème sombre
js/data.js            marchés, sources de données, série de démonstration
js/indicators.js      SMA, EMA, RSI, MACD, Bollinger, ATR, stochastique, ADX, CCI, Williams %R, ROC
js/engine.js          moteur de signaux, régimes, supports/résistances, figures, plan de trade, backtest
js/outcome.js         issue d'un signal ou d'une position (stop / objectifs)
js/localAnalyst.js    analyste local gratuit (avis et réponses sans IA générative)
js/strategy5520.js    stratégie de cassure 55/20 journalière (achat seul) pour l'alerte
api/trade.js          ordre manuel « Suivre le plan analyste IA » sur Capital.com
js/app.js             interface : tableau de bord, analyse, scanner, signaux, backtest, alertes, journal, calculateur, assistant
api/forex.js          relais forex (Yahoo Finance ; or en temps réel via Capital.com)
api/ai.js             analyste IA : Groq, Gemini, OpenRouter, compatible OpenAI, Claude, ou local
api/autotrade.js      trading automatique Capital.com (signaux forts uniquement)
api/history.js        historique 1h long (1 à 2 ans) pour le backtest du robot
js/robotBacktest.js   backtest aux règles exactes du robot (signaux forts, TP1 / TP2, portefeuille)
api/robot.js          bouton marche / arrêt du robot, état du compte et positions
js/autotrade.js       logique du robot : signal neuf, taille selon le risque, ordres TP1 / TP2
icons/, manifest.webmanifest  logo, icônes et installation sur l'écran d'accueil
vendor/               Lightweight Charts (Apache 2.0)
tests/                tests node --test
```

## Coût de l'IA

Gratuit avec l'analyste local ou une offre gratuite (dans la limite de ses quotas). Avec Claude, chaque avis ou
message est facturé à l'usage sur votre compte Anthropic. L'analyse envoie un contexte compact (quelques milliers de jetons).

## Copie automatique du meilleur trader du jour

- Source : classement officiel public de Hyperliquid (`stats-data.hyperliquid.xyz`) et positions publiques de chaque adresse (`api.hyperliquid.xyz/info`).
- Chaque jour à minuit (Paris) et après chaque trade perdant du trader copié : nouvelle recherche (le même trader peut être reconduit). Les traders sans trade exécuté depuis plus de 2 h sont écartés, et le trader copié est retiré (nouvelle recherche) dès qu'il reste inactif plus de 2 h.
- Positions reproduites sur Capital.com au même poids que chez le trader, avec stop de protection ; les autres positions du compte ne sont jamais touchées.
- État dans Supabase : exécutez une fois `supabase/copy-trading.sql` dans Supabase > SQL Editor.
- Onglets **Copie trader** et **Podium** dans l'application.
