// Logique serveur partagée par les fonctions Vercel : authentification,
// configuration, alertes 24h/24 et copy-trading vers Capital.com.

import { hlState, hlFills, hlTriggerOrders, leaderStops, pmTrades, formatAlert, isAddress } from '../js/smartmoney.js';
import { CapitalClient, capitalEnv, capitalConfigured, roundSize } from './capital.js';
import { isEpic } from './markets.js';
import { tradeAmount } from '../js/copysim.js';

// ------------------------------------------------------------ sécurité

/**
 * Toutes les routes serveur exigent `Authorization: Bearer <CRON_SECRET>`
 * (c'est aussi l'en-tête qu'envoie Vercel Cron). Sans CRON_SECRET défini,
 * tout est refusé : impossible de déclencher des ordres par accident.
 */
export function checkAuth(req, env = process.env) {
  const secret = env.CRON_SECRET;
  if (!secret || secret.length < 16) {
    return { ok: false, status: 500, error: 'CRON_SECRET absent ou trop court (16 caractères minimum) dans les variables Vercel.' };
  }
  const h = req.headers?.authorization || req.headers?.Authorization || '';
  const given = h.startsWith('Bearer ') ? h.slice(7) : '';
  if (!safeEqual(given, secret)) return { ok: false, status: 401, error: 'Clé invalide.' };
  return { ok: true };
}

function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

// ------------------------------------------------------------ configuration

export const DEFAULT_COPY = {
  enabled: false,
  dryRun: true, // simulation : aucun ordre n'est envoyé
  leader: '',
  markets: { BTC: 'BTCUSD', ETH: 'ETHUSD' },
  amountUsd: 100,
  maxPositions: 3,
  joinExisting: false, // ne pas entrer sur une position du leader ouverte depuis longtemps
  freshMinutes: 15,
  minLeaderNotional: 1000,
  capUsd: 100000, // plafond par trade choisi dans l'application
  sizing: 'fixed', // 'fixed' ou 'conviction' (selon la part du compte engagée par le leader)
  maxMult: 3, // conviction : multiplicateur maximal du montant de base
  slPct: 0, // stop-loss en % du prix d'entrée (0 = aucun)
  tpPct: 0, // take-profit en % (0 = aucun)
  trailing: false, // stop suiveur
  stopsMode: 'leader', // 'leader' : mêmes TP/SL que le leader ; 'fixed' : % fixes ; 'none'
  passes: 2, // vérifications par minute (1 à 3) : plus de réactivité
  closeWindowMin: 3, // une clôture du leader est suivie si elle date de moins de N minutes
  leaders: [], // plusieurs portefeuilles leaders copiés en même temps
  minAgree: 1, // nombre minimal de leaders dans le même sens pour ouvrir
};

export const MAX_LEADERS = 20;

/** Plafond absolu par trade : aucun réglage ne peut le dépasser. */
export const HARD_MAX_USD = 100000;
export const CAP_CHOICES = [100, 500, 1000, 5000, 10000, 25000, 50000, 100000];

/** Configuration non secrète, stockée en JSON dans la variable TL_CONFIG. */
export function loadConfig(env = process.env) {
  let raw = {};
  if (env.TL_CONFIG) {
    try {
      raw = JSON.parse(env.TL_CONFIG);
    } catch {
      throw new Error('TL_CONFIG n\'est pas un JSON valide.');
    }
  }
  return parseConfig(raw);
}

/**
 * Configuration complète { alerts, copy } à partir d'un objet : TL_CONFIG, ou
 * le corps envoyé par le planificateur (la configuration est alors stockée
 * dans la tâche cron-job.org, sans variable Vercel à recopier).
 */
export function parseConfig(raw = {}) {
  const alerts = raw.alerts || {};
  const wallets = (Array.isArray(alerts.wallets) ? alerts.wallets : [])
    .filter((w) => w && isAddress(w.address))
    .slice(0, 30)
    .map((w) => ({
      address: w.address.trim(),
      platform: w.platform === 'polymarket' ? 'polymarket' : 'hyperliquid',
      label: String(w.label || '').slice(0, 40),
    }));
  return {
    alerts: { minNotional: Math.max(0, +alerts.minNotional || 0), wallets },
    copy: normalizeCopy(raw.copy || {}),
  };
}

