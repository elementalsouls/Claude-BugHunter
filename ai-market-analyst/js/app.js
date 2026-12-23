// Interface de l'application. Tout tourne dans le navigateur ; seules les
// fonctions /api/forex (données forex) et /api/ai (analyste IA) sont côté serveur.

import { MARKETS, TIMEFRAMES, TF_MS, market, getCandles, fmtPrice } from './data.js';
import {
  analyze, computeSeries, scoreAt, multiTimeframe, backtestSignals, ratingLabel, SIGNAL_THRESHOLD,
} from './engine.js';
import { firstTouch, rMultiple } from './outcome.js';
import { breakout5520, closedDaily, newEvent5520, ENTRY_DAYS, EXIT_DAYS } from './strategy5520.js';
import { localAnalysis, localChat } from './localAnalyst.js';
import { robotCandidates, robotPortfolio, robotStats, defaultCostPct } from './robotBacktest.js';

const $ = (id) => document.getElementById(id);
const LC = window.LightweightCharts;

// ---------------------------------------------------------------------------
// Utilitaires

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = (v, d = 1) => (Number.isFinite(v) ? `${v > 0 ? '+' : ''}${v.toFixed(d)} %` : '—');
const num = (v, d = 2) => (Number.isFinite(v) ? v.toLocaleString('fr-FR', { maximumFractionDigits: d, minimumFractionDigits: d }) : '—');
const dt = (t) => new Date(t * 1000).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const DEC = { BUY: 'Achat', SELL: 'Vente', NEUTRAL: 'Neutre' };
const pill = (d, text) => `<span class="pill ${d}">${d === 'BUY' ? '▲' : d === 'SELL' ? '▼' : '■'} ${esc(text ?? DEC[d])}</span>`;
const demoPill = (data) => (data?.demo ? ' <span class="pill demo" title="Source injoignable : série simulée">Démo</span>' : '');

function store(key, fallback) {
  try { return JSON.parse(localStorage.getItem(`ama.${key}`)) ?? fallback; } catch { return fallback; }
}
function save(key, value) { localStorage.setItem(`ama.${key}`, JSON.stringify(value)); }

let toastTimer;
function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 4000);
}

function fillSelect(el, items, value) {
  el.innerHTML = items.map((x) => `<option value="${esc(x.value)}">${esc(x.label)}</option>`).join('');
  if (value) el.value = value;
}
const marketOptions = MARKETS.map((m) => ({ value: m.id, label: `${m.label} — ${m.name}` }));
const tfOptions = TIMEFRAMES.map((t) => ({ value: t, label: t }));

// Couleur divergente du score (rouge <-> gris <-> vert), toujours accompagnée d'un libellé
function scoreColor(score) {
  const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
  const neutral = [56, 56, 56];
  const t = Math.min(1, Math.abs(score) / 70);
  const rgb = score >= 0 ? mix(neutral, [8, 128, 28], t) : mix(neutral, [184, 48, 47], t);
  return `rgb(${rgb.join(',')})`;
}

function change24(candles, tf) {
  const n = Math.max(1, Math.round(86400e3 / TF_MS[tf]));
  const a = candles[candles.length - 1 - n];
  const b = candles[candles.length - 1];
  return a ? ((b.close - a.close) / a.close) * 100 : NaN;
}

async function pool(items, size, fn) {
  const out = new Array(items.length);
  let k = 0;
  await Promise.all(Array.from({ length: size }, async () => {
    while (k < items.length) {
      const i = k++;
      out[i] = await fn(items[i], i);
    }
  }));
  return out;
}

// ---------------------------------------------------------------------------
// État partagé

const state = {
  scan: {}, // tf -> { at, rows }
  current: null, // { id, tf, data, res, mtf }
  chat: [],
};

async function analyzeMarket(id, tf) {
  const data = await getCandles(id, tf);
  const res = analyze(data.candles);
  return { m: market(id), tf, data, res, change: change24(data.candles, tf) };
}

async function scanAll(tf, { force = false, onProgress } = {}) {
  const cached = state.scan[tf];
  if (!force && cached && Date.now() - cached.at < 60e3) return cached.rows;
  let done = 0;
  const rows = await pool(MARKETS, 4, async (m) => {
    try {
      const r = await analyzeMarket(m.id, tf);
      return r;
    } catch (e) {
      return { m, tf, error: e.message };
    } finally {
      done++;
      onProgress?.(done, MARKETS.length);
    }
  });
  state.scan[tf] = { at: Date.now(), rows };
  return rows;
}

// ---------------------------------------------------------------------------
// Navigation

const views = {};
function show(view) {
  document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
  document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${view}`));
  // Changer d'onglet sans faire sauter la page : l'onglet actif reste visible dans la barre,
  // et l'historique n'est pas encombré (replaceState plutôt que location.hash).
  const tab = document.querySelector(`.tabs button[data-view="${view}"]`);
  tab?.scrollIntoView({ block: 'nearest', inline: 'center' });
  if (location.hash !== `#${view}`) history.replaceState(null, '', `#${view}`);
  window.scrollTo(0, 0);
  views[view]?.();
}
document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => show(b.dataset.view)));

function openAnalysis(id, tf) {
  $('anMarket').value = id;
  if (tf) $('anTf').value = tf;
  show('analysis');
}

// ---------------------------------------------------------------------------
// Tableau de bord

function kpi(label, value, cls = '') {
  return `<div class="kpi"><div class="label">${esc(label)}</div><div class="value ${cls}">${value}</div></div>`;
}

async function renderDashboard(force = false) {
  const tf = $('dashTf').value;
  $('dashStatus').textContent = 'Analyse des marchés…';
  const rows = await scanAll(tf, { force, onProgress: (d, n) => { $('dashStatus').textContent = `Analyse des marchés… ${d}/${n}`; } });
  const ok = rows.filter((r) => r.res);
  const demo = ok.filter((r) => r.data.demo).length;
  $('dashStatus').innerHTML = `${ok.length} marchés analysés en ${esc(tf)} · ${new Date().toLocaleTimeString('fr-FR')}${demo ? ` · <span class="pill demo">${demo} en données simulées (source injoignable)</span>` : ''}`;
  const count = (d) => ok.filter((r) => r.res.decision === d).length;
  const avg = (type) => {
    const xs = ok.filter((r) => r.m.type === type);
    return xs.length ? Math.round(xs.reduce((t, r) => t + r.res.score, 0) / xs.length) : 0;
  };
  const ac = avg('crypto');
  const af = avg('forex');
  $('dashKpis').innerHTML = [
    kpi('Signaux d\'achat', count('BUY'), 'up'),
    kpi('Signaux de vente', count('SELL'), 'down'),
    kpi('Neutres', count('NEUTRAL')),
    kpi('Sentiment crypto', `${ac > 0 ? '+' : ''}${ac} · ${ratingLabel(ac)}`, ac > 0 ? 'up' : ac < 0 ? 'down' : ''),
    kpi('Sentiment forex', `${af > 0 ? '+' : ''}${af} · ${ratingLabel(af)}`, af > 0 ? 'up' : af < 0 ? 'down' : ''),
  ].join('');

  const tile = (r) => {
    if (!r.res) return `<div class="tile" style="background:#222">${esc(r.m.label)}<span class="meta">Erreur</span></div>`;
    return `<button class="tile" style="background:${scoreColor(r.res.score)}" data-id="${r.m.id}"
      title="${esc(r.m.name)} — score ${r.res.score}, confiance ${r.res.confidence} %, ${esc(r.res.regime.label)}">
      <span class="sym">${esc(r.m.label)}</span>
      <span class="meta">${esc(r.res.rating)} · ${r.res.score > 0 ? '+' : ''}${r.res.score}</span>
      <span class="meta">${fmtPrice(r.res.price, r.m.id)} · ${pct(r.change)}${r.data.demo ? ' · démo' : ''}</span>
    </button>`;
  };
  $('heatCrypto').innerHTML = rows.filter((r) => r.m.type === 'crypto').map(tile).join('');
  $('heatForex').innerHTML = rows.filter((r) => r.m.type === 'forex').map(tile).join('');
  document.querySelectorAll('.heatmap .tile[data-id]').forEach((el) => el.addEventListener('click', () => openAnalysis(el.dataset.id, tf)));

  const top = ok.filter((r) => r.res.decision !== 'NEUTRAL').sort((a, b) => b.res.confidence - a.res.confidence).slice(0, 6);
  $('dashTop').innerHTML = top.length ? `<table class="table"><tbody>${top.map((r) => `<tr data-id="${r.m.id}" style="cursor:pointer">
    <td><strong>${esc(r.m.label)}</strong>${demoPill(r.data)}</td><td>${pill(r.res.decision, r.res.rating)}</td>
    <td class="num">Confiance ${r.res.confidence} %</td><td class="num">R:R ${num(r.res.plan.rr2, 1)}</td></tr>`).join('')}</tbody></table>`
    : '<p class="muted">Aucun signal franc pour le moment : le marché manque de direction sur cette unité de temps.</p>';
  const movers = [...ok].sort((a, b) => Math.abs(b.change) - Math.abs(a.change)).slice(0, 6);
  $('dashMovers').innerHTML = `<table class="table"><tbody>${movers.map((r) => `<tr data-id="${r.m.id}" style="cursor:pointer">
    <td><strong>${esc(r.m.label)}</strong></td><td class="num">${fmtPrice(r.res.price, r.m.id)}</td>
    <td class="num ${r.change >= 0 ? 'up' : 'down'}">${pct(r.change, 2)} sur 24 h</td></tr>`).join('')}</tbody></table>`;
  document.querySelectorAll('#dashTop tr, #dashMovers tr').forEach((el) => el.addEventListener('click', () => openAnalysis(el.dataset.id, tf)));
}

// ---------------------------------------------------------------------------
// Analyse détaillée + graphique

const chartOpts = {
  layout: { background: { color: '#191919' }, textColor: '#9c9c9c' },
  grid: { vertLines: { color: '#262626' }, horzLines: { color: '#262626' } },
  rightPriceScale: { borderColor: '#474747' },
  timeScale: { borderColor: '#474747', timeVisible: true },
  crosshair: { mode: 0 },
};
let chart;
let rsiChart;
const ser = {};
let priceLines = [];

