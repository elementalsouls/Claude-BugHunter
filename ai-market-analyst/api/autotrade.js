// Fonction serveur Vercel : trading automatique sur Capital.com.
// GET ou POST /api/autotrade  (en-tête  Authorization: Bearer <CRON_SECRET>)
//
// À chaque appel (planifié toutes les 5 minutes, voir README) :
//  1. ouvre une session Capital.com avec la clé d'API du compte ;
//  2. lit les bougies Capital.com de chaque marché et calcule le signal avec le même moteur
//     que l'application ;
//  3. pour chaque NOUVEAU signal « Achat fort » / « Vente forte » sur la dernière bougie close,
//     ouvre deux positions de demi-taille avec le stop et les objectifs TP1 / TP2 du plan,
//     dimensionnées pour risquer RISK_PERCENT % du solde.
//
// Sécurités : compte DÉMO par défaut (CAPITAL_ENV=live pour le compte réel), aucun ordre
// tant que AUTOTRADE_ENABLED n'est pas « true » (simulation : le rapport dit ce qui serait fait),
// une seule exposition par marché, nombre maximal de marchés ouverts, risque plafonné à 5 %.
//
// Variables d'environnement (réglées dans Vercel, jamais dans le code) :
//  CAPITAL_API_KEY, CAPITAL_IDENTIFIER (e-mail du compte), CAPITAL_PASSWORD (mot de passe de la clé d'API)
//  CAPITAL_ENV=demo|live, CAPITAL_ACCOUNT_ID (facultatif), CRON_SECRET
//  AUTOTRADE_ENABLED=true, RISK_PERCENT (1, bouton « Suivre le plan analyste IA »), MAX_OPEN_MARKETS (5)
//  Robot or 1h (décembre 2026) : OR UNIQUEMENT, signaux « Achat fort » / « Vente forte » en 1h sans seuil de
//    conviction (backtest août 2024 → déc. 2026 : +43 R sur 330 trades, positif sur les deux moitiés ;
//    le seuil de 80 % de conviction faisait −1,8 R). ROBOT_RISK_PERCENT (0,5) : risque par trade du robot.
//    ROBOT_1H_ENABLED=false le désactive. Le robot sur 21 marchés perdait (−61 %), il n'est plus utilisé.
//
// Stratégie 55/20 sur l'or (journalier, achat uniquement), indépendante du robot 1h :
//  - interrupteur séparé dans l'application (liste de suivi STRATEGY_SWITCH sur Capital.com) ;
//  - vérifiée une fois par heure (minute 2) : entrée quand la clôture journalière dépasse le
//    plus haut des 55 jours précédents, sortie quand elle passe sous le plus bas des 20 jours ;
//  - position sans objectif, avec un stop de protection 3 % sous le plus bas 20 jours, remonté
//    chaque jour (jamais descendu) ; c'est ainsi que le robot reconnaît sa position 55/20 ;
//  - STRAT5520_EXPOSURE (100) : valeur de la position en % du solde (100 = sans levier, comme
//    dans le test sur 20 ans), plafonnée à 200 ; les ordres suivent aussi AUTOTRADE_ENABLED.
//  TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID (facultatifs) : message à chaque entrée / sortie.

import { runCopy } from './_copy.js';
import { MARKETS } from '../js/data.js';
import {
  EPICS, RESOLUTION, capitalToCandles, closedOnly, newStrongSignal, positionSize, buildOrders, minStopDistance, openPosition,
} from '../js/autotrade.js';
import { breakout5520, decide5520, exposureSize, freshEvent, ENTRY_DAYS, EXIT_DAYS } from '../js/strategy5520.js';

const BASE = { demo: 'https://demo-api-capital.backend-capital.com', live: 'https://api-capital.backend-capital.com' };

