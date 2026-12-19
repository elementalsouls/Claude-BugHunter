# Recherche : scalping M1 sur 2 ans

`download.sh` télécharge 24 mois de bougies M1 (Binance : BTCUSDT, ETHUSDT ; Dukascopy : XAUUSD, EURUSD).
`backtest.mjs` teste 144 configurations (Bollinger, repli EMA, Donchian, RSI, cassure du range d'ouverture) :

- réglages jugés sur la 1re année (déc. 2024 → nov. 2025), puis sur la 2e (déc. 2025 → nov. 2026) ;
- entrée à l'ouverture suivante, stop prioritaire dans la même bougie, gaps, spread Capital.com estimé déduit ;
- « robuste » = rentable les deux années avec une statistique t > 2 chaque année ;
- témoin : les mêmes bougies mélangées au hasard, pour compter les faux positifs.

Lancé par le workflow `ai-market-analyst M1 research` (GitHub Actions).