function ensureCharts() {
  if (chart) return;
  chart = LC.createChart($('chart'), { ...chartOpts, autoSize: true });
  ser.candles = chart.addCandlestickSeries({
    upColor: '#0aac23', downColor: '#dc3c3d', borderVisible: false, wickUpColor: '#0aac23', wickDownColor: '#dc3c3d',
  });
  const line = (color, title) => chart.addLineSeries({ color, lineWidth: 2, priceLineVisible: false, lastValueVisible: false, title, crosshairMarkerVisible: false });
  ser.ema20 = line('#4f8cff', 'EMA 20');
  ser.ema50 = line('#fbb315', 'EMA 50');
  ser.ema200 = line('#b46ef0', 'EMA 200');
  const bbLine = () => chart.addLineSeries({ color: 'rgba(156,156,156,.6)', lineWidth: 1, lineStyle: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
  ser.bbU = bbLine();
  ser.bbL = bbLine();
  rsiChart = LC.createChart($('chartRsi'), { ...chartOpts, autoSize: true, timeScale: { ...chartOpts.timeScale, visible: false } });
  ser.rsi = rsiChart.addLineSeries({ color: '#4f8cff', lineWidth: 2, priceLineVisible: false, title: 'RSI 14' });
  ser.rsi.createPriceLine({ price: 70, color: '#474747', lineStyle: 2, lineWidth: 1, axisLabelVisible: false });
  ser.rsi.createPriceLine({ price: 30, color: '#474747', lineStyle: 2, lineWidth: 1, axisLabelVisible: false });
  chart.timeScale().subscribeVisibleLogicalRangeChange((r) => r && rsiChart.timeScale().setVisibleLogicalRange(r));
  // Légende OHLC au survol
  const legend = document.createElement('div');
  legend.className = 'small muted';
  legend.style.cssText = 'position:absolute;left:12px;top:8px;z-index:3;pointer-events:none;font-variant-numeric:tabular-nums';
  $('chart').style.position = 'relative';
  $('chart').appendChild(legend);
  chart.subscribeCrosshairMove((p) => {
    const c = p?.seriesData?.get(ser.candles);
    const id = state.current?.id ?? '';
    legend.textContent = c ? `O ${fmtPrice(c.open, id)}  H ${fmtPrice(c.high, id)}  B ${fmtPrice(c.low, id)}  C ${fmtPrice(c.close, id)}` : '';
  });
}

function lineData(candles, arr) {
  return candles.map((c, i) => ({ time: c.time, value: arr[i] })).filter((p) => Number.isFinite(p.value));
}

/** Marqueurs : barres où le moteur bascule vers un signal (confiance >= 55, 8 barres d'écart min.). */
function signalMarkers(series, lookback = 200) {
  const out = [];
  let prev = 'NEUTRAL';
  let lastAt = -Infinity;
  const start = Math.max(210, series.candles.length - lookback);
  for (let i = start; i < series.candles.length; i++) {
    const r = scoreAt(series, i);
    const d = r.confidence >= 55 ? r.decision : 'NEUTRAL';
    if (d !== 'NEUTRAL' && d !== prev && i - lastAt >= 8) {
      lastAt = i;
      out.push({
        time: r.time, position: d === 'BUY' ? 'belowBar' : 'aboveBar', color: d === 'BUY' ? '#53c556' : '#f07172',
        shape: d === 'BUY' ? 'arrowUp' : 'arrowDown', text: d === 'BUY' ? 'Achat' : 'Vente',
      });
    }
    prev = d;
  }
  return out;
}

function drawChart() {
  const { data, res, id } = state.current;
  ensureCharts();
  const c = data.candles;
  const s = res.series;
  ser.candles.setData(c.map(({ time, open, high, low, close }) => ({ time, open, high, low, close })));
  ser.ema20.setData(lineData(c, s.ema20));
  ser.ema50.setData(lineData(c, s.ema50));
  ser.ema200.setData(lineData(c, s.ema200));
  const bb = $('anBB').checked;
  ser.bbU.setData(bb ? lineData(c, s.bbUpper) : []);
  ser.bbL.setData(bb ? lineData(c, s.bbLower) : []);
  ser.rsi.setData(lineData(c, s.rsi));
  const fmt = { type: 'price', precision: id.endsWith('USDT') ? (res.price < 1 ? 5 : 2) : id.endsWith('JPY') ? 3 : id === 'XAUUSD' ? 2 : 5 };
  fmt.minMove = 10 ** -fmt.precision;
  ser.candles.applyOptions({ priceFormat: fmt });
  ser.candles.setMarkers($('anMarkers').checked ? signalMarkers(s) : []);
  priceLines.forEach((l) => ser.candles.removePriceLine(l));
  priceLines = [];
  const add = (price, color, title, style = 2) => priceLines.push(ser.candles.createPriceLine({ price, color, lineWidth: 1, lineStyle: style, axisLabelVisible: true, title }));
  if ($('anLevels').checked) {
    res.levels.supports.slice(0, 3).forEach((l) => add(l.price, 'rgba(83,197,86,.55)', `S ×${l.touches}`, 1));
    res.levels.resistances.slice(0, 3).forEach((l) => add(l.price, 'rgba(240,113,114,.55)', `R ×${l.touches}`, 1));
  }
  if (res.plan) {
    add(res.plan.stop, '#dc3c3d', 'Stop', 0);
    add(res.plan.tp1, '#0aac23', 'TP1', 0);
    add(res.plan.tp2, '#0aac23', 'TP2', 0);
  }
  chart.timeScale().setVisibleLogicalRange({ from: c.length - 150, to: c.length + 5 });
}

function renderVerdict() {
  const { res, data, id, tf } = state.current;
  const pos = (res.score + 100) / 2;
  $('anVerdict').innerHTML = `
    <div class="row between"><span class="muted">${esc(market(id).label)} · ${esc(tf)}${demoPill(data)}</span><span class="muted small">${dt(res.time)}</span></div>
    <div class="rating ${res.decision === 'BUY' ? 'up' : res.decision === 'SELL' ? 'down' : ''}">${esc(res.rating)}</div>
    <div class="gauge" role="img" aria-label="Score ${res.score} sur une échelle de -100 à +100"><span class="needle" style="left:${pos}%"></span></div>
    <div class="gauge-labels"><span>Vente forte</span><span>Neutre</span><span>Achat fort</span></div>
    <dl class="kv" style="margin-top:10px">
      <dt>Score du moteur</dt><dd>${res.score > 0 ? '+' : ''}${res.score} / 100</dd>
      <dt>Confiance</dt><dd>${res.confidence} %</dd>
      <dt>Régime</dt><dd>${esc(res.regime.label)}</dd>
      <dt>Prix</dt><dd>${fmtPrice(res.price, id)}</dd>
      <dt>Volatilité (ATR)</dt><dd>${num(res.snapshot.atrPct, 2)} %</dd>
    </dl>
    <div class="bar" title="Confiance"><span style="width:${res.confidence}%"></span></div>`;
  const p = res.plan;
  $('anPlan').innerHTML = p ? `<h2>Plan de trade ${pill(res.decision, p.side === 'long' ? 'Long' : 'Short')}</h2>
    <dl class="kv">
      <dt>Entrée</dt><dd>${fmtPrice(p.entry, id)}</dd>
      <dt>Stop-loss</dt><dd class="down">${fmtPrice(p.stop, id)}</dd>
      <dt>Objectif 1</dt><dd class="up">${fmtPrice(p.tp1, id)} (${num(p.rr1, 1)} R)</dd>
      <dt>Objectif 2</dt><dd class="up">${fmtPrice(p.tp2, id)} (${num(p.rr2, 1)} R)</dd>
      <dt>Risque</dt><dd>${num((p.risk / p.entry) * 100, 2)} % du prix</dd>
    </dl>` : `<h2>Plan de trade</h2><p class="muted">Pas de trade proposé : le score (${res.score}) reste entre −${SIGNAL_THRESHOLD} et +${SIGNAL_THRESHOLD}. Attendre une confirmation.</p>`;
}

function renderMtf() {
  const { mtf, id } = state.current;
  if (!mtf) { $('anMtf').innerHTML = '<h2>Multi-unités de temps</h2><p class="muted">Calcul…</p>'; return; }
  const syn = multiTimeframe(Object.fromEntries(Object.entries(mtf).map(([k, v]) => [k, v?.res])));
  $('anMtf').innerHTML = `<h2>Multi-unités de temps</h2>
    <table class="table"><tbody>${TIMEFRAMES.map((tf) => {
      const r = mtf[tf]?.res;
      return r ? `<tr data-tf="${tf}" style="cursor:pointer"><td>${tf}${demoPill(mtf[tf].data)}</td><td>${pill(r.decision, r.rating)}</td><td class="num">${r.score > 0 ? '+' : ''}${r.score}</td></tr>`
        : `<tr><td>${tf}</td><td colspan="2" class="muted">indisponible</td></tr>`;
    }).join('')}</tbody></table>
    <p style="margin:8px 0 0">Synthèse : <strong>${esc(syn.rating)}</strong> (${syn.score > 0 ? '+' : ''}${syn.score})
    ${syn.aligned ? '<br><span class="up">Toutes les unités de temps sont alignées.</span>' : '<br><span class="muted">Unités de temps non alignées : prudence.</span>'}</p>`;
  $('anMtf').querySelectorAll('tr[data-tf]').forEach((tr) => tr.addEventListener('click', () => { $('anTf').value = tr.dataset.tf; loadAnalysis(); }));
  void id;
}

function renderDetails() {
  const { res, id } = state.current;
  $('anReasons').innerHTML = res.reasons.map((r) => `<li data-mark="${r.supports ? '✓' : '✗'}" class="${r.supports ? '' : 'muted'}">${esc(r.text)}</li>`).join('');

  const groups = { trend: 'Tendance', momentum: 'Momentum', oscillator: 'Oscillateurs', structure: 'Structure' };
  $('anSummary').innerHTML = Object.entries(groups).map(([g, label]) => {
    const vs = res.votes.filter((v) => v.group === g);
    const buy = vs.filter((v) => v.value > 0.2).length;
    const sell = vs.filter((v) => v.value < -0.2).length;
    const neu = vs.length - buy - sell;
    const sc = Math.round(res.groups[g] * 100);
    const w = (n) => (vs.length ? (n / vs.length) * 100 : 0);
    return `<div class="summary-row"><span>${label}</span>
      <div><div class="stack" title="${buy} achat · ${neu} neutre · ${sell} vente">
        <span style="width:${w(sell)}%;background:#dc3c3d"></span><span style="width:${w(neu)}%;background:#474747"></span><span style="width:${w(buy)}%;background:#0aac23"></span>
      </div><span class="small muted">${sell} vente · ${neu} neutre · ${buy} achat</span></div>
      <strong class="num ${sc > 0 ? 'up' : sc < 0 ? 'down' : ''}" style="text-align:right">${sc > 0 ? '+' : ''}${sc}</strong></div>`;
  }).join('');

  const sn = res.snapshot;
  const row = (k, v, note = '') => `<tr><td>${k}</td><td class="num">${v}</td><td class="muted small">${note}</td></tr>`;
  $('anIndicators').innerHTML = `<table class="table"><tbody>
    ${row('RSI 14', num(sn.rsi, 1), sn.rsi > 70 ? 'surachat' : sn.rsi < 30 ? 'survente' : 'neutre')}
    ${row('MACD (hist.)', num(sn.macdHist, 5), sn.macdHist > 0 ? 'haussier' : 'baissier')}
    ${row('ADX 14', num(sn.adx, 1), sn.adx > 25 ? 'tendance' : 'faible')}
    ${row('Stochastique %K', num(sn.stochK, 1), sn.stochK > 80 ? 'surachat' : sn.stochK < 20 ? 'survente' : '')}
    ${row('CCI 20', num(sn.cci, 0), '')}
    ${row('EMA 20', fmtPrice(sn.ema20, id), res.price > sn.ema20 ? 'prix au-dessus' : 'prix en dessous')}
    ${row('EMA 50', fmtPrice(sn.ema50, id), res.price > sn.ema50 ? 'prix au-dessus' : 'prix en dessous')}
    ${row('EMA 200', fmtPrice(sn.ema200, id), res.price > sn.ema200 ? 'prix au-dessus' : 'prix en dessous')}
    ${row('ATR 14', fmtPrice(sn.atr, id), `${num(sn.atrPct, 2)} %`)}
  </tbody></table>`;

  const lv = (arr, cls) => arr.map((l) => `<tr><td class="${cls}">${fmtPrice(l.price, id)}</td><td class="num">${l.touches} contact${l.touches > 1 ? 's' : ''}</td><td class="num muted">${pct(((l.price - res.price) / res.price) * 100, 2)}</td></tr>`).join('');
  $('anLevelsBox').innerHTML = `<table class="table"><thead><tr><th>Résistances</th><th class="num">Force</th><th class="num">Distance</th></tr></thead>
    <tbody>${lv([...res.levels.resistances].reverse(), 'down') || '<tr><td colspan="3" class="muted">aucune au-dessus</td></tr>'}
    <tr><td><strong>Prix ${fmtPrice(res.price, id)}</strong></td><td></td><td></td></tr>
    ${lv(res.levels.supports, 'up') || '<tr><td colspan="3" class="muted">aucun en dessous</td></tr>'}</tbody></table>`;
  $('anPatterns').innerHTML = res.patterns.length
    ? `<ul class="reasons">${res.patterns.map((p) => `<li data-mark="${p.bias > 0 ? '▲' : p.bias < 0 ? '▼' : '■'}">${esc(p.name)} <span class="muted small">${p.bias > 0 ? 'haussier' : p.bias < 0 ? 'baissier' : 'neutre'}</span></li>`).join('')}</ul>`
    : '<p class="muted">Aucune figure notable sur les dernières bougies.</p>';
}

let loadSeq = 0;
async function loadAnalysis(force = false) {
  const id = $('anMarket').value;
  const tf = $('anTf').value;
  const seq = ++loadSeq;
  $('anSource').textContent = 'Chargement…';
  try {
    const r = await analyzeMarket(id, tf);
    if (seq !== loadSeq) return;
    state.current = { id, tf, data: r.data, res: r.res, mtf: null };
    $('anSource').innerHTML = `Source : ${esc(r.data.source)} · ${r.data.candles.length} bougies${r.data.demo ? ' · <span class="pill demo">Données simulées : la source réelle est injoignable</span>' : ''}`;
    drawChart();
    renderVerdict();
    renderDetails();
    renderMtf();
    $('anAi').innerHTML = '<span class="muted">L\'IA relit l\'analyse technique (toutes unités de temps) et rend un verdict argumenté.</span>';
    const mtf = {};
    await Promise.all(TIMEFRAMES.map(async (t) => {
      try { mtf[t] = t === tf ? r : await analyzeMarket(id, t); } catch { mtf[t] = null; }
    }));
    if (seq !== loadSeq) return;
    state.current.mtf = mtf;
    renderMtf();
  } catch (e) {
    $('anSource').textContent = `Erreur : ${e.message}`;
  }
  void force;
}

/** Contexte compact envoyé à l'IA. */
function aiContext(cur) {
  const pick = (r) => r && {
    score: r.score, note: r.rating, confiance: r.confidence, regime: r.regime.label,
    indicateurs: Object.fromEntries(Object.entries(r.snapshot).map(([k, v]) => [k, Number.isFinite(v) ? +v.toPrecision(6) : null])),
    plan: r.plan && Object.fromEntries(Object.entries(r.plan).map(([k, v]) => [k, typeof v === 'number' ? +v.toPrecision(6) : v])),
    supports: r.levels.supports.slice(0, 3).map((l) => ({ prix: +l.price.toPrecision(6), contacts: l.touches })),
    resistances: r.levels.resistances.slice(0, 3).map((l) => ({ prix: +l.price.toPrecision(6), contacts: l.touches })),
    figures: r.patterns.map((p) => p.name),
    raisons: (r.reasons || []).map((x) => x.text),
  };
  const m = market(cur.id);
  return {
    marche: m.label, type: m.type, unite_principale: cur.tf, prix: cur.res.price,
    date: new Date(cur.res.time * 1000).toISOString(),
    donnees_simulees: !!cur.data.demo,
    analyse: pick(cur.res),
    autres_unites: Object.fromEntries(Object.entries(cur.mtf || {}).filter(([t, v]) => t !== cur.tf && v).map(([t, v]) => [t, pick(v.res)])),
  };
}

/**
 * Appelle /api/ai. Si la fonction serveur n'existe pas (site statique, serveur local
 * sans fonctions), l'analyste local du navigateur répond : il est gratuit et sans clé.
 */
async function callAi(payload) {
  const headers = { 'Content-Type': 'application/json' };
  const token = store('token', '');
  if (token) headers['x-app-token'] = token;
  let r;
  let j = null;
  try {
    r = await fetch('/api/ai', { method: 'POST', headers, body: JSON.stringify(payload) });
    j = await r.json();
  } catch { /* pas de fonction serveur */ }
  if (r?.ok && j) return j;
  if (j?.error && (r.status === 400 || r.status === 401)) throw new Error(j.error);
  const out = payload.mode === 'analysis'
    ? { analysis: localAnalysis(payload.context) }
    : { reply: localChat(payload.context, payload.messages[payload.messages.length - 1].content) };
  return { provider: 'local', model: 'Analyste local (dans le navigateur)', ...out };
}

async function askAi() {
  const cur = state.current;
  if (!cur) return;
  const btn = $('anAsk');
  btn.disabled = true;
  $('anAi').innerHTML = '<span class="muted">L\'IA analyse le marché…</span>';
  try {
    const { analysis: a, model, warning } = await callAi({ mode: 'analysis', context: aiContext(cur) });
    const d = a.verdict === 'ACHAT' ? 'BUY' : a.verdict === 'VENTE' ? 'SELL' : 'NEUTRAL';
    if (state.current === cur) cur.ai = { decision: d, verdict: a.verdict, conviction: a.conviction };
    const list = (xs) => `<ul>${(xs || []).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`;
    $('anAi').innerHTML = `<div class="ai-out">
      <div class="row">${pill(d, a.verdict)} <span>Conviction : <strong>${esc(a.conviction)} / 100</strong></span> <span class="muted small">${esc(model)}</span></div>
      ${warning ? `<p class="small" style="color:var(--warn)">${esc(warning)}</p>` : ''}
      <p>${esc(a.summary)}</p>
      <div class="grid2" style="margin-top:0"><div><h3>Scénario haussier</h3>${list(a.bull_case)}</div><div><h3>Scénario baissier</h3>${list(a.bear_case)}</div></div>
      <h3>Plan</h3><p>${esc(a.plan)}</p>
      <h3>Invalidation</h3><p>${esc(a.invalidation)}</p>
      <h3>Niveaux clés</h3><p>${(a.key_levels || []).map((l) => `${esc(l.label)} : <strong>${fmtPrice(l.price, cur.id)}</strong>`).join(' · ')}</p>
      <h3>Risques</h3>${list(a.risks)}
    </div>`;
  } catch (e) {
    $('anAi').innerHTML = `<span class="down">${esc(e.message)}</span>`;
  } finally {
    btn.disabled = false;
  }
}

// ---------------------------------------------------------------------------
// Scanner

let scanSort = { key: 'confidence', dir: -1 };
async function runScanner(force = false) {
  const tf = $('scTf').value;
  $('scStatus').textContent = 'Scan en cours…';
  const rows = await scanAll(tf, { force, onProgress: (d, n) => { $('scStatus').textContent = `Scan en cours… ${d}/${n}`; } });
  $('scStatus').textContent = `${rows.length} marchés · ${tf} · ${new Date().toLocaleTimeString('fr-FR')}`;
  renderScanner();
}

function renderScanner() {
  const tf = $('scTf').value;
  const rows = state.scan[tf]?.rows || [];
  const type = $('scType').value;
  const side = $('scSide').value;
  const minC = +$('scConf').value || 0;
  const val = {
    market: (r) => r.m.label, decision: (r) => r.res.score, score: (r) => r.res.score, confidence: (r) => r.res.confidence,
    change: (r) => r.change, rsi: (r) => r.res.snapshot.rsi, adx: (r) => r.res.snapshot.adx, regime: (r) => r.res.regime.label,
    rr: (r) => r.res.plan?.rr2 ?? -1,
  };
  const list = rows.filter((r) => r.res && (type === 'all' || r.m.type === type) && (side === 'all' || r.res.decision === side) && r.res.confidence >= minC)
    .sort((a, b) => {
      const x = val[scanSort.key](a);
      const y = val[scanSort.key](b);
      return (x > y ? 1 : x < y ? -1 : 0) * scanSort.dir;
    });
  const th = (k, l, cls = '') => `<th data-k="${k}" class="${cls}">${l}${scanSort.key === k ? (scanSort.dir > 0 ? ' ▲' : ' ▼') : ''}</th>`;
  $('scTable').innerHTML = `<thead><tr>${th('market', 'Marché')}${th('decision', 'Signal')}${th('score', 'Score', 'num')}${th('confidence', 'Confiance', 'num')}
    <th class="num">Prix</th>${th('change', '24 h', 'num')}${th('rsi', 'RSI', 'num')}${th('adx', 'ADX', 'num')}${th('regime', 'Régime')}${th('rr', 'R:R', 'num')}<th></th></tr></thead>
    <tbody>${list.map((r) => `<tr>
      <td><strong>${esc(r.m.label)}</strong>${demoPill(r.data)}</td><td>${pill(r.res.decision, r.res.rating)}</td>
      <td class="num">${r.res.score > 0 ? '+' : ''}${r.res.score}</td><td class="num">${r.res.confidence} %</td>
      <td class="num">${fmtPrice(r.res.price, r.m.id)}</td><td class="num ${r.change >= 0 ? 'up' : 'down'}">${pct(r.change, 2)}</td>
      <td class="num">${num(r.res.snapshot.rsi, 0)}</td><td class="num">${num(r.res.snapshot.adx, 0)}</td><td>${esc(r.res.regime.label)}</td>
      <td class="num">${r.res.plan ? num(r.res.plan.rr2, 1) : '—'}</td>
      <td><button class="btn small" data-open="${r.m.id}">Analyser</button></td></tr>`).join('') || '<tr><td colspan="11" class="muted">Aucun marché ne correspond aux filtres.</td></tr>'}</tbody>`;
  $('scTable').querySelectorAll('th[data-k]').forEach((h) => h.addEventListener('click', () => {
    scanSort = { key: h.dataset.k, dir: scanSort.key === h.dataset.k ? -scanSort.dir : -1 };
    renderScanner();
  }));
  $('scTable').querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => openAnalysis(b.dataset.open, tf)));
}