/** Normalise des réglages de copy-trading (valeurs bornées, marchés valides). */
export function normalizeCopy(raw = {}) {
  const copy = { ...DEFAULT_COPY, ...raw };
  copy.enabled = Boolean(copy.enabled);
  copy.dryRun = copy.dryRun !== false;
  copy.joinExisting = Boolean(copy.joinExisting);
  copy.leader = String(copy.leader || '').trim();
  const list = [...(Array.isArray(copy.leaders) ? copy.leaders : []), copy.leader].map((a) => String(a || '').trim());
  const seen = new Set();
  copy.leaders = list.filter((a) => isAddress(a) && !seen.has(a.toLowerCase()) && seen.add(a.toLowerCase())).slice(0, MAX_LEADERS);
  copy.leader = copy.leaders[0] || copy.leader;
  copy.minAgree = Math.min(Math.max(1, copy.leaders.length), Math.max(1, Math.floor(+copy.minAgree || 1)));
  copy.amountUsd = Math.max(0, +copy.amountUsd || 0);
  copy.maxPositions = Math.min(50, Math.max(0, Math.floor(+copy.maxPositions || 0)));
  copy.freshMinutes = Math.max(1, +copy.freshMinutes || DEFAULT_COPY.freshMinutes);
  copy.minLeaderNotional = Math.max(0, +copy.minLeaderNotional || 0);
  copy.sizing = copy.sizing === 'conviction' ? 'conviction' : 'fixed';
  copy.maxMult = Math.min(10, Math.max(1, +copy.maxMult || 3));
  copy.slPct = Math.min(50, Math.max(0, +copy.slPct || 0));
  copy.tpPct = Math.min(500, Math.max(0, +copy.tpPct || 0));
  copy.trailing = Boolean(copy.trailing) && copy.slPct > 0;
  copy.stopsMode = ['leader', 'fixed', 'none'].includes(copy.stopsMode) ? copy.stopsMode : 'leader';
  copy.passes = Math.min(3, Math.max(1, Math.floor(+copy.passes || 1)));
  copy.closeWindowMin = Math.min(15, Math.max(1, +copy.closeWindowMin || 3));
  const cap = +copy.capUsd;
  copy.capUsd = cap > 0 ? Math.min(cap, HARD_MAX_USD) : HARD_MAX_USD;
  const markets = {};
  for (const [coin, epic] of Object.entries(copy.markets || {}).slice(0, 300)) {
    if (/^[A-Za-z0-9:_.-]{1,40}$/.test(coin) && isEpic(epic)) markets[coin] = epic.toUpperCase();
  }
  copy.markets = markets;
  return copy;
}

/** Plafond serveur par trade : 100 000 $, ou moins avec la variable COPY_MAX_USD. */
export function maxAmount(env = process.env) {
  const v = +env.COPY_MAX_USD;
  return v > 0 ? Math.min(v, HARD_MAX_USD) : HARD_MAX_USD;
}

/** Plafond effectif : le plus petit entre celui choisi dans l'application et celui du serveur. */
export function effectiveCap(copy, env = process.env) {
  return Math.min(copy.capUsd > 0 ? copy.capUsd : HARD_MAX_USD, maxAmount(env));
}

export function capError(copy, env = process.env) {
  const cap = effectiveCap(copy, env);
  if (copy.amountUsd <= cap) return '';
  const who = cap === maxAmount(env) && cap < (copy.capUsd || HARD_MAX_USD) ? 'du serveur (COPY_MAX_USD)' : 'choisi';
  return `Montant par trade de ${copy.amountUsd} $ refusé : au-dessus du plafond ${who} de ${cap} $.`;
}

/**
 * Réglages envoyés par l'application (bouton « Lancer le copy-trading »).
 * Validés côté serveur : leader, marchés, plafond de montant.
 */
export function manualCopy(body, env = process.env) {
  const copy = normalizeCopy({ ...(body?.copy || {}), enabled: true });
  if (!copy.leaders.length) throw new Error('Aucun portefeuille leader valide.');
  if (!Object.keys(copy.markets).length) throw new Error('Aucun marché associé : ajoute au moins une ligne ACTIF=EPIC.');
  if (!(copy.amountUsd > 0)) throw new Error('Montant par trade invalide.');
  const err = capError(copy, env);
  if (err) throw new Error(err);
  return copy;
}

// ------------------------------------------------------------ Telegram

export async function telegram(text, env = process.env, fetchImpl = globalThis.fetch) {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) return false;
  const r = await fetchImpl(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, text, disable_web_page_preview: true }),
    signal: AbortSignal.timeout(5000),
  }).catch(() => null);
  return Boolean(r?.ok);
}

// ------------------------------------------------------------ alertes

