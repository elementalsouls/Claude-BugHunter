#!/usr/bin/env bash
# Télécharge des bougies : Binance (crypto, M1) et Dukascopy (or, EUR/USD).
# Par défaut 24 mois de M1 ; réglable : FROM=2021-12 MONTHS=60 TF=m15 CRYPTO="" ./download.sh
set -uo pipefail
FROM=${FROM:-2024-12}
MONTHS=${MONTHS:-24}
TF=${TF:-m1}
CRYPTO=${CRYPTO-BTCUSDT ETHUSDT}
DUKA=${DUKA-xauusd eurusd}
mkdir -p data && cd data
months() { local y=${FROM%-*} m=$((10#${FROM#*-})); for ((k = 0; k < MONTHS; k++)); do printf '%04d-%02d\n' "$y" "$m"; m=$((m + 1)); if ((m > 12)); then m=1; y=$((y + 1)); fi; done; }
for sym in $CRYPTO; do
  : > "../$sym.csv"
  for ym in $(months); do
    f="$sym-1m-$ym"
    curl -sfL --retry 3 -o "$f.zip" "https://s3-ap-northeast-1.amazonaws.com/data.binance.vision/data/spot/monthly/klines/$sym/1m/$f.zip" && unzip -oq "$f.zip" && cat "$f.csv" >> "../$sym.csv" || echo "manquant : $f"
    rm -f "$f.zip" "$f.csv"
  done
  echo "$sym : $(wc -l < "../$sym.csv") lignes"
done
END=$(date -u -d "${FROM}-01 +${MONTHS} months" +%Y-%m-%d)
for ins in $DUKA; do
  mkdir -p "dk-$ins"
  npx -y dukascopy-node@latest -i "$ins" -from "${FROM}-01" -to "$END" -t "$TF" -f csv -dir "dk-$ins" -r 3 -fr -bs 10 -bp 300 -s || echo "échec Dukascopy $ins"
  f=$(find "dk-$ins" -name '*.csv' | head -1)
  if [ -n "$f" ]; then mv "$f" "../${ins^^}.csv"; echo "${ins^^} : $(wc -l < "../${ins^^}.csv") lignes"; else echo "${ins^^} : aucune donnée"; fi
done