// ---------------------------------------------------------------------------
// Signaux + historique

async function runSignals() {
  const tf = $('sgTf').value;
  const minC = +$('sgConf').value || 0;
  $('sgCards').innerHTML = '<p class="muted">Génération des signaux…</p>';
  const rows = await scanAll(tf);
  const sigs = rows.filter((r) => r.res?.plan && r.res.confidence >= minC).sort((a, b) => b.res.confidence - a.res.confidence);
  const hist = store('signals', []);
  for (const r of sigs) {
    if (r.data.demo) continue; // on n'archive pas les signaux sur données simulées
    const exists = hist.some((h) => h.market === r.m.id && h.tf === tf && h.time === r.res.time);
    if (!exists) {
      hist.unshift({
        id: crypto.randomUUID(), market: r.m.id, tf, time: r.res.time, decision: r.res.decision, score: r.res.score,
        confidence: r.res.confidence, ...r.res.plan, status: 'open',
      });
    }
  }
  save('signals', hist.slice(0, 300));
  $('sgCards').innerHTML = sigs.map((r) => {
    const p = r.res.plan;
    return `<div class="signal-card">
      <div class="head"><strong>${esc(r.m.label)}</strong>${pill(r.res.decision, r.res.rating)}</div>
      <div class="muted small">${esc(tf)} · ${esc(r.res.regime.label)} · confiance ${r.res.confidence} %${demoPill(r.data)}</div>
      <dl class="kv" style="margin:8px 0">
        <dt>Entrée</dt><dd>${fmtPrice(p.entry, r.m.id)}</dd>
        <dt>Stop</dt><dd class="down">${fmtPrice(p.stop, r.m.id)}</dd>
        <dt>TP1</dt><dd class="up">${fmtPrice(p.tp1, r.m.id)} · ${num(p.rr1, 1)} R</dd>
        <dt>TP2</dt><dd class="up">${fmtPrice(p.tp2, r.m.id)} · ${num(p.rr2, 1)} R</dd>
      </dl>
      <div class="small muted">${r.res.reasons.slice(0, 3).map((x) => esc(x.text)).join(' · ')}</div>
      <div class="row" style="margin-top:8px"><button class="btn small" data-open="${r.m.id}">Analyser</button><button class="btn small primary" data-paper="${r.m.id}">Paper trade</button></div>
    </div>`;
  }).join('') || '<p class="muted">Aucun signal au-dessus du seuil de confiance. Baissez le seuil ou changez d\'unité de temps.</p>';
  $('sgCards').querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => openAnalysis(b.dataset.open, tf)));
  $('sgCards').querySelectorAll('[data-paper]').forEach((b) => b.addEventListener('click', () => {
    const r = sigs.find((x) => x.m.id === b.dataset.paper);
    openPaper(r.m.id, r.res, tf, 'Signal IA');
  }));
  renderSignalHistory();
}