/**
 * Sans base de données, on traite la minute précédente complète :
 * [début de la minute - 60 s, début de la minute). Appelé chaque minute,
 * chaque ordre tombe dans exactement une fenêtre.
 */
export function alertWindow(now, periodMs = 60e3) {
  const to = Math.floor(now / periodMs) * periodMs;
  return { from: to - periodMs, to };
}

export async function runAlerts(cfg, { now = Date.now(), periodMs = 60e3, deps = {}, deadline = 0 } = {}) {
  const fetchHl = deps.hlFills || hlFills;
  const fetchPm = deps.pmTrades || pmTrades;
  const { from, to } = alertWindow(now, periodMs);
  const out = [];
  // portefeuilles lus en parallèle (4 à la fois) : lus un par un, une longue liste faisait
  // dépasser les 30 s de cron-job.org. Ceux qui ne répondent pas à temps sont ignorés.
  const lim = limiter(4);
  await Promise.all(cfg.alerts.wallets.map((w) => lim(async () => {
    if (deadline && Date.now() > deadline) return;
    try {
      const events = w.platform === 'polymarket' ? await fetchPm(w.address, 50) : await fetchHl(w.address, from);
      for (const e of events) {
        if (e.time >= from && e.time < to && e.notional >= cfg.alerts.minNotional) out.push({ wallet: w, event: e, text: formatAlert(w, e) });
      }
    } catch (err) {
      out.push({ wallet: w, error: err.message, text: `⚠️ ${w.label || w.address} : ${err.message}` });
    }
  })));
  return out.sort((a, b) => (a.event?.time || 0) - (b.event?.time || 0));
}

// ------------------------------------------------------------ copy-trading

/**
 * Réconciliation sans état : on compare la direction du leader (Hyperliquid)
 * avec tes positions Capital.com sur chaque marché associé, puis on calcule
 * les actions pour aligner la direction (pas la taille : montant fixe par trade).
 * Toutes les positions ouvertes sur un epic associé sont considérées comme
 * gérées par le copy-trading : utilise un compte dédié.
 */
