# Résultats : scalping M1, déc. 2024 → nov. 2026 (or, EUR/USD, BTC, ETH)

Données : 1 051 200 bougies M1 par marché (Binance). Coûts : spread Capital.com estimé
(BTC 0,08 %, ETH 0,10 % aller-retour). Détail complet : `rapport-crypto.txt`.

| | BTC/USDT | ETH/USDT |
|---|---|---|
| Configurations testées | 144 | 144 |
| Rentables après coûts, année 1 | 0 | 0 |
| Rentables après coûts, année 2 | 0 | 0 |
| Robustes (2 années, t > 2) | 0 | 0 |

- Avec des stops de 1,5 à 3 ATR M1, le spread coûte 1 à 5 R par trade : aucun signal ne peut compenser.
- Avec des stops plus larges (0,4 % et 0,8 % du prix), toutes les variantes perdent environ le coût du
  spread (−0,1 à −0,26 R par trade), exactement comme sur le témoin aléatoire : aucun avantage mesurable.
- Avant coûts, des gains apparents existent, mais le témoin (bougies mélangées) en montre autant : ce sont
  des effets de la forme des bougies, pas un avantage exploitable.

## Or et EUR/USD (Dukascopy, exécution GitHub Actions du 19/12/2026)

Coûts : or 0,30 $, EUR/USD 0,7 pip aller-retour. Détail complet : `rapport-complet.txt`.

| | XAU/USD | EUR/USD |
|---|---|---|
| Rentables après coûts, année 1 | 14 / 144 | 12 / 144 |
| Rentables après coûts, année 2 | 10 / 144 | 3 / 144 |
| Rentables les 2 années | 2 | 2 |
| Robustes (2 années, t > 2) | 0 | 0 |

- Les meilleures configurations de l'année 1 (cassures du range d'ouverture) s'effondrent en année 2.
- Les 4 configurations rentables les deux années gagnent +0,01 à +0,08 R par trade avec t < 1 :
  statistiquement indiscernable du hasard (avec 144 essais, quelques succès sont attendus par chance).
- Conclusion : aucune stratégie de scalping M1 robuste n'a été trouvée, sur aucun des 4 marchés.