async function checkSignalOutcomes() {
  const hist = store('signals', []);
  const open = hist.filter((h) => h.status === 'open');
  await pool(open, 3, async (h) => {
    try {
      const { candles, demo } = await getCandles(h.market, h.tf);
      if (demo) return;
      const after = candles.filter((c) => c.time > h.time);
      const t = firstTouch(h, after, ['stop', 'tp1', 'tp2']);
      if (t.hit) { h.status = t.hit; h.closedAt = t.time; }
      else if (after.length > 100) h.status = 'expired';
    } catch { /* source indisponible : on réessaiera */ }
  });
  save('signals', hist);
  renderSignalHistory();
}

function renderSignalHistory() {
  const hist = store('signals', []);
  const done = hist.filter((h) => h.status !== 'open' && h.status !== 'expired');
  const wins = done.filter((h) => h.status !== 'stop').length;
  const label = { open: 'En cours', tp1: 'TP1 atteint', tp2: 'TP2 atteint', stop: 'Stop touché', expired: 'Expiré' };
  $('sgHistory').innerHTML = `<thead><tr><th>Date</th><th>Marché</th><th>UT</th><th>Signal</th><th class="num">Confiance</th><th class="num">Entrée</th><th class="num">Stop</th><th class="num">TP1</th><th class="num">TP2</th><th>Issue</th></tr></thead>
    <tbody>${hist.map((h) => `<tr><td>${dt(h.time)}</td><td>${esc(market(h.market)?.label)}</td><td>${esc(h.tf)}</td><td>${pill(h.decision)}</td>
      <td class="num">${h.confidence} %</td><td class="num">${fmtPrice(h.entry, h.market)}</td><td class="num">${fmtPrice(h.stop, h.market)}</td>
      <td class="num">${fmtPrice(h.tp1, h.market)}</td><td class="num">${fmtPrice(h.tp2, h.market)}</td>
      <td class="${h.status === 'stop' ? 'down' : h.status.startsWith('tp') ? 'up' : 'muted'}">${label[h.status]}</td></tr>`).join('')
      || '<tr><td colspan="10" class="muted">Aucun signal enregistré. Générez des signaux ci-dessus.</td></tr>'}</tbody>
    ${done.length ? `<tfoot><tr><td colspan="10" class="muted">${done.length} signaux clôturés · ${Math.round((wins / done.length) * 100)} % ont atteint au moins TP1</td></tr></tfoot>` : ''}`;
}

// ---------------------------------------------------------------------------
// Backtest

let btChart;
let btSeries;
async function runBacktest() {
  const id = $('btMarket').value;
  const tf = $('btTf').value;
  $('btKpis').innerHTML = '<p class="muted">Calcul…</p>';
  const data = await getCandles(id, tf);
  const { trades, stats } = backtestSignals(data.candles, {
    target: $('btTarget').value, minConfidence: +$('btConf').value || 0, feePct: +$('btFee').value || 0,
  });
  const first = data.candles[Math.min(210, data.candles.length - 1)];
  const lastC = data.candles[data.candles.length - 1];
  const bh = ((lastC.close - first.close) / first.close) * 100;
  const totalPct = trades.reduce((t, x) => t + x.pct, 0);
  $('btKpis').innerHTML = [
    kpi('Trades', stats.trades),
    kpi('Taux de réussite', `${Math.round(stats.winRate * 100)} %`),
    kpi('Résultat total', `${stats.totalR >= 0 ? '+' : ''}${num(stats.totalR, 1)} R`, stats.totalR >= 0 ? 'up' : 'down'),
    kpi('Espérance / trade', `${num(stats.avgR, 2)} R`, stats.avgR >= 0 ? 'up' : 'down'),
    kpi('Profit factor', Number.isFinite(stats.profitFactor) ? num(stats.profitFactor, 2) : '∞'),
    kpi('Drawdown max.', `${num(stats.maxDrawdownR, 1)} R`, 'down'),
    kpi('Somme des % (1x)', pct(totalPct, 1)),
    kpi('Achat-conservation', pct(bh, 1)),
  ].join('') + (data.demo ? '<p style="grid-column:1/-1"><span class="pill demo">Données simulées : la source réelle est injoignable, ce résultat ne veut rien dire.</span></p>' : `<p class="muted small" style="grid-column:1/-1">Période : ${dt(first.time)} → ${dt(lastC.time)} · ${esc(data.source)}</p>`);
  if (!btChart) {
    btChart = LC.createChart($('btChart'), { ...chartOpts, autoSize: true });
    btSeries = btChart.addAreaSeries({ lineColor: '#4f8cff', topColor: 'rgba(79,140,255,.25)', bottomColor: 'rgba(79,140,255,0)', lineWidth: 2, priceFormat: { type: 'price', precision: 1, minMove: 0.1 } });
    btSeries.createPriceLine({ price: 0, color: '#474747', lineWidth: 1, lineStyle: 0, axisLabelVisible: false });
  }
  // une seule valeur par horodatage
  const pts = new Map();
  stats.equity.forEach((p) => pts.set(p.time, p.value));
  btSeries.setData([...pts].map(([time, value]) => ({ time, value })));
  btChart.timeScale().fitContent();
  $('btTrades').innerHTML = `<thead><tr><th>Ouverture</th><th>Clôture</th><th>Sens</th><th class="num">Entrée</th><th class="num">Sortie</th><th>Motif</th><th class="num">Résultat (R)</th><th class="num">%</th></tr></thead>
    <tbody>${[...trades].reverse().map((t) => `<tr><td>${dt(t.openTime)}</td><td>${dt(t.closeTime)}</td><td>${pill(t.side === 'long' ? 'BUY' : 'SELL', t.side === 'long' ? 'Long' : 'Short')}</td>
      <td class="num">${fmtPrice(t.entry, id)}</td><td class="num">${fmtPrice(t.exit, id)}</td><td>${esc(t.reason)}</td>
      <td class="num ${t.r >= 0 ? 'up' : 'down'}">${t.r >= 0 ? '+' : ''}${num(t.r, 2)}</td><td class="num">${pct(t.pct, 2)}</td></tr>`).join('')
      || '<tr><td colspan="8" class="muted">Aucun trade sur la période avec ces réglages.</td></tr>'}</tbody>`;
}

// ---------------------------------------------------------------------------
// Alertes

function renderAlerts() {
  const al = store('alerts', []);
  const typeLabel = { above: 'Prix >', below: 'Prix <', signal: 'Nouveau signal IA', rsi_low: 'RSI <', rsi_high: 'RSI >', breakout5520: `Stratégie ${ENTRY_DAYS}/${EXIT_DAYS} (achat seul)` };
  const cond = (a) => {
    if (a.type === 'signal') return '';
    if (a.type !== 'breakout5520') return esc(a.type.startsWith('rsi') ? a.value : fmtPrice(a.value, a.market));
    if (a.lastTime === undefined) return '<br><span class="muted small">Calcul au prochain passage…</span>';
    const p = (v) => fmtPrice(v, a.market);
    return a.pos
      ? `<br><span class="up">Investi</span> depuis ${p(a.entryPrice)}${a.entryTime ? ` (${dt(a.entryTime).split(' ')[0]})` : ''} · sortie si clôture &lt; ${p(a.nextExit)}`
      : `<br><span class="muted">Hors marché</span> · entrée si clôture &gt; ${p(a.nextEntry)}`;
  };
  $('alTable').innerHTML = `<thead><tr><th>Marché</th><th>Condition</th><th>UT</th><th>État</th><th></th></tr></thead>
    <tbody>${al.map((a) => `<tr><td>${esc(market(a.market)?.label)}</td><td>${typeLabel[a.type]} ${cond(a)}</td>
      <td>${esc(a.tf)}</td><td>${a.active ? `Active${a.firedAt ? `<br><span class="muted small">Dernier déclenchement ${dt(a.firedAt)}</span>` : ''}` : `<span class="muted">${a.type === 'breakout5520' || a.type === 'signal' ? 'En pause' : `Déclenchée ${a.firedAt ? dt(a.firedAt) : ''}`}</span>`}</td>
      <td><button class="btn small" data-toggle="${a.id}">${a.active ? 'Pause' : 'Réactiver'}</button> <button class="btn small ghost" data-del="${a.id}">Supprimer</button></td></tr>`).join('')
      || '<tr><td colspan="5" class="muted">Aucune alerte.</td></tr>'}</tbody>`;
  $('alTable').querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', () => {
    save('alerts', store('alerts', []).filter((a) => a.id !== b.dataset.del));
    renderAlerts();
  }));
  $('alTable').querySelectorAll('[data-toggle]').forEach((b) => b.addEventListener('click', () => {
    const list = store('alerts', []);
    const a = list.find((x) => x.id === b.dataset.toggle);
    a.active = !a.active;
    save('alerts', list);
    renderAlerts();
  }));
  const log = store('alertLog', []);
  $('alLog').innerHTML = log.map((l) => `<li>${dt(l.time)} — ${esc(l.text)}</li>`).join('') || '<li class="muted">Rien pour le moment.</li>';
  const badge = $('alertBadge');
  const unread = store('alertUnread', 0);
  badge.hidden = !unread;
  badge.textContent = unread;
}

