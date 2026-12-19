# Héberger OpenTrader gratuitement et en permanence

OpenTrader a besoin d'un serveur allumé 24h/24 avec un disque qui conserve les données.
Les offres gratuites qui le permettent sans limite de durée sont des **machines virtuelles** :

| Hébergeur | Offre gratuite permanente | Remarque |
|---|---|---|
| **Oracle Cloud « Always Free »** (recommandé) | VM ARM jusqu'à 4 cœurs / 24 Go RAM, 200 Go disque | Carte bancaire demandée pour vérifier l'identité, aucun débit |
| Google Cloud « Free Tier » | VM e2-micro (1 Go RAM) en us-west1/us-central1/us-east1 | Carte demandée ; RAM juste (le script ajoute 2 Go de swap) |

Render, Koyeb ou Hugging Face sont gratuits mais **mettent l'application en veille** et/ou
**effacent le disque** : les bots s'arrêteraient et les données seraient perdues.

## Étapes (Oracle Cloud)
1. Créez un compte sur <https://www.oracle.com/cloud/free/> (choisissez une région proche, elle ne pourra plus changer).
2. *Compute → Instances → Create instance* : image **Ubuntu 22.04/24.04**, forme **VM.Standard.A1.Flex** (ex. 2 OCPU, 12 Go), ajoutez votre clé SSH.
3. *Networking → Virtual Cloud Network → Security List* : ajoutez une règle d'entrée **TCP 8000** depuis `0.0.0.0/0` (ou uniquement votre IP, plus sûr).
4. Connectez-vous : `ssh ubuntu@<IP_PUBLIQUE>` puis lancez :
   ```bash
   curl -fsSL https://raw.githubusercontent.com/visoraaiapp-rgb/Claude-BugHunter/claude/charming-ritchie-f4sfh3/opentrader/deploy/install-vps.sh | sudo bash -s -- 'MotDePasseAdminRobuste'
   ```
5. Ouvrez `http://<IP_PUBLIQUE>:8000` (le premier build prend 5 à 10 min).

Mise à jour : relancez la même commande. Logs : `sudo docker logs -f opentrader`.
Données (base SQLite) : `/opt/opentrader-data` — sauvegardez ce dossier.

## Sécurité
- L'accès se fait en **HTTP non chiffré** : le mot de passe circule en clair. Mieux :
  limitez le port 8000 à votre IP, ou n'ouvrez pas le port et passez par un tunnel SSH :
  `ssh -L 8000:localhost:8000 ubuntu@<IP>` puis <http://localhost:8000>.
- Clés API d'échange : **trading uniquement, jamais de droit de retrait**, et restriction à l'IP de la VM si l'échange le permet.
- Commencez en paper trading.
