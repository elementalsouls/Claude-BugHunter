#!/usr/bin/env bash
# Télécharge 24 mois de bougies M1 : Binance (BTC, ETH) et Dukascopy (or, EUR/USD).
set -uo pipefail
FROM=${FROM:-2024-12}
MONTHS=${MONTHS:-24}
mkdir -p data && cd data
months() { local y=${FROM%-*} m=$((10#${FROM#*-})); for ((k = 0; k < MONTHS; k++)); do printf '%04d-%02d\n' "$y" "$m"; m=$((m + 1)); if ((m > 12)); then m=1; y=$((y + 1)); fi; done; }
for sym in BTCUSDT ETHUSDT; do
  : > "../$sym.csv"
  for ym in $(months); do
    f="$sym-1m-$ym"
    curl -sfL --retry 3 -o "$f.zip" "https://s3-ap-northeast-1.amazonaws.com/data.binance.vision/data/spot/monthly/klines/$sym/1m/$f.zip" && unzip -oq "$f.zip" && cat "$f.csv" >> "../$sym.csv" || echo "manquant : $f"
    rm -f "$f.zip" "$f.csv"
  done
  echo "$sym : $(wc -l < "../$sym.csv") lignes"
done
END=$(date -u -d "${FROM}-01 +${MONTHS} months" +%Y-%m-%d)
for ins in xauusd eurusd; do
  mkdir -p "dk-$ins"
  npx -y dukascopy-node@latest -i "$ins" -from "${FROM}-01" -to "$END" -t m1 -f csv -dir "dk-$ins" -r 3 -fr -bs 10 -bp 300 -s || echo "échec Dukascopy $ins"
  f=$(find "dk-$ins" -name '*.csv' | head -1)
  if [ -n "$f" ]; then mv "$f" "../${ins^^}.csv"; echo "${ins^^} : $(wc -l < "../${ins^^}.csv") lignes"; else echo "${ins^^} : aucune donnée"; fi
done