function addAlert(a) {
  const list = store('alerts', []);
  list.push({ id: crypto.randomUUID(), active: true, createdAt: Date.now() / 1000, ...a });
  save('alerts', list);
  renderAlerts();
  toast('Alerte créée');
}

function addStrategyAlert(id) {
  if (store('alerts', []).some((a) => a.type === 'breakout5520' && a.market === id)) { toast('Cette alerte existe déjà.'); return; }
  addAlert({ market: id, tf: '1d', type: 'breakout5520' });
  setTimeout(checkAlerts, 300); // calcule tout de suite l'état actuel (investi ou hors marché)
}

function notify(text) {
  const log = store('alertLog', []);
  log.unshift({ time: Date.now() / 1000, text });
  save('alertLog', log.slice(0, 100));
  save('alertUnread', store('alertUnread', 0) + 1);
  toast(text);
  if ('Notification' in window && Notification.permission === 'granted') {
    try { new Notification('AI Market Analyst', { body: text }); } catch { /* mobile : ignoré */ }
  }
}

async function checkAlerts() {
  const list = store('alerts', []);
  const active = list.filter((a) => a.active);
  if (!active.length) return;
  for (const a of active) {
    try {
      const { candles, demo } = await getCandles(a.market, a.tf);
      if (demo) continue; // pas d'alerte sur des données simulées
      const label = market(a.market).label;
      if (a.type === 'breakout5520') {
        const st = breakout5520(closedDaily(candles));
        if (!st) continue;
        const ev = newEvent5520(a, st);
        if (ev) {
          a.firedAt = Date.now() / 1000;
          const p = (v) => fmtPrice(v, a.market);
          notify(ev.type === 'entry'
            ? `${label} — Stratégie ${ENTRY_DAYS}/${EXIT_DAYS} : ENTRÉE ACHAT. Clôture journalière ${p(ev.price)} au-dessus du plus haut ${ENTRY_DAYS} jours (${p(ev.level)}).`
            : `${label} — Stratégie ${ENTRY_DAYS}/${EXIT_DAYS} : SORTIE. Clôture journalière ${p(ev.price)} sous le plus bas ${EXIT_DAYS} jours (${p(ev.level)}), résultat ${ev.pnlPct >= 0 ? '+' : ''}${num(ev.pnlPct, 1)} %.`);
        }
        Object.assign(a, { pos: st.pos, entryPrice: st.entryPrice, entryTime: st.entryTime, lastTime: st.lastTime, nextEntry: st.nextEntry, nextExit: st.nextExit });
        continue;
      }
      const price = candles[candles.length - 1].close;
      if (a.type === 'above' && price >= a.value) { a.active = false; a.firedAt = Date.now() / 1000; notify(`${label} est passé au-dessus de ${fmtPrice(a.value, a.market)} (${fmtPrice(price, a.market)})`); }
      if (a.type === 'below' && price <= a.value) { a.active = false; a.firedAt = Date.now() / 1000; notify(`${label} est passé sous ${fmtPrice(a.value, a.market)} (${fmtPrice(price, a.market)})`); }
      if (a.type.startsWith('rsi') || a.type === 'signal') {
        const r = analyze(candles);
        if (a.type === 'rsi_low' && r.snapshot.rsi <= a.value) { a.active = false; a.firedAt = Date.now() / 1000; notify(`${label} ${a.tf} : RSI à ${num(r.snapshot.rsi, 1)} (sous ${a.value})`); }
        if (a.type === 'rsi_high' && r.snapshot.rsi >= a.value) { a.active = false; a.firedAt = Date.now() / 1000; notify(`${label} ${a.tf} : RSI à ${num(r.snapshot.rsi, 1)} (au-dessus de ${a.value})`); }
        if (a.type === 'signal') {
          if (r.decision !== 'NEUTRAL' && r.decision !== a.lastDecision && a.lastDecision !== undefined) {
            a.firedAt = Date.now() / 1000;
            notify(`${label} ${a.tf} : nouveau signal ${r.rating} (confiance ${r.confidence} %) à ${fmtPrice(r.price, a.market)}`);
          }
          a.lastDecision = r.decision;
        }
      }
    } catch { /* source indisponible */ }
  }
  save('alerts', list);
  renderAlerts();
}

// ---------------------------------------------------------------------------
// Journal / paper trading

function openPaper(id, res, tf, source) {
  if (!res?.plan) { toast('Pas de plan de trade : le signal est neutre.'); return; }
  const j = store('journal', []);
  j.unshift({
    id: crypto.randomUUID(), market: id, side: res.plan.side, entry: res.plan.entry, stop: res.plan.stop, tp: res.plan.tp2,
    openedAt: res.time, note: `${source} ${tf} · ${res.rating} · confiance ${res.confidence} %`, tf, status: 'open',
  });
  save('journal', j);
  toast(`Position ${res.plan.side === 'long' ? 'acheteuse' : 'vendeuse'} ouverte sur ${market(id).label} (paper trading)`);
}

// « Suivre le plan analyste IA » : passe le plan affiché sur le compte Capital.com (après confirmation).
async function followPlan() {
  const cur = state.current;
  if (!cur) return;
  const { id, tf, res } = cur;
  const p = res?.plan;
  if (!p) { toast('Pas de plan de trade : le signal est neutre, aucun ordre possible.'); return; }
  if (cur.data?.demo) { toast('Données simulées : actualisez l\'analyse avant de passer un ordre.'); return; }
  const key = store('robotKey', '');
  if (!key) { toast('Saisissez d\'abord la clé du robot (CRON_SECRET) dans l\'onglet Robot.'); location.hash = '#robot'; return; }
  const fp = (v) => fmtPrice(v, id);
  const side = p.side === 'long' ? 'ACHAT' : 'VENTE';
  const ai = cur.ai;
  const aiLine = !ai ? 'Avis IA non demandé pour ce plan (bouton « Demander l\'avis de l\'IA »).'
    : ai.decision === res.decision ? `Avis IA : ${ai.verdict} (conviction ${ai.conviction}/100), dans le même sens que le plan.`
    : `⚠ ATTENTION : l'avis IA dit ${ai.verdict}, ce qui ne suit pas le sens du plan (${side}).`;
  const msg = `Passer cet ordre sur votre compte Capital.com ?\n\n${market(id).label} ${tf} — ${side} (${res.rating}, confiance ${res.confidence} %)\nEntrée ≈ ${fp(p.entry)} (au prix du marché)\nStop-loss : ${fp(p.stop)}\nObjectif 1 : ${fp(p.tp1)} · Objectif 2 : ${fp(p.tp2)}\n${aiLine}\n\nDeux positions de demi-taille (TP1 et TP2), taille calculée pour risquer RISK_PERCENT % du solde au stop. Argent réel si le compte est en mode RÉEL.`;
  if (!confirm(msg)) return;
  const btn = $('anPaper');
  btn.disabled = true; btn.textContent = 'Envoi de l\'ordre…';
  try {
    const r = await fetch('/api/trade', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-robot-key': key },
      body: JSON.stringify({ market: id, tf, side: p.side, entry: p.entry, stop: p.stop, tp1: p.tp1, tp2: p.tp2 }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `Erreur ${r.status}`);
    if (j.statut === 'exécuté' || j.statut?.startsWith('rejeté')) {
      const jr = store('journal', []);
      jr.unshift({
        id: crypto.randomUUID(), market: id, side: p.side, entry: j.confirmations?.find((c) => c.niveau)?.niveau || j.prix, stop: p.stop, tp: p.tp2,
        openedAt: Date.now() / 1000, note: `Capital.com ${j.mode} · plan analyste IA ${tf} · ${res.rating} · taille ${j.taille}`, tf, status: 'open',
      });
      save('journal', jr);
    }
    const txt = `${j.marche} ${j.sens} — ${j.statut}. Taille ${j.taille}, risque ${num(j.risque_compte)} ${j.devise || ''} (compte ${j.mode}).`;
    toast(txt);
    notify(`Plan analyste IA : ${txt}`);
  } catch (e) {
    toast(`Ordre non passé : ${e.message}`);
  } finally {
    btn.disabled = false; btn.textContent = 'Suivre le plan analyste IA';
  }
}

async function refreshJournal() {
  const j = store('journal', []);
  const open = j.filter((p) => p.status === 'open');
  const prices = {};
  await pool([...new Set(open.map((p) => p.market))], 4, async (id) => {
    try { prices[id] = await getCandles(id, '15m'); } catch { /* ignore */ }
  });
  for (const p of open) {
    const d = prices[p.market];
    if (!d) continue;
    const after = d.candles.filter((c) => c.time > p.openedAt);
    const t = firstTouch({ side: p.side, stop: p.stop, tp: p.tp }, after, ['stop', 'tp']);
    p.last = d.candles[d.candles.length - 1].close;
    p.demo = d.demo;
    if (t.hit && !d.demo) {
      p.status = 'closed';
      p.exit = t.price;
      p.closedAt = t.time;
      p.reason = t.hit === 'stop' ? 'Stop' : 'Objectif';
    }
  }
  save('journal', j);
  renderJournal();
}

function renderJournal() {
  const j = store('journal', []);
  const open = j.filter((p) => p.status === 'open');
  const closed = j.filter((p) => p.status === 'closed');
  const rs = closed.map((p) => rMultiple(p, p.exit));
  const wins = rs.filter((r) => r > 0).length;
  const total = rs.reduce((t, r) => t + r, 0);
  const openR = open.reduce((t, p) => t + (Number.isFinite(p.last) ? rMultiple(p, p.last) : 0), 0);
  $('jrKpis').innerHTML = [
    kpi('Positions ouvertes', open.length),
    kpi('Latent', `${openR >= 0 ? '+' : ''}${num(openR, 2)} R`, openR >= 0 ? 'up' : 'down'),
    kpi('Trades clôturés', closed.length),
    kpi('Taux de réussite', closed.length ? `${Math.round((wins / closed.length) * 100)} %` : '—'),
    kpi('Résultat réalisé', `${total >= 0 ? '+' : ''}${num(total, 2)} R`, total >= 0 ? 'up' : 'down'),
  ].join('');
  const sidePill = (p) => pill(p.side === 'long' ? 'BUY' : 'SELL', p.side === 'long' ? 'Long' : 'Short');
  $('jrOpen').innerHTML = `<thead><tr><th>Ouverture</th><th>Marché</th><th>Sens</th><th class="num">Entrée</th><th class="num">Stop</th><th class="num">Objectif</th><th class="num">Dernier</th><th class="num">Latent</th><th>Note</th><th></th></tr></thead>
    <tbody>${open.map((p) => {
      const r = Number.isFinite(p.last) ? rMultiple(p, p.last) : NaN;
      return `<tr><td>${dt(p.openedAt)}</td><td>${esc(market(p.market)?.label)}${p.demo ? ' <span class="pill demo">Démo</span>' : ''}</td><td>${sidePill(p)}</td>
        <td class="num">${fmtPrice(p.entry, p.market)}</td><td class="num">${fmtPrice(p.stop, p.market)}</td><td class="num">${fmtPrice(p.tp, p.market)}</td>
        <td class="num">${fmtPrice(p.last, p.market)}</td><td class="num ${r >= 0 ? 'up' : 'down'}">${Number.isFinite(r) ? `${r >= 0 ? '+' : ''}${num(r, 2)} R` : '—'}</td>
        <td class="small">${esc(p.note)}</td><td><button class="btn small" data-close="${p.id}">Clôturer</button> <button class="btn small ghost" data-rm="${p.id}">Suppr.</button></td></tr>`;
    }).join('') || '<tr><td colspan="10" class="muted">Aucune position ouverte.</td></tr>'}</tbody>`;
  $('jrClosed').innerHTML = `<thead><tr><th>Clôture</th><th>Marché</th><th>Sens</th><th class="num">Entrée</th><th class="num">Sortie</th><th>Motif</th><th class="num">Résultat</th><th>Note</th></tr></thead>
    <tbody>${closed.map((p) => {
      const r = rMultiple(p, p.exit);
      return `<tr><td>${dt(p.closedAt)}</td><td>${esc(market(p.market)?.label)}</td><td>${sidePill(p)}</td><td class="num">${fmtPrice(p.entry, p.market)}</td>
        <td class="num">${fmtPrice(p.exit, p.market)}</td><td>${esc(p.reason)}</td><td class="num ${r >= 0 ? 'up' : 'down'}">${r >= 0 ? '+' : ''}${num(r, 2)} R</td><td class="small">${esc(p.note)}</td></tr>`;
    }).join('') || '<tr><td colspan="8" class="muted">Aucun trade clôturé.</td></tr>'}</tbody>`;
  $('jrOpen').querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => {
    const list = store('journal', []);
    const p = list.find((x) => x.id === b.dataset.close);
    if (!Number.isFinite(p.last)) { toast('Mettez d\'abord les prix à jour.'); return; }
    Object.assign(p, { status: 'closed', exit: p.last, closedAt: Math.floor(Date.now() / 1000), reason: 'Manuel' });
    save('journal', list);
    renderJournal();
  }));
  $('jrOpen').querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', () => {
    save('journal', store('journal', []).filter((x) => x.id !== b.dataset.rm));
    renderJournal();
  }));
}

