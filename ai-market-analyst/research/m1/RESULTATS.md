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

## 15 minutes, séance de Londres, 5 ans (or, EUR/USD)

Réglages choisis sur déc. 2021 → nov. 2024 (3 ans), vérifiés sur déc. 2024 → nov. 2026 (2 ans).
96 configurations par marché, entrées uniquement pendant la séance de Londres. Détail : `rapport-m15-londres.txt`.

| | XAU/USD | EUR/USD |
|---|---|---|
| Rentables après coûts, période 1 (3 ans) | 0 / 96 | 1 / 96 |
| Rentables après coûts, période 2 (2 ans) | 18 / 96 | 4 / 96 |
| Rentables les 2 périodes | 0 | 1 |
| Robustes (2 périodes, t > 2) | 0 | 0 |

- Or : rien n'est rentable sur les 3 premières années ; les gains de la période 2 (cassure du range
  asiatique) suivent la forte hausse de l'or en 2025-2026 et ne sont pas confirmés sur la période 1.
- EUR/USD : une seule configuration positive les deux périodes (cassure du range asiatique, +0,004 R puis
  +0,023 R par trade, t < 1) : indiscernable du hasard. La cassure du range d'ouverture de Londres repérée
  en M1 ne tient pas sur 5 ans.

## Or en journalier, sept. 2006 → nov. 2026 : suivi de tendance contre achat-conservation

Exposition 1x, spread 0,30 $, financement CFD modélisé (taux USD + 2,5 %/an pour un achat). Détail :
`rapport-or-journalier-20ans.txt`.

| Stratégie | Rendement/an | Pire baisse | Pire année | 1re moitié | 2e moitié |
|---|---|---|---|---|---|
| Achat-conservation, type ETF (0,25 %/an) | +9,1 % | −45,4 % | −28,0 % | +8,4 %/an | +9,7 %/an |
| Achat-conservation, CFD | +4,9 % | −50,8 % | −29,7 % | +4,9 %/an | +4,7 %/an |
| Croisement 50/200 j, acheteur seulement (CFD) | +5,6 % | −44,0 % | −13,8 % | +3,1 %/an | +7,8 %/an |
| Cassure 55 j / sortie 20 j, acheteur seulement (CFD) | +3,9 % | −20,0 % | −7,4 % | +3,1 %/an | +4,7 %/an |
| Versions acheteur / vendeur | −0,7 à −1,2 % | −58 % | −39 % | négatif | faible |

- Le financement overnight d'un CFD coûte environ 4 %/an sur 20 ans : l'achat-conservation rapporte
  +9,1 %/an en ETF contre +4,9 %/an en CFD.
- La cassure 55/20 j (acheteuse seulement) est la plus régulière : pire baisse divisée par 2,5, rendement
  positif sur les deux moitiés, mais plus faible que l'achat-conservation.
- Vendre l'or à découvert a fait perdre de l'argent sur 20 ans dans toutes les variantes.