export function readConfig(env = process.env) {
  return {
    live: env.CAPITAL_ENV === 'live',
    enabled: env.AUTOTRADE_ENABLED === 'true',
    riskPct: Math.min(Math.max(num(env.RISK_PERCENT) || 1, 0.1), 5), // « 0,5 » accepté comme « 0.5 »
    maxOpen: Math.max(1, Math.floor(num(env.MAX_OPEN_MARKETS) || 5)),
    tf: '1h',
    markets: MARKETS.filter((m) => m.id === 'XAUUSD'), // robot : or uniquement
    robotRiskPct: Math.min(Math.max(num(env.ROBOT_RISK_PERCENT) || 0.5, 0.1), 5),
    accountId: env.CAPITAL_ACCOUNT_ID || '',
    exposure5520: Math.min(Math.max(num(env.STRAT5520_EXPOSURE) || 100, 1), 200),
    robot1h: env.ROBOT_1H_ENABLED !== 'false',
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const num = (v) => parseFloat(String(v ?? '').replace(',', '.'));

export class Capital {
  constructor(base) { this.base = base; this.h = {}; }
  async req(method, path, body, attempt = 0) {
    const r = await fetch(`${this.base}/api/v1${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...this.h },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15000),
    });
    const txt = await r.text();
    let j; try { j = txt ? JSON.parse(txt) : {}; } catch { j = { raw: txt }; }
    // Limite de requêtes Capital.com (429) : on patiente puis on réessaie (2 fois au plus).
    if (r.status === 429 && attempt < 2) {
      await sleep(1000 * (attempt + 1));
      return this.req(method, path, body, attempt + 1);
    }
    if (!r.ok) {
      const e = new Error(`Capital.com ${method} ${path.split('?')[0]} ${r.status} : ${j.errorCode || txt.slice(0, 150)}`);
      e.status = r.status;
      throw e;
    }
    return { j, r };
  }
  async login(key, identifier, password) {
    const r = await fetch(`${this.base}/api/v1/session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CAP-API-KEY': key },
      body: JSON.stringify({ identifier, password, encryptedPassword: false }),
      signal: AbortSignal.timeout(15000),
    });
    const txt = await r.text();
    if (!r.ok) throw new Error(`Connexion Capital.com refusée (${r.status}) : ${txt.slice(0, 150)}`);
    this.h = { CST: r.headers.get('cst'), 'X-SECURITY-TOKEN': r.headers.get('x-security-token') };
    return JSON.parse(txt);
  }
}

async function pool(items, n, fn) {
  const out = new Array(items.length);
  let k = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (k < items.length) { const i = k++; out[i] = await fn(items[i]); }
  }));
  return out;
}

// --- Interrupteur du robot ---
// L'état marche / arrêt est gardé dans votre compte Capital.com lui-même, sous la forme d'une
// liste de suivi nommée ROBOT_SWITCH (visible dans l'application Capital.com) : aucune base de
// données à créer. Liste présente = robot en marche ; absente = robot arrêté.
export const ROBOT_SWITCH = 'Robot IA actif';
// Capital.com refuse les noms de liste de suivi trop longs (« error.size.createwatchlistrequest.name ») :
// rester court (14 caractères, comme ROBOT_SWITCH).
export const STRATEGY_SWITCH = 'Strategie 5520';

export async function switches(cap) {
  const { j } = await cap.req('GET', '/watchlists');
  const names = new Set((j.watchlists || []).map((w) => w.name));
  return { robot: names.has(ROBOT_SWITCH), strat5520: names.has(STRATEGY_SWITCH), lists: j.watchlists || [] };
}

export async function robotSwitch(cap, name = ROBOT_SWITCH) {
  const { j } = await cap.req('GET', '/watchlists');
  return (j.watchlists || []).find((w) => w.name === name) || null;
}

export async function setRobot(cap, on, name = ROBOT_SWITCH) {
  const w = await robotSwitch(cap, name);
  if (on && !w) await cap.req('POST', '/watchlists', { name });
  if (!on && w) await cap.req('DELETE', `/watchlists/${w.id}`);
  return !!(await robotSwitch(cap, name));
}

/** Message Telegram (facultatif : TELEGRAM_BOT_TOKEN et TELEGRAM_CHAT_ID dans Vercel). */
export async function telegram(env, text) {
  const [t] = await Promise.all([telegramSend(env, text), journal(env, text)]);
  return t.ok;
}

