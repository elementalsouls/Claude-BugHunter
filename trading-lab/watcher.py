#!/usr/bin/env python3
"""Surveillance 24h/24 des portefeuilles « smart money », sans navigateur.

Lit le fichier watchlist.json exporté depuis l'onglet Surveillance de
Trading Lab, interroge Hyperliquid / Polymarket à intervalle régulier et
envoie chaque nouveau mouvement sur Telegram (ou l'affiche dans la console).

Uniquement la bibliothèque standard de Python 3.9+.

    export TELEGRAM_BOT_TOKEN="123456:ABC..."   # facultatif
    export TELEGRAM_CHAT_ID="123456789"          # facultatif
    python3 watcher.py watchlist.json

Options : --once (une seule passe, pratique en cron), --state FICHIER.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

HL_INFO = "https://api.hyperliquid.xyz/info"
PM_TRADES = "https://data-api.polymarket.com/trades"
UA = {"User-Agent": "trading-lab-watcher/1.0", "Content-Type": "application/json"}


def http_json(url: str, body: dict | None = None, timeout: int = 20):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, headers=UA, method="POST" if data else "GET")
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode())


def short(addr: str) -> str:
    return f"{addr[:6]}…{addr[-4:]}"


def hl_events(address: str, since_ms: int) -> list[dict]:
    rows = http_json(HL_INFO, {"type": "userFillsByTime", "user": address,
                               "startTime": since_ms, "aggregateByTime": True})
    out = []
    for f in rows:
        px, sz = float(f["px"]), float(f["sz"])
        out.append({
            "id": f"{f['hash']}-{f.get('tid', f.get('oid'))}",
            "time": int(f["time"]),
            "notional": px * sz,
            "coin": f["coin"], "dir": f.get("dir") or ("Achat" if f["side"] == "B" else "Vente"),
            "px": px, "sz": sz, "closedPnl": float(f.get("closedPnl") or 0),
        })
    return out


def pm_events(address: str, _since_ms: int) -> list[dict]:
    qs = urllib.parse.urlencode({"user": address, "limit": 50})
    out = []
    for t in http_json(f"{PM_TRADES}?{qs}"):
        px, sz = float(t["price"]), float(t["size"])
        out.append({
            "id": f"{t['transactionHash']}-{t['asset']}-{t['side']}",
            "time": int(t["timestamp"]) * 1000,
            "notional": px * sz,
            "title": t.get("title", ""), "outcome": t.get("outcome", ""),
            "side": t["side"], "px": px,
        })
    return out


def format_alert(w: dict, e: dict) -> str:
    who = w.get("label") or short(w["address"])
    usd = f"${e['notional']:,.0f}".replace(",", " ")
    if w["platform"] == "polymarket":
        return f"🎯 {who} — {e['side']} « {e['outcome']} » sur {e['title']} @ {e['px']:.3f} ({usd})"
    pnl = ""
    if e["closedPnl"]:
        pnl = f" · PnL réalisé {e['closedPnl']:+,.0f} $".replace(",", " ")
    return f"🐋 {who} — {e['dir']} {e['coin']} {e['sz']} @ {e['px']} ({usd}){pnl}"


def send_telegram(text: str) -> None:
    token, chat = os.environ.get("TELEGRAM_BOT_TOKEN"), os.environ.get("TELEGRAM_CHAT_ID")
    if not token or not chat:
        return
    data = urllib.parse.urlencode({"chat_id": chat, "text": text, "disable_web_page_preview": "true"}).encode()
    try:
        urllib.request.urlopen(f"https://api.telegram.org/bot{token}/sendMessage", data=data, timeout=15).read()
    except Exception as exc:  # noqa: BLE001 — une alerte ratée ne doit pas arrêter la boucle
        print(f"[telegram] échec : {exc}", file=sys.stderr)


def load_state(path: Path) -> dict:
    try:
        return json.loads(path.read_text())
    except (OSError, ValueError):
        return {}


def poll(cfg: dict, state: dict) -> int:
    min_usd = float(cfg.get("min_notional_usd", 0))
    alerts = 0
    now = int(time.time() * 1000)
    for w in cfg.get("wallets", []):
        addr = w["address"]
        st = state.setdefault(addr.lower(), {"seen": [], "last": 0})
        first = st["last"] == 0
        since = (st["last"] or now - 24 * 3600 * 1000) - 10 * 60 * 1000
        fetch = pm_events if w.get("platform") == "polymarket" else hl_events
        try:
            events = sorted(fetch(addr, since), key=lambda e: e["time"])
        except Exception as exc:  # noqa: BLE001
            print(f"[{w.get('label') or short(addr)}] erreur : {exc}", file=sys.stderr)
            continue
        seen = set(st["seen"])
        for e in events:
            if e["id"] in seen:
                continue
            seen.add(e["id"])
            st["seen"].append(e["id"])
            # premier passage : on mémorise l'historique sans alerter
            if first or e["notional"] < min_usd:
                continue
            msg = format_alert(w, e)
            print(time.strftime("%Y-%m-%d %H:%M:%S"), msg, flush=True)
            send_telegram(msg)
            alerts += 1
        st["seen"] = st["seen"][-2000:]
        st["last"] = now
    return alerts


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("watchlist", type=Path, help="watchlist.json exporté depuis Trading Lab")
    ap.add_argument("--state", type=Path, default=Path(".watcher-state.json"))
    ap.add_argument("--once", action="store_true", help="une seule passe puis quitter")
    args = ap.parse_args()

    cfg = json.loads(args.watchlist.read_text())
    every = max(15, int(cfg.get("interval_seconds", 60)))
    state = load_state(args.state)
    print(f"Surveillance de {len(cfg.get('wallets', []))} portefeuille(s), toutes les {every} s.", flush=True)
    while True:
        poll(cfg, state)
        args.state.write_text(json.dumps(state))
        if args.once:
            break
        time.sleep(every)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        pass