export function planCopy({ copy, leaderPositions, leaderFills, mine, now }) {
  const actions = [];
  const freshSince = now - copy.freshMinutes * 60e3;
  const epicsOpen = new Set(mine.map((p) => p.epic));
  const minAgree = Math.max(1, copy.minAgree || 1);
  const closeSince = now - (copy.closeWindowMin || 3) * 60e3;
  const followed = new Set((copy.leaders || []).map((a) => a.toLowerCase()));
  const isFollowed = (f) => !f.leader || !followed.size || followed.has(String(f.leader).toLowerCase());
  const stopsSync = [];
  const candidates = [];

  for (const [coin, epic] of Object.entries(copy.markets)) {
    // signaux de tous les leaders sur ce marché (un leader = une voix)
    const lps = leaderPositions.filter((p) => p.coin === coin && Math.abs(p.value) >= copy.minLeaderNotional);
    const longs = new Map();
    const shorts = new Map();
    for (const p of lps) (p.size > 0 ? longs : shorts).set(p.leader || '_', p);
    const my = mine.filter((p) => p.epic === epic);
    const dirs = new Set(my.map((p) => p.dir));
    const mdir = dirs.size === 1 ? [...dirs][0] : dirs.size === 0 ? 0 : NaN; // NaN : positions mixtes

    let ldir = 0;
    if (longs.size > shorts.size && longs.size >= minAgree) ldir = 1;
    else if (shorts.size > longs.size && shorts.size >= minAgree) ldir = -1;
    else if (longs.size && longs.size === shorts.size) {
      // désaccord à égalité : on garde ce qu'on a, on n'ouvre rien
      if (mdir === 0) actions.push({ type: 'skip', coin, epic, dir: 0, reason: `désaccord entre leaders (${longs.size} long / ${shorts.size} short)` });
      continue;
    } else if (longs.size + shorts.size > 0 && mdir === 0) {
      actions.push({ type: 'skip', coin, epic, dir: longs.size ? 1 : -1, reason: `${Math.max(longs.size, shorts.size)} leader(s) sur ${minAgree} requis` });
      continue;
    }

    if (ldir !== 0 && ldir === mdir) {
      // déjà aligné : on garde les mêmes TP/SL que les leaders
      const st = stopsOf(ldir > 0 ? longs : shorts);
      if (copy.stopsMode === 'leader' && (st.slRatio || st.tpRatio)) {
        for (const p of my) stopsSync.push({ type: 'stops', coin, epic, dealId: p.dealId, dir: p.dir, current: { stopLevel: p.stopLevel, profitLevel: p.profitLevel }, bid: p.bid, offer: p.offer, ...st });
      }
      continue;
    }
    if (ldir === mdir) continue;

    if (ldir === 0) {
      // Aucun signal en ce moment. On ne ferme QUE si un leader suivi vient réellement de clôturer
      // ce marché : jamais à cause d'une lecture manquée, d'un réglage différent ou d'un trade manuel.
      if (!my.length) continue;
      const closedNow = leaderFills.some((f) => f.coin === coin && f.time >= closeSince && /close|>/i.test(f.dir || '') && isFollowed(f));
      if (!closedNow) {
        actions.push({ type: 'skip', coin, epic, dir: mdir, reason: 'aucun leader en position, mais aucune clôture récente : position conservée' });
        continue;
      }
      for (const p of my) actions.push({ type: 'close', coin, epic, dealId: p.dealId, dir: p.dir, size: p.size, reason: 'le leader a clôturé' });
      epicsOpen.delete(epic);
      continue;
    }

    // signal dans l'autre sens (ou positions mixtes) : on retourne la position
    for (const p of my) {
      actions.push({ type: 'close', coin, epic, dealId: p.dealId, dir: p.dir, size: p.size, reason: 'les leaders ont changé de sens' });
    }
    if (my.length) epicsOpen.delete(epic);

    if (ldir !== 0) {
      const side = ldir > 0 ? longs : shorts;
      const agreeing = new Set(side.keys());
      const opens = leaderFills.filter((f) => f.coin === coin && f.time >= freshSince && /open|>/i.test(f.dir)
        && (!f.leader || agreeing.has(f.leader)));
      const fresh = opens.length > 0;
      if (!copy.joinExisting && !fresh) {
        actions.push({ type: 'skip', coin, epic, dir: ldir, reason: `position du leader ouverte il y a plus de ${copy.freshMinutes} min` });
        continue;
      }
      // taille : d'après le leader le plus convaincu (plus grosse part de son compte)
      const best = [...side.values()].sort((x, y) => Math.abs(y.value) / (y.account || 1) - Math.abs(x.value) / (x.account || 1))[0];
      candidates.push({
        type: 'open', coin, epic, dir: ldir, amountUsd: copy.amountUsd,
        leaderValue: best.value, leaderAccount: best.account, leaders: [...agreeing].filter((x) => x !== '_'),
        ...stopsOf(side, best),
        _rank: [fresh ? Math.max(...opens.map((f) => f.time)) : 0, agreeing.size, Math.max(...[...side.values()].map((p) => Math.abs(p.value)))],
      });
    }
  }

  // Places libres : d'abord les ouvertures les plus récentes, puis celles où le plus de leaders
  // sont d'accord, puis les plus grosses positions. Quelques candidats « de réserve » prennent
  // la place d'un ordre refusé (marché fermé, minimum…) : un échec ne bloque plus une place.
  candidates.sort((a, b) => b._rank[0] - a._rank[0] || b._rank[1] - a._rank[1] || b._rank[2] - a._rank[2]);
  const free = Math.max(0, copy.maxPositions - epicsOpen.size);
  candidates.forEach((c, i) => {
    delete c._rank;
    if (i < free) actions.push(c);
    else if (free > 0 && i < free + 5) actions.push({ ...c, reserve: true });
    else actions.push({ type: 'skip', coin: c.coin, epic: c.epic, dir: c.dir, reason: `limite de ${copy.maxPositions} position(s) atteinte` });
  });
  // les clôtures d'abord (elles libèrent des places), jamais plus de 15 actions par passage,
  // puis au plus 5 mises à jour de TP/SL
  const closes = actions.filter((x) => x.type === 'close');
  const opens = actions.filter((x) => x.type === 'open');
  const skips = actions.filter((x) => x.type === 'skip');
  return [...closes, ...opens, ...skips].slice(0, 20).concat(stopsSync.slice(0, 5));
}

/**
 * Stop garanti (exigé par certains comptes Capital.com) : on garde le stop prévu s'il y en a un,
 * sinon un stop à slPct % (10 % par défaut) du prix. Pas de stop suiveur avec un stop garanti.
 */