/**
 * Journal des ordres dans une table Supabase privée (ama_robot_orders), lue chaque heure par une
 * tâche planifiée Claude qui envoie la notification. Facultatif : SUPABASE_URL et SUPABASE_SECRET_KEY
 * dans Vercel. Ne bloque jamais un ordre ; la clé n'est jamais renvoyée.
 */
export async function journal(env, text, source) {
  return (await journalSend(env, text, source)).ok;
}

/** Écriture dans le journal Supabase avec la raison d'un échec (sans jamais renvoyer la clé). */
/**
 * Contrôle du type de clé Supabase avant l'envoi (sans jamais renvoyer la clé) : seule une clé SECRÈTE
 * (sb_secret_… ou ancienne clé JWT service_role) peut écrire dans la table privée.
 */
export function supabaseKeyProblem(key, url = '') {
  if (/^sb_publishable_/.test(key)) return 'la clé mise dans SUPABASE_SECRET_KEY est la clé PUBLIQUE (sb_publishable_…) : il faut la clé SECRÈTE (sb_secret_…), dans Supabase → Project Settings → API Keys → Secret keys';
  if (key.startsWith('eyJ')) {
    let p = null;
    try { p = JSON.parse(Buffer.from(key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')); } catch { /* clé illisible */ }
    if (!p) return 'la clé mise dans SUPABASE_SECRET_KEY est illisible : recopiez la clé SECRÈTE (sb_secret_…)';
    if (p.role === 'anon') return 'la clé mise dans SUPABASE_SECRET_KEY est la clé PUBLIQUE « anon » : il faut la clé SECRÈTE (sb_secret_…), dans Supabase → Project Settings → API Keys → Secret keys';
    const ref = (url.match(/^https:\/\/([a-z0-9]+)\.supabase\.co/) || [])[1];
    if (p.ref && ref && p.ref !== ref) return 'la clé mise dans SUPABASE_SECRET_KEY appartient à un autre projet Supabase que SUPABASE_URL';
    return null;
  }
  if (!/^sb_secret_/.test(key)) return 'SUPABASE_SECRET_KEY ne ressemble pas à une clé Supabase : elle doit commencer par sb_secret_';
  return null;
}

export async function journalSend(env, text, source) {
  const url = String(env.SUPABASE_URL || '').trim().replace(/^["']|["']$/g, '').replace(/\/+$/, '').replace(/\/rest\/v1$/, '');
  const key = String(env.SUPABASE_SECRET_KEY || '').trim().replace(/^["']|["']$/g, '').replace(/^Bearer\s+/i, '').replace(/\s+/g, '');
  if (!url || !key) return { ok: false, error: 'SUPABASE_URL ou SUPABASE_SECRET_KEY absent dans Vercel' };
  const bad = supabaseKeyProblem(key, url);
  if (bad) return { ok: false, error: `Supabase : ${bad}` };
  source ||= /^Robot/.test(text) ? 'robot or 1h' : /^Or — Stratégie/.test(text) ? 'stratégie 55/20' : /^Plan analyste/.test(text) ? 'plan analyste IA' : 'autre';
  const headers = { apikey: key, 'Content-Type': 'application/json', Prefer: 'return=minimal' };
  if (key.startsWith('eyJ')) headers.Authorization = `Bearer ${key}`; // ancienne clé service_role (JWT)
  try {
    const r = await fetch(`${url}/rest/v1/ama_robot_orders`, { method: 'POST', headers, body: JSON.stringify({ source, message: text }), signal: AbortSignal.timeout(5000) });
    if (r.ok) return { ok: true };
    if (r.status === 401 || r.status === 403) {
      const body = await r.text().catch(() => '');
      if (/42501|permission denied/i.test(body)) return { ok: false, error: 'Supabase : cette clé n\'a pas le droit d\'écrire (clé publique) : mettez la clé SECRÈTE (sb_secret_…) dans SUPABASE_SECRET_KEY' };
      if (/Invalid API key/i.test(body)) return { ok: false, error: 'Supabase : clé SECRÈTE invalide, révoquée ou d\'un autre projet : recopiez-la depuis le projet BOT OR-IA (Project Settings → API Keys → Secret keys), puis redéployez' };
      return { ok: false, error: `Supabase refuse la clé (${r.status}) : vérifiez SUPABASE_SECRET_KEY (clé secrète sb_secret_…)` };
    }
    if (r.status === 404) return { ok: false, error: 'Supabase : table ama_robot_orders introuvable, vérifiez SUPABASE_URL' };
    return { ok: false, error: `Supabase : erreur ${r.status}` };
  } catch (e) { return { ok: false, error: `Supabase injoignable : vérifiez SUPABASE_URL (${e.name === 'TimeoutError' ? 'délai dépassé' : 'adresse invalide ou réseau'})` }; }
}

/** Envoi Telegram avec la raison d'un échec (sans jamais renvoyer le jeton). */
export async function telegramSend(env, text) {
  const token = String(env.TELEGRAM_BOT_TOKEN || '').trim();
  const chat = String(env.TELEGRAM_CHAT_ID || '').trim();
  if (!token || !chat) return { ok: false, error: 'TELEGRAM_BOT_TOKEN ou TELEGRAM_CHAT_ID absent dans Vercel' };
  try {
    const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chat, text }),
      signal: AbortSignal.timeout(8000),
    });
    if (r.ok) return { ok: true };
    const j = await r.json().catch(() => ({}));
    const d = String(j.description || `HTTP ${r.status}`);
    const hint = r.status === 401 || r.status === 404 ? 'jeton du bot invalide (TELEGRAM_BOT_TOKEN)'
      : /chat not found/i.test(d) ? 'conversation introuvable : vérifiez TELEGRAM_CHAT_ID et appuyez sur « Démarrer » dans la conversation avec votre bot'
      : /blocked/i.test(d) ? 'vous avez bloqué le bot : débloquez-le dans Telegram'
      : d;
    return { ok: false, error: `Telegram : ${hint}` };
  } catch (e) { return { ok: false, error: `Telegram injoignable : ${e.message}` }; }
}

/** La stratégie 55/20 est vérifiée une fois par heure, à la minute 2 (appel chaque minute). */
export const in5520Window = (nowMs = Date.now()) => nowMs % 3600e3 >= 120e3 && nowMs % 3600e3 < 180e3;

/** Position 55/20 tenue : achat sur l'or SANS objectif (le robot 1h pose toujours un objectif). */
export function find5520(positions) {
  const p = (positions || []).find((x) => x.market?.epic === EPICS.XAUUSD && x.position?.direction === 'BUY' && !x.position?.profitLevel);
  return p ? { dealId: p.position.dealId, size: p.position.size, level: p.position.level, stopLevel: p.position.stopLevel, guaranteedStop: !!p.position.guaranteedStop } : null;
}

async function confirm(cap, ref) {
  const { j } = await cap.req('GET', `/confirms/${ref}`);
  return j;
}

/** Exécute la stratégie 55/20 sur l'or. Renvoie le rapport de cette stratégie. */
export async function run5520(cap, env, cfg, { positions, balance, currency, now = Date.now() }) {
  const epic = EPICS.XAUUSD;
  const out = { ordres: cfg.enabled ? 'activés' : 'simulation (AUTOTRADE_ENABLED≠true)', exposition: `${cfg.exposure5520} %` };
  const fmt = (v) => (Number.isFinite(v) ? v.toFixed(2) : '—');
  const { j } = await cap.req('GET', `/prices/${epic}?resolution=DAY&max=400`);
  const st = breakout5520(closedOnly(capitalToCandles(j), '1d', now));
  const holding = find5520(positions);
  const d = decide5520(st, holding);
  Object.assign(out, {
    etat: st ? (st.pos ? 'investi' : 'hors marché') : 'inconnu', action: d.action,
    position: holding ? { taille: holding.size, entree: holding.level, stop: holding.stopLevel } : null,
    niveaux: st ? { derniere_cloture: st.lastClose, entree_si_cloture_au_dessus: st.nextEntry, sortie_si_cloture_sous: st.nextExit } : null,
  });
  const fresh = freshEvent(st, now / 1000);
  // Pas d'achat 55/20 tant qu'une VENTE sur l'or est ouverte (ordre manuel, plan analyste IA…) :
  // les deux positions se compenseraient. L'achat est repris au premier passage après sa fermeture.
  const goldSells = (positions || []).filter((x) => x.market?.epic === epic && x.position?.direction === 'SELL');
  if (d.action === 'open' && goldSells.length) {
    out.statut = `en attente : ${goldSells.length > 1 ? `${goldSells.length} ventes` : 'une vente'} sur l'or ouverte${goldSells.length > 1 ? 's' : ''}, achat 55/20 bloqué jusqu'à sa fermeture`;
    if (fresh) await telegram(env, `Or — Stratégie ${ENTRY_DAYS}/${EXIT_DAYS} : signal d'ENTRÉE ACHAT (clôture ${fmt(fresh.price)}), mais NON exécuté car une vente sur l'or est ouverte. L'achat sera passé dès que cette vente sera fermée, si la stratégie est toujours investie.`);
    return out;
  }
  if (d.action === 'open' || d.action === 'close') {
    const { j: md } = await cap.req('GET', `/markets/${epic}`);
    if (md.snapshot?.marketStatus !== 'TRADEABLE') { out.statut = `en attente : marché ${md.snapshot?.marketStatus}`; return out; }
    if (!cfg.enabled) {
      out.statut = 'simulation : ordre non envoyé';
      if (fresh) await telegram(env, `Or — Stratégie ${ENTRY_DAYS}/${EXIT_DAYS} : ${d.action === 'open' ? 'ENTRÉE ACHAT' : 'SORTIE'} (simulation, aucun ordre). Clôture ${fmt(fresh.price)}, niveau ${fmt(fresh.level)}.`);
      return out;
    }
    if (d.action === 'close') {
      const { j: o } = await cap.req('DELETE', `/positions/${holding.dealId}`);
      const c = await confirm(cap, o.dealReference);
      out.statut = c.dealStatus === 'ACCEPTED' ? 'position fermée' : `fermeture refusée : ${c.reason || c.dealStatus}`;
      const pnl = holding.level ? ((c.level || st.lastClose) / holding.level - 1) * 100 : NaN;
      await telegram(env, c.dealStatus === 'ACCEPTED'
        ? `Or — Stratégie ${ENTRY_DAYS}/${EXIT_DAYS} : SORTIE exécutée à ${fmt(c.level)} (clôture sous le plus bas ${EXIT_DAYS} jours). Résultat ${Number.isFinite(pnl) ? `${pnl >= 0 ? '+' : ''}${pnl.toFixed(1)} %` : '—'}.`
        : `Or — Stratégie ${ENTRY_DAYS}/${EXIT_DAYS} : la SORTIE a été refusée par Capital.com (${c.reason || c.dealStatus}). Vérifiez votre compte.`);
      return out;
    }
    const rules = md.dealingRules || {};
    const price = md.snapshot.offer || (md.snapshot.bid + md.snapshot.offer) / 2;
    const conv = await conversion(cap, md.instrument?.currency, currency);
    const sz = exposureSize({
      balance, exposurePct: cfg.exposure5520, price, lotSize: md.instrument?.lotSize || 1, quoteToAccount: conv,
      step: rules.minSizeIncrement?.value || 0.01, min: rules.minDealSize?.value, max: rules.maxDealSize?.value,
    });
    if (!sz.size) { out.statut = `ignoré : ${sz.reason}`; if (fresh) await telegram(env, `Or — Stratégie ${ENTRY_DAYS}/${EXIT_DAYS} : ENTRÉE non passée (${sz.reason}).`); return out; }
    let o;
    try {
      o = await openPosition(cap, { epic, direction: 'BUY', size: sz.size, stopLevel: d.stop }, { rules, price });
    } catch (e) {
      out.statut = `ouverture refusée : ${e.message}`;
      await telegram(env, `Or — Stratégie ${ENTRY_DAYS}/${EXIT_DAYS} : l'ENTRÉE a été refusée (${e.message}).`);
      return out;
    }
    const c = await confirm(cap, o.dealReference);
    out.statut = c.dealStatus === 'ACCEPTED' ? 'position ouverte' : `ouverture refusée : ${c.reason || c.dealStatus}`;
    out.ordre = { taille: sz.size, valeur: +sz.value.toFixed(2), stop: d.stop, stop_garanti: o.guaranteedStop, niveau: c.level };
    await telegram(env, c.dealStatus === 'ACCEPTED'
      ? `Or — Stratégie ${ENTRY_DAYS}/${EXIT_DAYS} : ENTRÉE ACHAT exécutée à ${fmt(c.level)}, taille ${sz.size} (≈ ${sz.value.toFixed(0)} ${currency}), stop de protection ${fmt(d.stop)}${o.guaranteedStop ? ' (garanti)' : ''}. Sortie si une clôture journalière passe sous ${fmt(st.nextExit)}.`
      : `Or — Stratégie ${ENTRY_DAYS}/${EXIT_DAYS} : l'ENTRÉE a été refusée par Capital.com (${c.reason || c.dealStatus}).`);
    return out;
  }
  if (d.action === 'trail' && cfg.enabled) {
    try {
      const { j: o } = await cap.req('PUT', `/positions/${holding.dealId}`, holding.guaranteedStop ? { guaranteedStop: true, stopLevel: d.stop } : { stopLevel: d.stop });
      const c = await confirm(cap, o.dealReference);
      out.statut = c.dealStatus === 'ACCEPTED' ? `stop remonté à ${d.stop}` : `stop non modifié : ${c.reason || c.dealStatus}`;
    } catch (e) { out.statut = `stop non modifié : ${e.message}`; }
  }
  return out;
}

/** Ouvre une session Capital.com (et choisit le sous-compte si CAPITAL_ACCOUNT_ID). */
export async function connect(env = process.env, cfg = readConfig(env)) {
  const cap = new Capital(env.CAPITAL_BASE_URL || (cfg.live ? BASE.live : BASE.demo)); // CAPITAL_BASE_URL : tests uniquement
  const sess = await cap.login(env.CAPITAL_API_KEY, env.CAPITAL_IDENTIFIER, env.CAPITAL_PASSWORD);
  if (cfg.accountId && sess.currentAccountId !== cfg.accountId) await cap.req('PUT', '/session', { accountId: cfg.accountId });
  return { cap, sess };
}

/**
 * Un signal ne change qu'à la clôture d'une bougie : l'analyse complète n'a lieu que dans
 * les 6 minutes qui suivent une clôture (toutes les clôtures tombent sur une heure ronde, ou
 * un quart d'heure en 15m). Le reste du temps, l'appel répond aussitôt, sans session Capital.com,
 * ce qui permet un appel chaque minute 24 h/24 sans épuiser les quotas.
 */
export function inAnalysisWindow(tf, nowMs = Date.now(), windowMin = 6) {
  const step = tf === '15m' ? 15 * 60e3 : 3600e3;
  return nowMs % step < windowMin * 60e3;
}

/** Taux devise de cotation -> devise du compte, via les paires Capital.com. */
export async function conversion(cap, from, to) {
  if (!from || from === to) return 1;
  for (const [epic, inv] of [[`${from}${to}`, false], [`${to}${from}`, true]]) {
    try {
      const { j } = await cap.req('GET', `/markets/${epic}`);
      const m = (j.snapshot.bid + j.snapshot.offer) / 2;
      if (m > 0) return inv ? 1 / m : m;
    } catch { /* paire suivante */ }
  }
  throw new Error(`conversion ${from} -> ${to} introuvable`);
}

export async function run(env = process.env, { force = false, now = Date.now() } = {}) {
  const cfg = readConfig(env);
  const report = {
    mode: cfg.live ? 'RÉEL' : 'démo', ordres: cfg.enabled ? 'activés' : 'simulation (AUTOTRADE_ENABLED≠true)',
    timeframe: cfg.tf, risque: `${cfg.robotRiskPct} %`, at: new Date(now).toISOString(), signaux: [], trades: [], erreurs: [],
  };
  if (!force && !inAnalysisWindow(cfg.tf, now)) return { ...report, robot: 'en attente de la prochaine clôture de bougie' };
  const { cap, sess } = await connect(env, cfg);
  const sw = await switches(cap);
  if (!cfg.robot1h) sw.robot = false; // ROBOT_1H_ENABLED=false : seule la stratégie 55/20 peut trader
  const do5520 = sw.strat5520 && (force || in5520Window(now));
  report.strategie5520 = sw.strat5520 ? (do5520 ? {} : 'en marche : vérifiée à la minute 2 de chaque heure') : 'arrêtée';
  // Robot arrêté par le bouton de l'application : rien n'est analysé ni tradé.
  const off = cfg.robot1h ? 'arrêté (bouton de l\'application)' : 'désactivé (ROBOT_1H_ENABLED=false)';
  if (!sw.robot && !do5520) return { ...report, robot: off, ordres: sw.strat5520 ? report.ordres : 'aucun' };
  report.robot = sw.robot ? 'en marche' : off;
  const { j: accs } = await cap.req('GET', '/accounts');
  const acc = (accs.accounts || []).find((a) => a.accountId === (cfg.accountId || sess.currentAccountId)) || accs.accounts?.[0];
  const balance = acc?.balance?.balance ?? sess.accountInfo?.balance;
  const currency = acc?.currency || sess.currencyIsoCode;
  report.compte = { id: acc?.accountId, devise: currency, solde: balance };

  const { j: pos } = await cap.req('GET', '/positions');
  const openEpics = new Set((pos.positions || []).map((p) => p.market?.epic));
  report.marches_ouverts = [...openEpics];

  // 0. Stratégie 55/20 sur l'or (avant le robot 1h, qui ne trade pas un marché déjà ouvert)
  if (do5520) {
    try {
      report.strategie5520 = await run5520(cap, env, cfg, { positions: pos.positions, balance, currency, now });
      if (find5520(pos.positions) || report.strategie5520.statut === 'position ouverte') openEpics.add(EPICS.XAUUSD);
    } catch (e) {
      report.strategie5520 = { erreur: e.message };
      report.erreurs.push(`Stratégie 55/20 : ${e.message}`);
    }
  }
  if (!sw.robot) return report;

  // 1. Signaux sur bougies closes
  // Un marché à la fois, espacés de 150 ms : sous la limite de Capital.com (429 sinon).
  // L'or n'est pas tradé par le robot quand une position y est déjà ouverte (55/20 ou autre) : voir openEpics.
  const markets = cfg.markets;
  const signals = (await pool(markets, 1, async (m) => {
    const epic = EPICS[m.id];
    await sleep(150);
    try {
      const { j } = await cap.req('GET', `/prices/${epic}?resolution=${RESOLUTION[cfg.tf]}&max=500`);
      const sig = newStrongSignal(closedOnly(capitalToCandles(j), cfg.tf));
      if (!sig) return null;
      report.signaux.push({ marche: m.label, note: sig.rating, score: sig.score, nouveau: !!sig.side });
      return sig.side ? { m, epic, sig } : null;
    } catch (e) {
      report.erreurs.push(`${m.label} : ${e.message}`);
      return null;
    }
  })).filter(Boolean).sort((a, b) => Math.abs(b.sig.score) - Math.abs(a.sig.score));

  // 2. Exécution
  for (const { m, epic, sig } of signals) {
    const t = { marche: m.label, epic, sens: sig.side === 'BUY' ? 'Achat fort' : 'Vente forte', score: sig.score };
    report.trades.push(t);
    if (openEpics.has(epic)) { t.statut = 'ignoré : une position est déjà ouverte sur ce marché'; continue; }
    if (openEpics.size >= cfg.maxOpen) { t.statut = `ignoré : ${cfg.maxOpen} marchés déjà ouverts (MAX_OPEN_MARKETS)`; continue; }
    try {
      const { j: md } = await cap.req('GET', `/markets/${epic}`);
      if (md.snapshot?.marketStatus !== 'TRADEABLE') { t.statut = `ignoré : marché ${md.snapshot?.marketStatus}`; continue; }
      const rules = md.dealingRules || {};
      const price = (md.snapshot.bid + md.snapshot.offer) / 2;
      const conv = await conversion(cap, md.instrument?.currency, currency);
      const stopDistance = Math.abs(sig.plan.entry - sig.plan.stop);
      const sz = positionSize({
        balance, riskPct: cfg.robotRiskPct, stopDistance, lotSize: md.instrument?.lotSize || 1, quoteToAccount: conv,
        step: rules.minSizeIncrement?.value, min: rules.minDealSize?.value, max: rules.maxDealSize?.value,
      });
      if (!sz.size) { t.statut = `ignoré : ${sz.reason}`; continue; }
      const { orders, reason } = buildOrders({
        epic, signal: sig, size: sz.size, step: rules.minSizeIncrement?.value, min: rules.minDealSize?.value,
        priceDecimals: md.snapshot.decimalPlacesFactor ?? 5, minDistance: minStopDistance(rules, price),
      });
      if (!orders.length) { t.statut = `ignoré : ${reason}`; continue; }
      t.risque_compte = +sz.risk.toFixed(2);
      t.plan = { entree: sig.plan.entry, stop: sig.plan.stop, tp1: sig.plan.tp1, tp2: sig.plan.tp2 };
      t.ordres = orders.map(({ label, size, stopDistance: sd, profitDistance: pd }) => ({ objectif: label, taille: size, distance_stop: sd, distance_objectif: pd }));
      if (!cfg.enabled) { t.statut = 'simulation : ordres non envoyés'; continue; }
      t.confirmations = [];
      let g = false;
      for (const { label, guaranteedStop: _g, ...body } of orders) {
        const o = await openPosition(cap, body, { rules, price, guaranteed: g });
        g = o.guaranteedStop;
        const { j: c } = await cap.req('GET', `/confirms/${o.dealReference}`);
        t.confirmations.push({ objectif: label, statut: c.dealStatus, niveau: c.level, raison: c.reason });
      }
      t.statut = t.confirmations.every((c) => c.statut === 'ACCEPTED') ? 'exécuté' : 'rejeté en partie (voir confirmations)';
      await telegram(env, `Robot or 1h — ${m.label} : ${t.sens} ${t.statut}. Entrée ≈ ${t.confirmations[0]?.niveau ?? sig.plan.entry}, stop ${sig.plan.stop.toPrecision(6)}, objectifs ${sig.plan.tp1.toPrecision(6)} / ${sig.plan.tp2.toPrecision(6)}, risque ${t.risque_compte} ${currency}.`);
      openEpics.add(epic);
    } catch (e) {
      t.statut = `erreur : ${e.message}`;
    }
  }
  return report;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const secret = process.env.CRON_SECRET;
  if (!secret) return res.status(503).json({ error: 'Trading automatique non configuré : définissez CRON_SECRET.' });
  if (req.headers.authorization !== `Bearer ${secret}`) return res.status(401).json({ error: 'Non autorisé.' });
  if (!process.env.CAPITAL_API_KEY || !process.env.CAPITAL_IDENTIFIER || !process.env.CAPITAL_PASSWORD) {
    return res.status(503).json({ error: 'Identifiants Capital.com manquants (CAPITAL_API_KEY, CAPITAL_IDENTIFIER, CAPITAL_PASSWORD).' });
  }
  try {
    // Appelé chaque minute par cron-job.org. Seule la copie automatique du meilleur trader du jour
    // passe des ordres : le robot or 1h et la stratégie 55/20 ne sont plus lancés.
    // ?dry=1 : passage complet en simulation (aucun ordre, rien enregistré).
    const dry = req.query?.dry === '1';
    const t0 = Date.now();
    const report = await runCopy(process.env, { dry, reselect: dry && req.query?.force === '1' });
    report.duree_ms = Date.now() - t0;
    if (dry) report.verification = 'simulation : aucun ordre envoyé';
    if (report.actions?.length || report.recherche || /erreur/.test(report.statut)) console.log(JSON.stringify(report));
    return res.status(200).json(report);
  } catch (e) {
    console.error(e);
    return res.status(502).json({ error: e.message });
  }
}