function exportJournal() {
  const j = store('journal', []);
  const head = ['ouverture', 'cloture', 'marche', 'sens', 'entree', 'stop', 'objectif', 'sortie', 'motif', 'resultat_R', 'note'];
  const rows = j.map((p) => [
    new Date(p.openedAt * 1000).toISOString(), p.closedAt ? new Date(p.closedAt * 1000).toISOString() : '', p.market, p.side,
    p.entry, p.stop, p.tp, p.exit ?? '', p.reason ?? '', p.exit != null ? rMultiple(p, p.exit).toFixed(3) : '', `"${String(p.note ?? '').replace(/"/g, '""')}"`,
  ].join(';'));
  const blob = new Blob([[head.join(';'), ...rows].join('\n')], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'journal-trading.csv';
  a.click();
}

// ---------------------------------------------------------------------------
// Calculateur

function renderCalc() {
  const id = $('tlMarket').value;
  const m = market(id);
  const cap = +$('tlCapital').value;
  const riskPct = +$('tlRisk').value;
  const entry = +$('tlEntry').value;
  const stop = +$('tlStop').value;
  const tp = +$('tlTp').value;
  const lev = +$('tlLev').value || 1;
  if (!(cap > 0 && riskPct > 0 && entry > 0 && stop > 0 && entry !== stop)) {
    $('tlOut').innerHTML = '<p class="muted">Renseignez le capital, le risque, l\'entrée et le stop.</p>';
    return;
  }
  const riskAmt = (cap * riskPct) / 100;
  const dist = Math.abs(entry - stop);
  const units = riskAmt / dist; // unités d'actif de base (valeurs exprimées dans la devise de cotation)
  const notional = units * entry;
  const margin = notional / lev;
  const rr = tp > 0 ? Math.abs(tp - entry) / dist : NaN;
  const pip = id.endsWith('JPY') ? 0.01 : id === 'XAUUSD' ? 0.1 : 0.0001;
  const quote = m.type === 'forex' ? id.slice(3) : 'USDT';
  const lines = [
    ['Montant risqué', `${num(riskAmt, 2)} (devise du compte)`],
    ['Distance au stop', m.type === 'forex' ? `${num(dist / pip, 1)} pips (${num((dist / entry) * 100, 2)} %)` : `${num((dist / entry) * 100, 2)} %`],
    ['Taille de position', m.type === 'forex' ? `${num(units / (id === 'XAUUSD' ? 100 : 100000), 2)} lot(s) · ${num(units, 0)} unités` : `${num(units, units < 10 ? 4 : 2)} ${id.replace('USDT', '')}`],
    ['Valeur notionnelle', `${num(notional, 2)} ${quote}`],
    [`Marge requise (levier ${lev}x)`, `${num(margin, 2)} ${quote}`],
    ['Ratio gain / risque', Number.isFinite(rr) ? `${num(rr, 2)} : 1` : '—'],
    ['Gain potentiel à l\'objectif', Number.isFinite(rr) ? `${num(riskAmt * rr, 2)} (devise du compte)` : '—'],
    ['Taux de réussite minimal pour être rentable', Number.isFinite(rr) ? `${num(100 / (1 + rr), 1)} %` : '—'],
  ];
  const warn = margin > cap ? '<p class="down">La marge requise dépasse le capital : réduisez le risque ou élargissez moins le stop.</p>' : '';
  const fxNote = m.type === 'forex' && quote !== 'USD' ? `<p class="muted small">Notionnel et marge en ${quote} ; le montant risqué suppose que la devise du compte vaut la devise de cotation, convertissez sinon.</p>` : '';
  $('tlOut').innerHTML = `<h2>Résultat</h2><dl class="kv">${lines.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>${warn}${fxNote}`;
}

// ---------------------------------------------------------------------------
// Assistant

function renderChat() {
  $('asLog').innerHTML = state.chat.map((m) => `<div class="msg ${m.role}">${esc(m.content)}</div>`).join('')
    || '<p class="muted">Posez une question sur le marché sélectionné.</p>';
  $('asLog').scrollTop = $('asLog').scrollHeight;
}

async function sendChat(text) {
  const id = $('asMarket').value;
  state.chat.push({ role: 'user', content: text });
  renderChat();
  const pending = document.createElement('div');
  pending.className = 'msg assistant muted';
  pending.textContent = 'Réflexion…';
  $('asLog').appendChild(pending);
  try {
    // contexte : analyse du marché choisi sur toutes les unités de temps
    const mtf = {};
    await Promise.all(TIMEFRAMES.map(async (t) => { try { mtf[t] = await analyzeMarket(id, t); } catch { mtf[t] = null; } }));
    const main = mtf[$('asTf').value] || mtf['1h'] || Object.values(mtf).find(Boolean);
    const ctx = aiContext({ id, tf: main.tf, data: main.data, res: main.res, mtf });
    const { reply, warning } = await callAi({ mode: 'chat', context: ctx, messages: state.chat.slice(-20) });
    state.chat.push({ role: 'assistant', content: warning ? `${reply}\n\n(${warning})` : reply });
  } catch (e) {
    state.chat.pop();
    renderChat();
    const err = document.createElement('div');
    err.className = 'msg error';
    err.textContent = e.message;
    $('asLog').appendChild(err);
    return;
  }
  renderChat();
}

// ---------------------------------------------------------------------------
// Initialisation

function init() {
  fillSelect($('dashTf'), tfOptions, '1h');
  for (const el of ['anMarket', 'btMarket', 'alMarket', 'jrMarket', 'tlMarket', 'asMarket']) fillSelect($(el), marketOptions, 'BTCUSDT');
  for (const el of ['anTf', 'scTf', 'sgTf', 'btTf', 'alTf']) fillSelect($(el), tfOptions, '1h');
  $('btTf').value = '4h';

  views.dashboard = () => { renderDashboard(); loadDashRobot(); };
  views.analysis = () => loadAnalysis();
  views.scanner = () => runScanner();
  views.signals = () => { renderSignalHistory(); runSignals(); };
  views.backtest = () => runBacktest();
  views.alerts = () => { save('alertUnread', 0); renderAlerts(); };
  views.journal = () => { renderJournal(); refreshJournal(); };
  views.tools = () => renderCalc();
  views.assistant = () => renderChat();
  views.robot = () => loadRobot();

  $('dashTf').addEventListener('change', () => renderDashboard());
  $('dashRefresh').addEventListener('click', () => { renderDashboard(true); loadDashRobot(); });
  $('dbRobotToggle').addEventListener('click', toggleRobot);

  $('anMarket').addEventListener('change', () => loadAnalysis());
  $('anTf').addEventListener('change', () => loadAnalysis());
  ['anBB', 'anLevels', 'anMarkers'].forEach((k) => $(k).addEventListener('change', () => state.current && drawChart()));
  $('anRefresh').addEventListener('click', () => loadAnalysis(true));
  $('anAsk').addEventListener('click', askAi);
  $('anPaper').addEventListener('click', followPlan);
  $('anAlert').addEventListener('click', () => {
    if (!state.current) return;
    addAlert({ market: state.current.id, tf: state.current.tf, type: 'signal' });
    toast(`Alerte « nouveau signal » créée sur ${market(state.current.id).label} ${state.current.tf}`);
  });

  $('scRun').addEventListener('click', () => runScanner(true));
  ['scType', 'scSide', 'scConf'].forEach((k) => $(k).addEventListener('input', renderScanner));
  $('scTf').addEventListener('change', () => runScanner());

  $('sgRun').addEventListener('click', runSignals);
  $('sgCheck').addEventListener('click', checkSignalOutcomes);
  $('sgClear').addEventListener('click', () => { save('signals', []); renderSignalHistory(); });

  $('btRun').addEventListener('click', runBacktest);

  $('alAdd').addEventListener('click', () => {
    const type = $('alType').value;
    const value = +$('alValue').value;
    if (type === 'breakout5520') { addStrategyAlert($('alMarket').value); return; }
    if (type !== 'signal' && !Number.isFinite(value)) { toast('Indiquez une valeur.'); return; }
    addAlert({ market: $('alMarket').value, tf: $('alTf').value, type, value });
  });
  $('alType').addEventListener('change', () => {
    const strat = $('alType').value === 'breakout5520';
    $('alValue').disabled = strat || $('alType').value === 'signal';
    $('alTf').disabled = strat;
    if (strat) { $('alTf').value = '1d'; if ($('alMarket').value !== 'XAUUSD') $('alMarket').value = 'XAUUSD'; }
  });
  $('al5520').addEventListener('click', () => addStrategyAlert('XAUUSD'));
  $('alNotif').addEventListener('click', async () => {
    if (!('Notification' in window)) { toast('Ce navigateur ne gère pas les notifications.'); return; }
    const p = await Notification.requestPermission();
    toast(p === 'granted' ? 'Notifications activées' : 'Notifications refusées');
  });

  $('jrRefresh').addEventListener('click', refreshJournal);
  $('jrExport').addEventListener('click', exportJournal);
  $('jrAdd').addEventListener('click', async () => {
    const id = $('jrMarket').value;
    let entry = +$('jrEntry').value;
    const stop = +$('jrStop').value;
    const tp = +$('jrTp').value;
    const side = $('jrSide').value;
    if (!entry) {
      const d = await getCandles(id, '15m');
      entry = d.candles[d.candles.length - 1].close;
    }
    const okSide = side === 'long' ? stop < entry && tp > entry : stop > entry && tp < entry;
    if (!(stop > 0 && tp > 0) || !okSide) { toast('Stop et objectif incohérents avec le sens de la position.'); return; }
    const j = store('journal', []);
    j.unshift({ id: crypto.randomUUID(), market: id, side, entry, stop, tp, openedAt: Math.floor(Date.now() / 1000), note: $('jrNote').value, status: 'open' });
    save('journal', j);
    renderJournal();
    toast('Position ouverte (paper trading)');
  });

  ['tlMarket', 'tlCapital', 'tlRisk', 'tlEntry', 'tlStop', 'tlTp', 'tlLev'].forEach((k) => $(k).addEventListener('input', renderCalc));
  $('tlFill').addEventListener('click', async () => {
    const id = $('tlMarket').value;
    const { res } = await analyzeMarket(id, '1h');
    if (!res.plan) { toast('Pas de signal actif en 1h sur ce marché.'); return; }
    $('tlEntry').value = +res.plan.entry.toPrecision(6);
    $('tlStop').value = +res.plan.stop.toPrecision(6);
    $('tlTp').value = +res.plan.tp2.toPrecision(6);
    renderCalc();
  });

  $('asForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const t = $('asInput').value.trim();
    if (!t) return;
    $('asInput').value = '';
    sendChat(t);
  });
  $('asInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('asForm').requestSubmit(); }
  });
  $('asReset').addEventListener('click', () => { state.chat = []; renderChat(); });
  $('asMarket').addEventListener('change', () => { state.chat = []; renderChat(); });
  fillSelect($('asTf'), tfOptions, store('asTf', '1h'));
  $('asTf').addEventListener('change', () => save('asTf', $('asTf').value));
  $('rbKey').value = store('robotKey', '');
  $('rbKeySave').addEventListener('click', () => { save('robotKey', $('rbKey').value.trim()); loadRobot(); });
  $('rbToggle').addEventListener('click', toggleRobot);
  $('rbS5520Toggle').addEventListener('click', toggle5520);
  $('rbCheck').addEventListener('click', checkRobot);
  $('rbTg').addEventListener('click', async () => {
    const out = $('rbTgOut');
    $('rbTg').disabled = true; out.textContent = 'Envoi…';
    try {
      const r = await robotApi('POST', { testTelegram: true });
      const line = (ok, okTxt, err) => `<div class="${ok ? 'up' : 'down'}">${ok ? '✅' : '⚠'} ${ok ? okTxt : esc(err)}</div>`;
      out.innerHTML = line(r.telegram_ok, 'Telegram : message envoyé, regardez votre conversation avec le bot.', r.telegram)
        + line(r.notification_claude_ok, 'Notification Claude : ligne de test enregistrée dans Supabase, elle arrivera à la prochaine vérification horaire (minute 45).', r.notification_claude);
    }
    catch (e) { out.innerHTML = `<span class="down">⚠ ${esc(e.message)}</span>`; }
    finally { $('rbTg').disabled = false; }
  });
  $('rbRefresh').addEventListener('click', loadRobot);
  $('rbtRun').addEventListener('click', () => runRobotBacktest().catch((e) => { $('rbtStatus').textContent = `Erreur : ${e.message}`; $('rbtRun').disabled = false; }));
  $('asToken').value = store('token', '');
  $('asToken').addEventListener('change', () => save('token', $('asToken').value));

  renderAlerts();
  setInterval(checkAlerts, 60e3);
  setTimeout(checkAlerts, 5e3);

  const start = location.hash.slice(1);
  show(views[start] ? start : 'dashboard');
}