export function guaranteedStops(stops = {}, { dir, price, slPct = 0, decimals }) {
  const d = Number.isInteger(decimals) && decimals >= 0 ? decimals : (price >= 1000 ? 2 : price >= 1 ? 4 : 6);
  const pct = slPct > 0 ? slPct : 10;
  const stopLevel = stops.stopLevel || Math.round(price * (1 - dir * pct / 100) * 10 ** d) / 10 ** d;
  const out = { guaranteedStop: true, stopLevel };
  if (stops.profitLevel) out.profitLevel = stops.profitLevel;
  return out;
}

/** TP/SL des leaders d'un même côté : celui du leader choisi, sinon le premier qui en a. */
function stopsOf(side, preferred) {
  const list = [preferred, ...side.values()].filter(Boolean);
  const sl = list.find((p) => p.slRatio)?.slRatio;
  const tp = list.find((p) => p.tpRatio)?.tpRatio;
  return { slRatio: sl, tpRatio: tp };
}

/**
 * Niveaux de TP/SL à envoyer à Capital.com selon le mode choisi :
 * 'leader' : mêmes distances que les ordres du leader (repli sur les % fixes s'il n'en a pas) ;
 * 'fixed'  : pourcentages fixes ; 'none' : aucun.
 */
export function copyStops(copy, { dir, price, slRatio, tpRatio, decimals }) {
  const mode = copy.stopsMode || 'fixed';
  if (mode === 'none') return {};
  const fixed = stopLevels({ dir, price, slPct: copy.slPct, tpPct: copy.tpPct, trailing: copy.trailing, decimals });
  if (mode !== 'leader') return fixed;
  const d = Number.isInteger(decimals) && decimals >= 0 ? decimals : (price >= 1000 ? 2 : price >= 1 ? 4 : 6);
  const r = (x) => Math.round(x * 10 ** d) / 10 ** d;
  const out = {};
  const sl = slRatio ? r(price * slRatio) : null;
  const tp = tpRatio ? r(price * tpRatio) : null;
  // un niveau du mauvais côté du prix serait refusé (ou fermerait aussitôt) : on l'écarte
  if (sl && (dir > 0 ? sl < price : sl > price)) out.stopLevel = sl;
  else if (fixed.stopLevel || fixed.trailingStop) Object.assign(out, fixed.trailingStop ? { trailingStop: true, stopDistance: fixed.stopDistance } : { stopLevel: fixed.stopLevel });
  if (tp && (dir > 0 ? tp > price : tp < price)) out.profitLevel = tp;
  else if (fixed.profitLevel) out.profitLevel = fixed.profitLevel;
  return out;
}

export function tradingMode(copy, env = process.env, forceDry = false) {
  if (forceDry || copy.dryRun) return 'simulation';
  return capitalEnv(env) === 'live' ? 'réel' : 'démo';
}

/** File d'attente : au plus n appels en cours en même temps. */
export function limiter(n) {
  let active = 0;
  const queue = [];
  const next = () => {
    if (active >= n || !queue.length) return;
    active++;
    const { fn, res, rej } = queue.shift();
    Promise.resolve().then(fn).then(res, rej).finally(() => { active--; next(); });
  };
  return (fn) => new Promise((res, rej) => { queue.push({ fn, res, rej }); next(); });
}

