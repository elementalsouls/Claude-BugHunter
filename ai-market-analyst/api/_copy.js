// Moteur de copie automatique du meilleur trader du jour (classement officiel Hyperliquid) vers Capital.com.
// Appelé chaque minute par /api/autotrade (cron-job.org). État dans Supabase (tables privées ama_copy_*).
//
// Chaque jour (minuit, heure de Paris) et après chaque trade perdant du trader copié, nouvelle recherche :
// meilleurs gains du jour au classement officiel, parmi les comptes d'au moins COPY_MIN_ACCOUNT USD
// gagnants aussi sur le mois, avec au moins une position ouverte sur un marché disponible chez Capital.com.
// Le même trader peut être reconduit. Ses positions copiables sont reproduites au même poids
// (valeur de la position / valeur de son compte), plafonnées au total à COPY_MAX_EXPOSURE % du solde,
// chacune avec un stop de protection à COPY_STOP_PCT % (garanti si le compte l'impose).
// Les positions de copie sont repérées par leur dealId (table ama_copy_positions) : les autres positions
// du compte ne sont jamais touchées.

import {
  ranking, copyablePositions, signature, targetNotionals, firstLoss, reconcile, parisDay, shortAddress, WINDOWS,
} from '../js/copytrade.js';
import { openPosition, minStopDistance, minGuaranteedDistance } from '../js/autotrade.js';
import { readConfig, connect, conversion, telegram, supabaseKeyProblem } from './autotrade.js';

const LEADERBOARD = 'https://stats-data.hyperliquid.xyz/Mainnet/leaderboard';
const HL_INFO = 'https://api.hyperliquid.xyz/info';
const num = (x, d = 0) => (Number.isFinite(+x) && String(x).trim() !== '' ? +x : d);

export function copyConfig(env = process.env) {
  return {
    enabled: env.COPY_ENABLED !== 'false',
    maxExposurePct: Math.min(Math.max(num(String(env.COPY_MAX_EXPOSURE || '').replace(',', '.'), 100), 5), 200),
    stopPct: Math.min(Math.max(num(String(env.COPY_STOP_PCT || '').replace(',', '.'), 10), 1), 50),
    minAccount: Math.max(num(env.COPY_MIN_ACCOUNT, 10000), 0),
    maxIdleMin: Math.max(num(env.COPY_MAX_IDLE_MIN, 120), 1), // trader écarté s'il n'a rien exécuté depuis plus de 2 h
  };
}

// ---------- Hyperliquid (données publiques officielles) ----------
let lbCache = null; // { at, rows } : classement gardé 10 min par instance
export async function leaderboard(now = Date.now()) {
  if (lbCache && now - lbCache.at < 10 * 60e3) return lbCache.rows;
  const r = await fetch(LEADERBOARD, { signal: AbortSignal.timeout(25000) });
  if (!r.ok) throw new Error(`classement Hyperliquid indisponible (${r.status})`);
  const j = await r.json();
  const rows = j.leaderboardRows || [];
  if (!rows.length) throw new Error('classement Hyperliquid vide');
  lbCache = { at: now, rows };
  return rows;
}
export const resetLeaderboardCache = () => { lbCache = null; };

