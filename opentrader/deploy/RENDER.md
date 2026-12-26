# Héberger OpenTrader gratuitement sur Render (faisable depuis un iPhone)

**Architecture** : Render (offre gratuite) fait tourner l'application ; la base de
données est un schéma `opentrader` isolé dans le projet Supabase existant ;
un workflow GitHub (`opentrader-keepalive`) visite l'application toutes les 5 min
pour éviter la mise en veille.

## Étapes (≈ 5 minutes, dans Safari)
1. Ouvrez <https://render.com/deploy?repo=https://github.com/visoraaiapp-rgb/Claude-BugHunter>
   et connectez-vous **avec GitHub** (aucune carte demandée pour l'offre gratuite).
2. Render lit `render.yaml` et propose le service **opentrader-bughunter**. Remplissez :
   - `DATABASE_URL` : la chaîne de connexion PostgreSQL fournie (format ci-dessous) ;
   - `ADMIN_PASSWORD` : le mot de passe de l'interface (long, lettres et chiffres).
3. Touchez **Deploy Blueprint**. Le premier build prend 5 à 10 minutes.
4. Ouvrez **https://opentrader-bughunter.onrender.com** (ou l'adresse affichée par Render).
   Si l'adresse est différente, créez la variable de dépôt GitHub `OPENTRADER_URL`
   (Settings → Secrets and variables → Actions → Variables) avec cette adresse.

Format de `DATABASE_URL` :
```
postgresql://opentrader.<REF_PROJET>:<MOT_DE_PASSE>@aws-0-<REGION>.pooler.supabase.com:5432/postgres?schema=opentrader&connection_limit=5
```
Le démarrage essaie automatiquement `aws-1-` si `aws-0-` ne répond pas.

## Limites de l'offre gratuite (à connaître)
- 512 Mo de RAM, CPU partagé : suffisant pour quelques bots (l'application consomme ~170 Mo).
- 750 h/mois : assez pour un service allumé en continu.
- Sans le workflow de visite, Render met le service en veille après 15 min sans trafic
  et **les bots s'arrêtent**. GitHub peut retarder les tâches planifiées et les désactive
  après 60 jours sans activité sur le dépôt : relancez-les depuis l'onglet Actions si besoin.
- Render redéploie à chaque modification du dossier `opentrader/` sur `main` (les bots redémarrent).
- L'adresse IP de sortie de Render change : impossible de restreindre les clés API à une IP.
- Supabase (gratuit) met en pause un projet inactif pendant 7 jours ; l'activité des bots l'évite.

## Sécurité
- Connexion en **HTTPS** (fournie par Render).
- Clés API d'échange : **Trade uniquement, jamais Withdraw**. Commencez en paper trading.
- Le rôle PostgreSQL `opentrader` n'a de droits que sur le schéma `opentrader`.
  Pour changer son mot de passe (SQL Editor de Supabase) :
  `alter role opentrader with password 'nouveau';` puis mettez à jour `DATABASE_URL` dans Render.