export async function runCopy(cfg, { env = process.env, now = Date.now(), forceDry = false, deps = {}, deadline = 0, readDeadline = 0 } = {}) {
  const t0 = Date.now();
  const copy = normalizeCopy(cfg.copy); // idempotent : bornes et liste des leaders garanties
  if (!copy.enabled) return { status: 'désactivé', actions: [] };
  if (!copy.leaders?.length) return { status: 'erreur', error: 'Aucun portefeuille leader valide.', actions: [] };
  const capErr = capError(copy, env);
  if (capErr) return { status: 'erreur', error: capErr, actions: [] };
  const mode = tradingMode(copy, env, forceDry);

  // les marchés HIP-3 (ex. xyz:GOLD) ont leur propre état de compte par plateforme
  const dexes = [...new Set(Object.keys(copy.markets).filter((c) => c.includes(':')).map((c) => c.split(':')[0]))];
  const getState = deps.hlState || hlState;
  const getFills = deps.hlFills || hlFills;
  const getOrders = deps.hlOrders || hlTriggerOrders;
  // Hyperliquid limite le débit par adresse IP (et l'IP Vercel est partagée) : au plus
  // 4 requêtes simultanées, et les ordres TP/SL ne sont lus que là où ils servent.
  const lim = limiter(deps.concurrency || 5);
  const leaderErrors = [];
  const perLeader = await Promise.all(copy.leaders.map(async (addr) => {
    // un leader trop lent est traité comme illisible pour ce passage (aucune clôture à cause de lui)
    let timer;
    const late = readDeadline ? new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('lecture Hyperliquid trop lente, reportée au passage suivant')), Math.max(0, readDeadline - Date.now())); }) : null;
    try {
      return await (late ? Promise.race([readLeader(addr), late]) : readLeader(addr));
    } catch (e) {
      leaderErrors.push({ leader: addr, error: e.message });
      return null;
    } finally {
      clearTimeout(timer);
    }
  }));
  async function readLeader(addr) {
      const since = now - Math.max(copy.freshMinutes, copy.closeWindowMin || 3, 5) * 60e3;
      let fillsErr = null;
      const [main, lf, ...dexStates] = await Promise.all([
        lim(() => getState(addr, '')),
        // historique illisible (ex. limite de débit 429) : les positions du leader restent
        // copiables, mais aucune de ses clôtures n'est appliquée pendant ce passage
        lim(() => getFills(addr, since)).catch((e) => { fillsErr = e; return []; }),
        ...dexes.map((d) => lim(() => getState(addr, d)).catch((e) => ({ failed: `${d} : ${e.message}` }))),
      ]);
      // une plateforme HIP-3 illisible : ses positions manquent, donc aucune clôture pour ce
      // leader pendant ce passage, mais ses autres signaux sont copiés normalement
      const failed = dexStates.filter((st) => st.failed).map((st) => st.failed);
      if (failed.length) leaderErrors.push({ leader: addr, partial: true, error: failed.join(' ; ') });
      if (fillsErr) leaderErrors.push({ leader: addr, error: `historique illisible (${fillsErr.message})` });
      const states = [main, ...dexStates.filter((st) => !st.failed)];
      const account = states.reduce((a, st) => a + (+st.accountValue || 0), 0);
      let positions = states.flatMap((st) => st.positions || []).map((p) => ({ ...p, leader: addr, account }));
      if (copy.stopsMode === 'leader') {
        const useful = positions.filter((p) => copy.markets[p.coin] && Math.abs(+p.value || 0) >= (copy.minLeaderNotional || 0));
        const need = [...new Set(useful.map((p) => (p.coin.includes(':') ? p.coin.split(':')[0] : '')))];
        const orders = (await Promise.all(need.map((d) => lim(() => getOrders(addr, d)).catch(() => [])))).flat();
        positions = positions.map((p) => ({ ...p, ...leaderStops(p, orders) }));
      }
      return { positions, fills: lf.map((f) => ({ ...f, leader: addr })) };
  }
  const ok = perLeader.filter(Boolean);
  if (!ok.length) return { status: 'erreur', mode, error: `Aucun leader lisible sur Hyperliquid (${leaderErrors[0]?.error || 'erreur'}).`, actions: [] };
  const state = { positions: ok.flatMap((x) => x.positions) };
  const fills = ok.flatMap((x) => x.fills);
  // un leader illisible : on ne ferme pas tes positions à cause de lui (toutes s'il est
  // entièrement illisible, seulement celles de la plateforme HIP-3 illisible sinon)
  const blindAll = leaderErrors.some((e) => !e.partial);
  const blindDex = new Set(leaderErrors.filter((e) => e.partial).flatMap((e) => e.error.split(' ; ').map((x) => x.split(' : ')[0])));
  const blind = (coin) => blindAll || (coin.includes(':') && blindDex.has(coin.split(':')[0]));

  const hlMs = Date.now() - t0;
  let client = null;
  let mine = [];
  if (capitalConfigured(env)) {
    client = deps.capital || new CapitalClient(env);
    try {
      mine = (await client.positions()).filter((p) => Object.values(copy.markets).includes(p.epic));
    } catch (e) {
      // Capital.com injoignable : rien n'est fait pendant ce passage, on réessaie à la minute suivante
      return { status: 'erreur', mode, error: `Capital.com injoignable (${e.message}) : nouvel essai au prochain passage.`, actions: [] };
    }
  } else if (mode !== 'simulation') {
    return { status: 'erreur', mode, error: 'Identifiants Capital.com absents : impossible de trader.', actions: [] };
  }

  let actions = planCopy({ copy, leaderPositions: state.positions, leaderFills: fills, mine, now });
  if (leaderErrors.length) {
    const held = actions.filter((a) => a.type === 'close' && blind(a.coin));
    actions = actions.filter((a) => !held.includes(a));
    actions.push({ type: 'skip', coin: '', epic: '—', dir: 0, reason: `${leaderErrors.length} leader(s) illisible(s) sur Hyperliquid${held.length ? ` : ${held.length} clôture(s) reportée(s) au prochain passage` : ''}` });
  }

  let failedOpens = 0; // chaque ordre refusé libère sa place pour un candidat de réserve
  for (const a of actions) {
    if (a.type === 'skip') continue;
    if (a.reserve) {
      if (failedOpens <= 0) { Object.assign(a, { type: 'skip', reason: `limite de ${copy.maxPositions} position(s) atteinte` }); continue; }
      failedOpens--;
    }
    // cron-job.org coupe à 30 s : passé l'échéance, le reste attend le passage suivant
    if (deadline && Date.now() > deadline && a.type !== 'close') {
      Object.assign(a, { type: 'skip', reason: 'temps écoulé : reporté au passage suivant' });
      continue;
    }
    try {
      if (a.type === 'stops') {
        const price = a.dir > 0 ? a.bid : a.offer;
        if (!(price > 0)) { a.unchanged = true; continue; }
        const want = copyStops(copy, { dir: a.dir, price, slRatio: a.slRatio, tpRatio: a.tpRatio });
        const differs = (x, y) => Boolean(x) && (!y || Math.abs(x / y - 1) > 0.003);
        const upd = {};
        if (differs(want.stopLevel, a.current.stopLevel)) upd.stopLevel = want.stopLevel;
        if (differs(want.profitLevel, a.current.profitLevel)) upd.profitLevel = want.profitLevel;
        if (!upd.stopLevel && !upd.profitLevel) { a.unchanged = true; continue; }
        a.stops = upd;
        if (mode !== 'simulation') await client.updateStops(a.dealId, upd);
        a.done = true;
      } else if (a.type === 'close') {
        if (mode !== 'simulation') await client.close(a.dealId);
        a.done = true;
      } else if (a.type === 'open') {
        if (!client) {
          a.done = false;
          a.note = 'simulation sans compte Capital.com : taille non calculée';
          continue;
        }
        const m = await client.market(a.epic);
        if (m.status && m.status !== 'TRADEABLE') throw new Error(`marché ${a.epic} fermé (${m.status})`);
        const price = a.dir > 0 ? m.offer : m.bid;
        // montant : fixe, ou selon la conviction du leader, toujours sous le plafond
        a.amountUsd = Math.min(tradeAmount(copy, { leaderValue: a.leaderValue, leaderAccount: a.leaderAccount }), effectiveCap(copy, env));
        const size = roundSize(a.amountUsd / price, m.minSize);
        if (!(size > 0) || size < m.minSize) {
          throw new Error(`${a.amountUsd} $ donne ${size} unité(s), sous le minimum de ${m.minSize} sur ${a.epic}`);
        }
        a.size = Math.min(size, m.maxSize);
        a.price = price;
        // dernier garde-fou : la valeur réelle de l'ordre ne dépasse jamais le plafond
        if (a.size * price > effectiveCap(copy, env) * 1.001) throw new Error(`ordre de ${Math.round(a.size * price)} $ au-dessus du plafond`);
        a.stops = copyStops(copy, { dir: a.dir, price, slRatio: a.slRatio, tpRatio: a.tpRatio, decimals: m.decimals });
        if (mode !== 'simulation') {
          const send = (stops) => client.open({ epic: a.epic, dir: a.dir, size: a.size, ...stops });
          const gsl = (stops) => guaranteedStops(stops, { dir: a.dir, price, slPct: copy.slPct, decimals: m.decimals });
          try {
            Object.assign(a, await send(a.stops));
          } catch (err) {
            if (/guaranteed[-_ ]?stop/i.test(err.message)) {
              // compte (ou marché) qui exige un stop garanti sur chaque position
              a.stops = gsl(a.stops);
              a.note = `stop garanti exigé par Capital.com : stop garanti à ${a.stops.stopLevel}`;
              Object.assign(a, await send(a.stops));
            } else if (Object.keys(a.stops).length && /stop|profit|level|distance/i.test(err.message)) {
              // TP/SL refusés (distance minimale du marché…) : on copie quand même, sans eux, et on le signale
              a.note = `TP/SL refusés par Capital.com (${err.message}) : position ouverte sans eux`;
              a.stops = {};
              try {
                Object.assign(a, await send({}));
              } catch (err2) {
                if (!/guaranteed[-_ ]?stop/i.test(err2.message)) throw err2;
                a.stops = gsl({});
                a.note = `stop garanti exigé par Capital.com : stop garanti à ${a.stops.stopLevel}`;
                Object.assign(a, await send(a.stops));
              }
            } else throw err;
          }
        }
        a.done = true;
      }
    } catch (err) {
      a.error = err.message;
      if (a.type === 'open') failedOpens++;
    }
  }
  const timing = { hyperliquid: hlMs, total: Date.now() - t0 };
  actions = actions.filter((a) => !(a.type === 'stops' && a.unchanged));
  // diagnostic : ce que fait le leader et pourquoi rien n'est copié
  const freshSince = now - copy.freshMinutes * 60e3;
  const leaderDiag = state.positions.map((p) => ({
    leader: p.leader,
    coin: p.coin,
    dir: Math.sign(p.size),
    value: Math.abs(p.value),
    epic: copy.markets[p.coin] || null,
    fresh: fills.some((f) => f.coin === p.coin && f.leader === p.leader && f.time >= freshSince && /open|>/i.test(f.dir)),
    slRatio: p.slRatio,
    tpRatio: p.tpRatio,
  })).sort((a, b) => b.value - a.value);
  const diag = {
    leaderPositions: leaderDiag,
    leaderFills: fills.length,
    lastFill: fills.reduce((m, f) => Math.max(m, f.time), 0) || null,
    mine: mine.map((p) => ({ epic: p.epic, dir: p.dir, size: p.size, stopLevel: p.stopLevel, profitLevel: p.profitLevel })),
    capital: Boolean(client),
    leaders: copy.leaders.length,
    leaderErrors,
  };
  diag.timing = timing;
  return { status: 'ok', mode, leader: copy.leader, leaders: copy.leaders, actions, diag };
}