// --- Robot Capital.com : bouton marche / arrêt ---
async function robotApi(method, body) {
  const key = store('robotKey', '');
  if (!key) throw new Error('Saisissez d\'abord la clé du robot (CRON_SECRET).');
  const r = await fetch('/api/robot', {
    method,
    headers: { 'Content-Type': 'application/json', 'x-robot-key': key },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Erreur ${r.status}`);
  return j;
}

// Bouton du robot or 1h sur le Tableau de bord (même interrupteur que l'onglet Robot).
function renderDashRobot(st, err) {
  const state = $('dbRobotState'); const btn = $('dbRobotToggle'); const info = $('dbRobotInfo');
  if (err || !st) {
    state.className = 'robot-state'; state.textContent = 'Robot or 1h : état inconnu';
    info.innerHTML = err ? esc(err) : '';
    btn.hidden = false; btn.disabled = true; btn.className = 'btn robot-toggle'; btn.textContent = '…';
    return;
  }
  state.className = `robot-state ${st.actif ? 'on' : 'off'}`;
  state.textContent = st.actif ? '● Robot or 1h EN MARCHE' : st.robot1h === false ? '○ Robot or 1h DÉSACTIVÉ' : '○ Robot or 1h ARRÊTÉ';
  info.innerHTML = `Compte <strong>${esc(st.mode)}</strong> · or uniquement · risque ${num(st.risque, 1)} % par trade · stratégie 55/20 ${st.strategie5520?.actif ? 'en marche' : 'arrêtée'}`;
  btn.hidden = st.robot1h === false;
  btn.disabled = false;
  btn.className = `btn robot-toggle ${st.actif ? 'stop' : 'start'}`;
  btn.textContent = st.actif ? 'Arrêter le robot' : 'Démarrer le robot';
  btn.dataset.next = st.actif ? 'off' : 'on';
}

async function loadDashRobot() {
  if (!store('robotKey', '')) {
    renderDashRobot(null, 'Pour piloter le robot ici, saisissez d\'abord la clé du robot dans l\'onglet Robot.');
    return;
  }
  try { renderRobot(await robotApi('GET')); } catch (e) { renderRobot(null, e.message); }
}

function renderRobot(st, err) {
  renderDashRobot(st, err);
  const state = $('rbState'); const btn = $('rbToggle');
  $('rbKeyCard').hidden = !!st && !err;
  if (err || !st) {
    state.className = `robot-state${err ? ' error' : ''}`; state.textContent = err ? `⚠ ${err}` : 'État inconnu';
    btn.disabled = true; btn.className = 'btn robot-toggle'; btn.textContent = '…';
    $('rbKeyCard').hidden = false;
    return;
  }
  state.className = `robot-state ${st.actif ? 'on' : 'off'}`;
  state.textContent = st.actif ? '● Robot or 1h EN MARCHE' : st.robot1h === false ? '○ Robot or 1h DÉSACTIVÉ' : '○ Robot or 1h ARRÊTÉ';
  btn.hidden = st.robot1h === false;
  btn.disabled = false;
  btn.className = `btn robot-toggle ${st.actif ? 'stop' : 'start'}`;
  btn.textContent = st.actif ? 'Arrêter le robot or 1h' : 'Démarrer le robot or 1h';
  btn.dataset.next = st.actif ? 'off' : 'on';
  $('rbInfo').innerHTML = st.robot1h === false
    ? `Compte <strong>${esc(st.mode)}</strong> · Robot or 1h désactivé par <code>ROBOT_1H_ENABLED=false</code> dans Vercel.`
    : `Compte <strong>${esc(st.mode)}</strong> · ${st.ordres ? 'ordres autorisés' : '<span class="down">ordres bloqués par AUTOTRADE_ENABLED (simulation)</span>'}
    · <strong>or uniquement</strong>, signaux forts en ${esc(st.timeframe)} sans seuil de conviction · risque ${num(st.risque, 1)} % par trade · stop et 2 objectifs du plan`;
  const s5 = st.strategie5520 || {};
  const sb = $('rbS5520Toggle');
  $('rbS5520State').className = `robot-state ${s5.actif ? 'on' : 'off'}`;
  $('rbS5520State').textContent = s5.actif ? '● Stratégie 55/20 EN MARCHE' : '○ Stratégie 55/20 ARRÊTÉE';
  sb.disabled = false;
  sb.className = `btn robot-toggle ${s5.actif ? 'stop' : 'start'}`;
  sb.textContent = s5.actif ? 'Arrêter la stratégie 55/20' : 'Démarrer la stratégie 55/20';
  sb.dataset.next = s5.actif ? 'off' : 'on';
  $('rbS5520Info').innerHTML = `${s5.position ? `Position 55/20 ouverte : ${esc(s5.position.taille)} à ${esc(s5.position.entree)}, stop ${esc(s5.position.stop ?? '—')}` : 'Aucune position 55/20 ouverte'}
    · exposition ${num(s5.exposition, 0)} % du solde (STRAT5520_EXPOSURE) · ${st.ordres ? 'ordres autorisés' : '<span class="down">simulation (AUTOTRADE_ENABLED)</span>'}
    · ${st.telegram ? 'messages Telegram activés' : 'Telegram non configuré (TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID)'}`;
  $('rbTgOut').innerHTML = st.telegram ? '' : '<span class="muted">Telegram n\'est pas encore configuré dans Vercel.</span>';
  const c = st.compte || {};
  $('rbKpis').innerHTML = [
    ['Solde', `${num(c.solde)} ${esc(c.devise || '')}`],
    ['Disponible', `${num(c.disponible)} ${esc(c.devise || '')}`],
    ['P&L latent', `<span class="${(c.pnl || 0) >= 0 ? 'up' : 'down'}">${num(c.pnl)} ${esc(c.devise || '')}</span>`],
    ['Positions', String(st.positions.length)],
  ].map(([k, v]) => `<div class="kpi"><div class="label">${k}</div><div class="value">${v}</div></div>`).join('');
  $('rbPositions').innerHTML = st.positions.length
    ? `<thead><tr><th>Marché</th><th>Sens</th><th class="num">Taille</th><th class="num">Entrée</th><th class="num">Stop</th><th class="num">Objectif</th><th class="num">P&amp;L</th></tr></thead><tbody>${st.positions.map((p) => `<tr>
      <td>${esc(p.marche)}</td><td><span class="pill ${p.sens === 'BUY' ? 'BUY' : 'SELL'}">${p.sens === 'BUY' ? 'Achat' : 'Vente'}</span></td>
      <td class="num">${esc(p.taille)}</td><td class="num">${esc(p.entree)}</td><td class="num">${esc(p.stop ?? '—')}</td><td class="num">${esc(p.objectif ?? '—')}</td>
      <td class="num ${(p.pnl || 0) >= 0 ? 'up' : 'down'}">${num(p.pnl)} ${esc(p.devise || '')}</td></tr>`).join('')}</tbody>`
    : '<tbody><tr><td class="muted">Aucune position ouverte.</td></tr></tbody>';
}

async function loadRobot() {
  $('rbState').textContent = 'Chargement…';
  try { renderRobot(await robotApi('GET')); } catch (e) { renderRobot(null, e.message); }
}

async function toggleRobot(ev) {
  const src = ev?.currentTarget || $('rbToggle');
  const on = src.dataset.next === 'on';
  const msg = on
    ? 'Démarrer le robot or 1h ? Il passera automatiquement des ordres sur l\'or à chaque nouveau signal « Achat fort » ou « Vente forte » en 1h, avec le stop et les 2 objectifs du plan.'
    : 'Arrêter le robot or 1h ? Aucun nouvel ordre ne sera passé ; les positions ouvertes gardent leur stop et leurs objectifs.';
  if (!confirm(msg)) return;
  for (const b of [$('rbToggle'), $('dbRobotToggle')]) { b.disabled = true; b.textContent = on ? 'Démarrage…' : 'Arrêt…'; }
  try { renderRobot(await robotApi('POST', { actif: on })); } catch (e) { renderRobot(null, e.message); }
}

// Vérification : passage complet en simulation (aucun ordre), résultat lisible.
async function checkRobot() {
  const key = store('robotKey', '');
  const out = $('rbCheckOut');
  if (!key) { out.innerHTML = '<span class="down">Saisissez d\'abord la clé du robot (CRON_SECRET).</span>'; return; }
  $('rbCheck').disabled = true; out.textContent = 'Vérification en cours (jusqu\'à 30 s)…';
  try {
    const r = await fetch('/api/autotrade?force=1&dry=1', { headers: { Authorization: `Bearer ${key}` } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `Erreur ${r.status}`);
    const s5 = j.strategie5520;
    const n = s5?.niveaux;
    const lines = [
      `✅ Connexion Capital.com : compte <b>${esc(j.mode)}</b>, solde ${num(j.compte?.solde)} ${esc(j.compte?.devise || '')}`,
      (() => {
        const sig = j.signaux || [];
        const strong = sig.filter((x) => Math.abs(x.score) >= 55);
        return `Robot or 1h : <b>${esc(j.robot)}</b>${sig.length ? ` · ${sig.length} marchés analysés · ${strong.length ? `${strong.length} en signal fort (${strong.map((x) => `${esc(x.marche)} ${esc(x.note)}`).join(', ')}), dont ${sig.filter((x) => x.nouveau).length} nouveau(x) à exécuter` : 'aucun signal fort en ce moment'}` : ''}`;
      })(),
      typeof s5 === 'string' ? `Stratégie 55/20 : <b>${esc(s5)}</b>`
        : s5?.erreur ? `<span class="down">Stratégie 55/20 : erreur ${esc(s5.erreur)}</span>`
        : `Stratégie 55/20 : <b>${esc(s5?.etat)}</b> · prochaine action : ${esc({ open: 'acheter', close: 'fermer la position', trail: 'remonter le stop', hold: 'garder la position', wait: 'attendre une entrée' }[s5?.action] || s5?.action)}${n ? ` · dernière clôture ${num(n.derniere_cloture)} · entrée si clôture &gt; ${num(n.entree_si_cloture_au_dessus)} · sortie si clôture &lt; ${num(n.sortie_si_cloture_sous)}` : ''}${s5?.statut ? ` · ${esc(s5.statut)}` : ''}`,
      `Durée du passage : ${num((j.duree_ms || 0) / 1000, 1)} s ${j.duree_ms > 25000 ? '<span class="down">(proche de la limite de 30 s de cron-job.org)</span>' : '(sous la limite de 30 s de cron-job.org)'}`,
      ...(j.erreurs || []).map((e) => `<span class="down">⚠ ${esc(e)}</span>`),
      '<span class="muted">Simulation : aucun ordre envoyé.</span>',
    ];
    out.innerHTML = lines.join('<br>');
  } catch (e) {
    out.innerHTML = `<span class="down">⚠ ${esc(e.message)}</span>`;
  } finally { $('rbCheck').disabled = false; }
}

async function toggle5520() {
  const on = $('rbS5520Toggle').dataset.next === 'on';
  const msg = on
    ? 'Démarrer la stratégie 55/20 ? Le robot achètera de l\'or sur votre compte Capital.com à chaque entrée de la stratégie et revendra cette position à la sortie.'
    : 'Arrêter la stratégie 55/20 ? Aucun nouvel ordre ne sera passé ; une position 55/20 déjà ouverte reste en place avec son stop de protection.';
  if (!confirm(msg)) return;
  $('rbS5520Toggle').disabled = true;
  try {
    renderRobot(await robotApi('POST', { strategie5520: on }));
  } catch (e) {
    // L'erreur s'affiche dans le bloc 55/20, l'état du robot 1h est rechargé normalement.
    await loadRobot();
    $('rbS5520State').className = 'robot-state error';
    $('rbS5520State').textContent = `⚠ ${e.message}`;
  }
}

// --- Backtest du robot (règles exactes, 21 marchés, 1h) ---
async function historyFor(m, days) {
  try {
    const r = await fetch(`/api/history?symbol=${m.id}&days=${days}`);
    const j = await r.json();
    if (r.ok && j.candles?.length > 300) return { candles: j.candles, source: j.source };
    throw new Error(j.error || `HTTP ${r.status}`);
  } catch (e) {
    if (m.type !== 'crypto') throw e;
    // secours : Binance directement depuis le navigateur
    const out = []; let end = Date.now();
    while (out.length < days * 24) {
      const r = await fetch(`https://api.binance.com/api/v3/klines?symbol=${m.id}&interval=1h&limit=1000&endTime=${end}`);
      if (!r.ok) throw new Error(`Binance ${r.status}`);
      const rows = await r.json(); if (!rows.length) break;
      out.unshift(...rows.map((k) => ({ time: Math.floor(k[0] / 1000), open: +k[1], high: +k[2], low: +k[3], close: +k[4], volume: +k[5] })));
      end = rows[0][0] - 1; if (rows.length < 1000) break;
    }
    return { candles: out.filter((c) => c.time * 1000 + 3600e3 <= Date.now()), source: 'Binance (navigateur)' };
  }
}