export async function hlInfo(body) {
  const r = await fetch(HL_INFO, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error(`Hyperliquid ${body.type} : erreur ${r.status}`);
  return r.json();
}

// ---------- Supabase (tables privées, clé secrète côté serveur) ----------
export function sbConf(env = process.env) {
  const url = String(env.SUPABASE_URL || '').trim().replace(/^["']|["']$/g, '').replace(/\/+$/, '').replace(/\/rest\/v1$/, '');
  const key = String(env.SUPABASE_SECRET_KEY || '').trim().replace(/^["']|["']$/g, '').replace(/^Bearer\s+/i, '').replace(/\s+/g, '');
  if (!url || !key) return { error: 'SUPABASE_URL ou SUPABASE_SECRET_KEY absent dans Vercel' };
  const bad = supabaseKeyProblem(key, url);
  return bad ? { error: `Supabase : ${bad}` } : { url, key };
}

async function sb(env, method, path, body, prefer) {
  const c = sbConf(env);
  if (c.error) throw new Error(c.error);
  const headers = { apikey: c.key, 'Content-Type': 'application/json' };
  if (c.key.startsWith('eyJ')) headers.Authorization = `Bearer ${c.key}`;
  if (prefer) headers.Prefer = prefer;
  const r = await fetch(`${c.url}/rest/v1/${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(8000) });
  const txt = await r.text();
  if (!r.ok) throw new Error(`Supabase ${method} ${path.split('?')[0]} : ${r.status} ${txt.slice(0, 120)}`);
  return txt ? JSON.parse(txt) : null;
}

export const loadState = async (env) => (await sb(env, 'GET', 'ama_copy_state?id=eq.1&select=*'))?.[0] || null;
export const saveState = (env, st) => sb(env, 'POST', 'ama_copy_state', { ...st, id: 1, updated_at: new Date().toISOString() }, 'resolution=merge-duplicates,return=minimal');
export const loadCopies = async (env) => (await sb(env, 'GET', 'ama_copy_positions?select=*&order=opened_at.asc')) || [];
export const loadHistory = async (env, limit = 200) => (await sb(env, 'GET', `ama_copy_history?select=*&order=selected_at.desc&limit=${limit}`)) || [];

async function historyAddPnl(env, trader, pnl) {
  if (!trader || !Number.isFinite(pnl)) return;
  const [h] = (await sb(env, 'GET', `ama_copy_history?trader=eq.${trader}&ended_at=is.null&select=id,copy_pnl,trades&order=selected_at.desc&limit=1`)) || [];
  if (h) await sb(env, 'PATCH', `ama_copy_history?id=eq.${h.id}`, { copy_pnl: +(num(h.copy_pnl) + pnl).toFixed(2), trades: num(h.trades) + 1 });
}

const floorTo = (x, step) => { const d = Math.max(0, -Math.floor(Math.log10(step))); return +(Math.floor(x / step + 1e-9) * step).toFixed(d); };
const fmt = (x) => (Number.isFinite(x) ? x.toLocaleString('fr-FR', { maximumFractionDigits: 2 }) : '—');
const usd = (x) => `${x >= 0 ? '+' : ''}${Math.round(x).toLocaleString('fr-FR')} $`;

/** Podium officiel (3 meilleurs par fenêtre) et candidats du jour, à partir du classement. */
export function podiumFrom(rows, minAccount) {
  const podium = Object.fromEntries(Object.keys(WINDOWS).map((w) => [w, ranking(rows, w, { minAccount, n: 3 })]));
  return { podium, candidates: ranking(rows, 'day', { minAccount, n: 20 }) };
}

/**
 * Choisit le meilleur trader du jour ACTIF (au moins une exécution sur Hyperliquid depuis moins de
 * maxIdleMin minutes) qui a une position copiable ; à défaut, le premier trader actif. Les traders
 * inactifs depuis plus de 2 h (par défaut) ne sont jamais choisis.
 */
export async function pickTrader(candidates, { now = Date.now(), maxIdleMin = 120, skipped = [] } = {}) {
  let fallback = null;
  for (const c of candidates.slice(0, 20)) {
    let s; let fills;
    try {
      [s, fills] = await Promise.all([
        hlInfo({ type: 'clearinghouseState', user: c.address }),
        hlInfo({ type: 'userFillsByTime', user: c.address, startTime: now - maxIdleMin * 60e3 }),
      ]);
    } catch { continue; }
    const lastTrade = Math.max(0, ...(fills || []).map((f) => +f.time || 0));
    if (!lastTrade || now - lastTrade > maxIdleMin * 60e3) { skipped.push(c.address); continue; }
    const cp = copyablePositions(s);
    if (cp.accountValue > 0 && cp.positions.length) return { trader: c, state: s, cp, lastTrade };
    if (!fallback && cp.accountValue > 0) fallback = { trader: c, state: s, cp, lastTrade };
  }
  return fallback;
}

/**
 * Un passage de copie. force : recherche immédiate d'un trader ; dry : aucun ordre, aucune écriture.
 */
export async function runCopy(env = process.env, { now = Date.now(), reselect = false, dry = false } = {}) {
  const cfg = copyConfig(env);
  const out = { statut: '', actions: [] };
  if (!cfg.enabled) return { ...out, statut: 'désactivée (COPY_ENABLED=false)' };
  const conf = sbConf(env);
  if (conf.error) return { ...out, statut: `non configurée : ${conf.error}` };

  const st = (await loadState(env)) || { active: true };
  if (st.active === false && !reselect) return { ...out, statut: 'arrêtée (bouton de l\'application)', trader: st.trader };

  // Podium et candidats : rafraîchis toutes les 30 min, et avant toute recherche (10 min au plus).
  const refresh = async () => {
    const p = podiumFrom(await leaderboard(now), cfg.minAccount);
    Object.assign(st, { podium: p.podium, candidates: p.candidates, podium_at: new Date(now).toISOString(), candidates_at: new Date(now).toISOString() });
  };
  if (!st.podium_at || now - Date.parse(st.podium_at) > 30 * 60e3) await refresh();

  // Faut-il chercher un nouveau trader ?
  let reason = reselect ? 'recherche demandée depuis l\'application' : null;
  if (!reason && !st.trader) reason = 'premier choix';
  if (!reason && st.selected_day !== parisDay(now)) reason = 'nouveau jour';
  if (!reason) {
    const since = num(st.last_fill_ms, Date.parse(st.selected_at) || now);
    const fills = await hlInfo({ type: 'userFillsByTime', user: st.trader, startTime: since + 1 });
    // Une même perte est souvent exécutée en plusieurs morceaux : une seule recherche par marché et par demi-heure.
    const fresh = fills.filter((f) => !(f.coin === st.last_loss_coin && f.time - num(st.last_loss_ms) < 30 * 60e3));
    const loss = firstLoss(fresh, since);
    if (fills.length) st.last_fill_ms = Math.max(since, ...fills.map((f) => f.time));
    if (loss) Object.assign(st, { last_loss_coin: loss.coin, last_loss_ms: loss.time });
    if (loss) reason = `trade perdant du trader copié (${loss.coin}, ${usd(loss.pnl)})`;
    // Trader copié sans aucun trade exécuté depuis plus de 2 h : retiré, nouvelle recherche.
    if (fills.length) st.last_trade_ms = Math.max(num(st.last_trade_ms), ...fills.map((f) => f.time));
    const lastTrade = num(st.last_trade_ms, Date.parse(st.selected_at) || now);
    if (!reason && now - lastTrade > cfg.maxIdleMin * 60e3) {
      reason = `trader copié inactif depuis plus de ${cfg.maxIdleMin >= 60 && cfg.maxIdleMin % 60 === 0 ? `${cfg.maxIdleMin / 60} h` : `${cfg.maxIdleMin} min`} (dernier trade à ${new Date(lastTrade).toLocaleTimeString('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' })})`;
      out.inactif = { trader: st.trader, dernier_trade: new Date(lastTrade).toISOString() };
    }
  }

  let picked = null;
  const previous = st.trader;
  if (reason) {
    if (!st.candidates_at || now - Date.parse(st.candidates_at) > 10 * 60e3) await refresh();
    const skipped = [];
    picked = await pickTrader(st.candidates || [], { now, maxIdleMin: cfg.maxIdleMin, skipped });
    if (skipped.length) out.inactifs_ecartes = skipped.length;
    if (!picked) {
      out.statut = `aucun trader actif (exécution depuis moins de ${cfg.maxIdleMin} min) et copiable trouvé pour l'instant : nouvelle recherche au prochain passage`;
      st.last_error = out.statut;
      if (!dry) await saveState(env, st);
      return out;
    }
    const t = picked.trader;
    Object.assign(st, {
      trader: t.address, trader_name: t.name, trader_stats: { accountValue: t.accountValue, day: t.day, week: t.week, month: t.month, allTime: t.allTime },
      selected_at: new Date(now).toISOString(), selected_day: parisDay(now), reason, last_fill_ms: now, last_trade_ms: picked.lastTrade, last_error: null,
    });
    out.recherche = { raison: reason, trader: t.address, reconduit: t.address === previous, dernier_trade: new Date(picked.lastTrade).toISOString(), inactifs_ecartes: skipped.length };
    if (!dry) {
      if (t.address !== previous) {
        if (previous) await sb(env, 'PATCH', `ama_copy_history?trader=eq.${previous}&ended_at=is.null`, { ended_at: new Date(now).toISOString(), reason_end: reason });
        await sb(env, 'POST', 'ama_copy_history', { trader: t.address, trader_name: t.name, stats: st.trader_stats, reason_start: reason, selected_at: st.selected_at }, 'return=minimal');
      }
      await telegram(env, `Copie trader — ${t.address === previous ? 'trader RECONDUIT' : 'NOUVEAU trader copié'} (${reason}) : ${t.address} · gains du jour ${usd(t.day.pnl)} (${(t.day.roi * 100).toFixed(1)} %), mois ${usd(t.month.pnl)}, compte ${usd(t.accountValue).replace('+', '')}. Positions copiables : ${picked.cp.positions.map((p) => `${p.coin} ${p.direction === 'BUY' ? 'achat' : 'vente'}`).join(', ') || 'aucune pour l\'instant'}.`);
    }
  }

  const state = picked?.state || await hlInfo({ type: 'clearinghouseState', user: st.trader });
  const cp = picked?.cp || copyablePositions(state);
  const sig = signature(cp.positions);
  Object.assign(out, { trader: st.trader, positions_trader: cp.positions.map((p) => `${p.coin} ${p.direction === 'BUY' ? 'achat' : 'vente'}`), signature: sig });
  const changed = !!(reselect || picked || sig !== st.signature);
  const need = changed || Math.floor(now / 60e3) % 15 === 0; // sinon contrôle des stops toutes les 15 min
  if (!need) {
    out.statut = `en marche : copie de ${shortAddress(st.trader)}, aucune position à modifier`;
    if (!dry) await saveState(env, st);
    return out;
  }

  // Mise à jour des positions de copie sur Capital.com
  try {
    const r = await syncCapital(env, st, cp, cfg, { dry, notify: changed });
    out.actions = r.actions;
    out.compte = { solde: r.balance, disponible: r.available, devise: r.currency };
    st.signature = sig;
    out.statut = `en marche : copie de ${shortAddress(st.trader)}${r.actions.length ? `, ${r.actions.length} action(s)` : ', positions à jour'}`;
  } catch (e) {
    st.last_error = e.message;
    out.statut = `erreur : ${e.message}`;
  }
  if (!dry) await saveState(env, st);
  return out;
}

/** Rapproche les positions de copie (Capital.com) des positions du trader. */
export async function syncCapital(env, st, cp, cfg, { dry = false, notify = true } = {}) {
  const acfg = readConfig(env);
  const simulate = dry || !acfg.enabled;
  const { cap, sess } = await connect(env, acfg);
  const { j: accs } = await cap.req('GET', '/accounts');
  const acc = (accs.accounts || []).find((a) => a.accountId === (acfg.accountId || sess.currentAccountId)) || accs.accounts?.[0];
  const balance = num(acc?.balance?.balance, num(sess.accountInfo?.balance));
  let available = num(acc?.balance?.available, balance);
  const currency = acc?.currency || sess.currencyIsoCode;
  const actions = [];

  const { j: pos } = await cap.req('GET', '/positions');
  const live = new Map((pos.positions || []).map((p) => [p.position?.dealId, p]));
  let ours = await loadCopies(env);
  // Positions de copie fermées par leur stop (ou à la main) : résultat estimé ajouté à l'historique.
  for (const o of ours.filter((x) => !live.has(x.deal_id))) {
    actions.push({ action: 'fermée hors robot (stop ou manuel)', marche: o.coin, resultat_estime: num(o.upl) });
    if (!dry) { await historyAddPnl(env, o.trader, num(o.upl)); await sb(env, 'DELETE', `ama_copy_positions?deal_id=eq.${encodeURIComponent(o.deal_id)}`); }
  }
  ours = ours.filter((x) => live.has(x.deal_id));
  for (const o of ours) {
    o.upl = num(live.get(o.deal_id)?.position?.upl);
    if (!dry) await sb(env, 'PATCH', `ama_copy_positions?deal_id=eq.${encodeURIComponent(o.deal_id)}`, { upl: o.upl });
  }

  const targets = targetNotionals(cp.positions, cp.accountValue, balance, { maxExposurePct: cfg.maxExposurePct });
  const { close, open } = reconcile(ours, targets);

  for (const o of close) {
    const a = { action: 'fermeture', marche: o.coin, sens: o.direction, raison: 'le trader copié n\'a plus cette position' };
    actions.push(a);
    if (simulate) { a.statut = 'simulation'; continue; }
    try {
      const { j: d } = await cap.req('DELETE', `/positions/${o.deal_id}`);
      const { j: c } = await cap.req('GET', `/confirms/${d.dealReference}`);
      a.statut = c.dealStatus; a.resultat_estime = num(o.upl);
      if (c.dealStatus === 'ACCEPTED') {
        await historyAddPnl(env, o.trader, num(o.upl));
        await sb(env, 'DELETE', `ama_copy_positions?deal_id=eq.${encodeURIComponent(o.deal_id)}`);
        await telegram(env, `Copie trader — FERMETURE ${o.coin} (${o.direction === 'BUY' ? 'achat' : 'vente'}) : le trader ${shortAddress(o.trader)} n'a plus cette position. Résultat estimé ${fmt(num(o.upl))} ${currency}.`);
      }
    } catch (e) { a.erreur = e.message; }
  }

  for (const t of open) {
    const a = { action: 'ouverture', marche: t.coin, epic: t.epic, sens: t.direction, montant: +t.amount.toFixed(2) };
    actions.push(a);
    try {
      let md;
      try { ({ j: md } = await cap.req('GET', `/markets/${t.epic}`)); } catch (e) { a.erreur = e.status === 404 ? 'marché absent chez Capital.com' : e.message; continue; }
      if (md.snapshot?.marketStatus !== 'TRADEABLE') { a.erreur = `marché ${md.snapshot?.marketStatus}`; continue; }
      const rules = md.dealingRules || {};
      const price = t.direction === 'BUY' ? md.snapshot.offer : md.snapshot.bid;
      const conv = await conversion(cap, md.instrument?.currency, currency);
      const step = rules.minSizeIncrement?.value || 0.01;
      let size = floorTo(t.amount / (price * conv * (md.instrument?.lotSize || 1)), step);
      if (rules.maxDealSize?.value && size > rules.maxDealSize.value) size = floorTo(rules.maxDealSize.value, step);
      if (!size || size < (rules.minDealSize?.value || 0)) { a.erreur = `montant trop petit pour la taille minimale de Capital.com (${rules.minDealSize?.value})`; continue; }
      const mf = md.instrument?.marginFactorUnit === 'PERCENTAGE' && md.instrument?.marginFactor ? md.instrument.marginFactor / 100 : 0.5;
      const margin = size * price * conv * (md.instrument?.lotSize || 1) * mf;
      if (margin > available) { a.erreur = `marge disponible insuffisante (${fmt(available)} ${currency} disponibles, ${fmt(margin)} nécessaires)`; continue; }
      const dist = Math.max(price * cfg.stopPct / 100, minStopDistance(rules, price) * 1.05, minGuaranteedDistance(rules, price) * 1.05);
      const dec = md.snapshot.decimalPlacesFactor ?? 2;
      const stopLevel = +(t.direction === 'BUY' ? price - dist : price + dist).toFixed(dec);
      Object.assign(a, { taille: size, stop: stopLevel });
      if (simulate) { a.statut = 'simulation'; continue; }
      const o = await openPosition(cap, { epic: t.epic, direction: t.direction, size, stopLevel }, { rules, price });
      const { j: c } = await cap.req('GET', `/confirms/${o.dealReference}`);
      a.statut = c.dealStatus;
      if (c.dealStatus !== 'ACCEPTED') { a.erreur = `refusé par Capital.com : ${c.reason || c.dealStatus}`; continue; }
      available -= margin;
      const dealId = c.affectedDeals?.[0]?.dealId || c.dealId;
      await sb(env, 'POST', 'ama_copy_positions', { deal_id: dealId, coin: t.coin, epic: t.epic, direction: t.direction, size, amount: a.montant, entry: c.level, trader: st.trader, upl: 0 }, 'return=minimal');
      await telegram(env, `Copie trader — OUVERTURE ${t.coin} ${t.direction === 'BUY' ? 'ACHAT' : 'VENTE'} exécutée à ${fmt(c.level)}, taille ${size} (≈ ${fmt(t.amount)} ${currency}), stop ${fmt(stopLevel)}${o.guaranteedStop ? ' (garanti)' : ''}. Copie de ${shortAddress(st.trader)}.`);
    } catch (e) { a.erreur = e.message; }
  }
  // Échecs signalés seulement quand les positions du trader changent (pas toutes les 15 min).
  for (const a of actions.filter((x) => notify && x.erreur && x.action === 'ouverture' && !simulate)) {
    await telegram(env, `Copie trader — OUVERTURE ${a.marche} non passée : ${a.erreur}.`);
  }
  return { actions, balance, available, currency };
}