/**
 * Niveaux de protection envoyés avec l'ordre Capital.com :
 * stopLevel / profitLevel (prix), ou stopDistance + trailingStop pour un stop suiveur.
 */
export function stopLevels({ dir, price, slPct = 0, tpPct = 0, trailing = false, decimals }) {
  const d = Number.isInteger(decimals) && decimals >= 0 ? decimals : (price >= 1000 ? 2 : price >= 1 ? 4 : 6);
  const r = (x) => Math.round(x * 10 ** d) / 10 ** d;
  const out = {};
  if (slPct > 0) {
    if (trailing) {
      out.trailingStop = true;
      out.stopDistance = r(price * slPct / 100);
    } else {
      out.stopLevel = r(price * (1 - dir * slPct / 100));
    }
  }
  if (tpPct > 0) out.profitLevel = r(price * (1 + dir * tpPct / 100));
  return out;
}

export function describeAction(a, mode) {
  const tag = mode === 'simulation' ? '🧪 [SIMULATION]' : mode === 'réel' ? '💶 [RÉEL]' : '🎓 [DÉMO]';
  const side = a.dir > 0 ? 'ACHAT' : 'VENTE';
  if (a.type === 'open') {
    const who = a.leaders?.length > 1 ? ` [${a.leaders.length} leaders d'accord]` : '';
    const prot = a.stops ? [a.stops.stopLevel && `stop ${a.stops.stopLevel}`, a.stops.trailingStop && `stop suiveur ${a.stops.stopDistance}`, a.stops.profitLevel && `objectif ${a.stops.profitLevel}`].filter(Boolean).join(', ') : '';
    const detail = (a.size ? `${a.size} @ ${a.price} (≈ ${Math.round(a.amountUsd)} $)` : `${a.amountUsd} $`) + (prot ? ` · ${prot}` : '');
    return `${tag} Copy-trading : ouverture ${side} ${a.epic} ${detail}${who}${a.note ? ` (${a.note})` : ''}${a.error ? ` — ÉCHEC : ${a.error}` : ''}`;
  }
  if (a.type === 'stops') {
    const parts = [a.stops?.stopLevel && `stop ${a.stops.stopLevel}`, a.stops?.profitLevel && `objectif ${a.stops.profitLevel}`].filter(Boolean).join(', ');
    return `${tag} Copy-trading : TP/SL alignés sur le leader, ${a.epic} → ${parts}${a.error ? ` — ÉCHEC : ${a.error}` : ''}`;
  }
  if (a.type === 'close') {
    return `${tag} Copy-trading : clôture ${a.epic} (${a.reason})${a.error ? ` — ÉCHEC : ${a.error}` : ''}`;
  }
  return `${tag} Copy-trading : ${a.epic} ignoré (${a.reason})`;
}