let rbtChart = null; let rbtSeries = null;
async function runRobotBacktest() {
  const days = +$('rbtDays').value; const riskPct = +$('rbtRisk').value || 0.5; const maxOpen = Math.max(1, +$('rbtMax').value || 3);
  const btn = $('rbtRun'); btn.disabled = true;
  const from = Math.floor(Date.now() / 1000) - days * 86400;
  const loadDays = Math.min(days + 30, 729); // 30 jours de plus pour amorcer les indicateurs
  let all = []; const missing = []; let done = 0; let firstTime = Infinity;
  const queue = [...MARKETS];
  const worker = async () => {
    while (queue.length) {
      const m = queue.shift();
      try {
        const { candles } = await historyFor(m, loadDays);
        firstTime = Math.min(firstTime, Math.max(from, candles[210]?.time ?? from));
        await new Promise((r) => setTimeout(r, 0));
        all = all.concat(robotCandidates(candles, { market: m.label, costPct: defaultCostPct(m), from }));
      } catch (e) { missing.push(`${m.label} (${e.message})`); }
      $('rbtStatus').textContent = `Analyse… ${++done} / ${MARKETS.length} marchés`;
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  const pf = robotPortfolio(all, { riskPct, maxOpen });
  const st = robotStats(pf, { from: Number.isFinite(firstTime) ? firstTime : from, to: Date.now() / 1000 });
  btn.disabled = false;
  $('rbtStatus').innerHTML = `${MARKETS.length - missing.length} marchés analysés sur ${days} jours · risque ${num(riskPct, 1)} % · ${maxOpen} marchés max`
    + (missing.length ? `<br><span class="down">Sans données : ${esc(missing.join(', '))}</span>` : '');
  const sign = (v, d = 1, u = '') => `${v >= 0 ? '+' : ''}${num(v, d)}${u}`;
  $('rbtKpis').innerHTML = [
    kpi('Trades', st.trades),
    kpi('Taux de réussite', `${num(st.winRate, 0)} %`),
    kpi('Rendement', sign(st.returnPct, 1, ' %'), st.returnPct >= 0 ? 'up' : 'down'),
    kpi('Drawdown max.', `−${num(st.maxDD, 1)} %`, 'down'),
    kpi('Espérance / trade', sign(st.avgR, 2, ' R'), st.avgR >= 0 ? 'up' : 'down'),
    kpi('Profit factor', Number.isFinite(st.profitFactor) ? num(st.profitFactor, 2) : '∞'),
    kpi('TP1 / TP2 atteints', `${num(st.tp1Rate, 0)} % / ${num(st.tp2Rate, 0)} %`),
    kpi('Pertes d\'affilée max.', st.maxLossStreak),
    kpi('Trades / mois', st.perMonth ? num(st.perMonth, 1) : '—'),
    kpi('Signaux ignorés', `${st.skippedBusy + st.skippedFull}`),
  ].join('');
  $('rbtChartCard').hidden = !pf.curve.length;
  if (pf.curve.length) {
    if (!rbtChart) {
      rbtChart = LC.createChart($('rbtChart'), { ...chartOpts, autoSize: true });
      rbtSeries = rbtChart.addAreaSeries({ lineColor: '#4f8cff', topColor: 'rgba(79,140,255,.25)', bottomColor: 'rgba(79,140,255,0)', lineWidth: 2, priceFormat: { type: 'price', precision: 1, minMove: 0.1 } });
      rbtSeries.createPriceLine({ price: 100, color: '#474747', lineWidth: 1, lineStyle: 0, axisLabelVisible: false });
    }
    const pts = new Map(); pf.curve.forEach((p) => pts.set(p.time, p.value));
    rbtSeries.setData([...pts].sort((a, b) => a[0] - b[0]).map(([time, value]) => ({ time, value })));
    rbtChart.timeScale().fitContent();
  }
  $('rbtMarkets').innerHTML = st.byMarket.length ? `<thead><tr><th>Marché</th><th class="num">Trades</th><th class="num">Réussite</th><th class="num">Résultat (R)</th></tr></thead><tbody>${st.byMarket.map((m) => `<tr><td>${esc(m.market)}</td><td class="num">${m.n}</td><td class="num">${num((m.wins / m.n) * 100, 0)} %</td><td class="num ${m.R >= 0 ? 'up' : 'down'}">${sign(m.R, 1)}</td></tr>`).join('')}</tbody>` : '';
  $('rbtTrades').innerHTML = pf.trades.length ? `<thead><tr><th>Entrée</th><th>Marché</th><th>Signal</th><th>TP1</th><th>TP2</th><th class="num">Résultat (R)</th><th class="num">Capital</th></tr></thead><tbody>${[...pf.trades].reverse().slice(0, 200).map((t) => `<tr><td>${dt(t.entryTime)}</td><td>${esc(t.market)}</td><td>${pill(t.side === 'Achat fort' ? 'BUY' : 'SELL', t.side)}</td><td>${t.tp1Hit ? '✓' : '—'}</td><td>${t.tp2Hit ? '✓' : '—'}</td><td class="num ${t.R >= 0 ? 'up' : 'down'}">${sign(t.R, 2)}</td><td class="num">${num(t.equityAfter, 1)}</td></tr>`).join('')}</tbody>` : '';
}

init();

// exposé pour le débogage dans la console
window.ama = { state, computeSeries };
