import {
  STRATEGIES, defaultParams, computeSignals, simulate, drawdownSeries, optimize,
} from './backtest.js';
import { fetchHyperliquid, fetchBinance, parseCSV, demoCandles } from './data.js';
import {
  hlLeaderboard, filterSmartMoney, hlState, hlFills, fillStats, pmLeaderboard, pmPositions,
  pmTrades, isAddress, short, diffNew, formatAlert, fetchWalletEvents, sendTelegram,
} from './smartmoney.js';

// ================================================================= utilitaires

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = (x, d = 1) => (Number.isFinite(x) ? `${(x * 100).toFixed(d)} %` : '—');
const sgn = (x) => (x > 0 ? 'pos' : x < 0 ? 'neg' : '');
const usd = (x, d = 0) => (Number.isFinite(x)
  ? `${x < 0 ? '−' : ''}$${Math.abs(x).toLocaleString('fr-FR', { maximumFractionDigits: d, minimumFractionDigits: d })}` : '—');
const compact = (x) => (Number.isFinite(x)
  ? `${x < 0 ? '−' : ''}$${Intl.NumberFormat('fr-FR', { notation: 'compact', maximumFractionDigits: 1 }).format(Math.abs(x))}` : '—');
const num = (x, d = 2) => (Number.isFinite(x) ? x.toLocaleString('fr-FR', { maximumFractionDigits: d }) : '—');
const fmtPx = (x) => (x >= 1000 ? num(x, 1) : x >= 1 ? num(x, 3) : num(x, 6));
const dt = (t) => new Date(t).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });

const store = {
  get(k, d) { try { const v = localStorage.getItem(`tl.${k}`); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(`tl.${k}`, JSON.stringify(v)); } catch { /* stockage indisponible */ } },
};

let toastTimer;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

function setStatus(sel, msg, err = false) {
  const el = $(sel);
  el.textContent = msg;
  el.classList.toggle('err', err);
}

async function busy(btn, fn) {
  btn.disabled = true;
  try { await fn(); } finally { btn.disabled = false; }
}

// ================================================================= onglets

function showTab(name) {
  for (const b of $$('.tabs button')) b.setAttribute('aria-selected', String(b.dataset.tab === name));
  for (const s of $$('.tab')) s.hidden = s.id !== `tab-${name}`;
  store.set('tab', name);
  if (name === 'backtest') charts.resize();
}
for (const b of $$('.tabs button')) b.addEventListener('click', () => showTab(b.dataset.tab));

// ================================================================= graphiques

const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const toSec = (t) => Math.floor(t / 1000);

const charts = {
  list: [],
  make(el) {
    const c = LightweightCharts.createChart(el, {
      autoSize: true,
      layout: { background: { color: 'transparent' }, textColor: css('--muted'), fontSize: 11 },
      grid: { vertLines: { color: css('--border') }, horzLines: { color: css('--border') } },
      rightPriceScale: { borderColor: css('--border') },
      timeScale: { borderColor: css('--border'), timeVisible: true },
      crosshair: { mode: 0 },
    });
    this.list.push(c);
    return c;
  },
  clear() { for (const c of this.list) c.remove(); this.list = []; },
  resize() { for (const c of this.list) c.timeScale().fitContent(); },
};

// ================================================================= BACKTEST

const bt = { candles: null, label: '', result: null };

function fillStrategySelect() {
  const sel = $('#bt-strategy');
  sel.innerHTML = Object.entries(STRATEGIES)
    .map(([k, s]) => `<option value="${k}">${esc(s.label)}</option>`).join('');
  sel.value = store.get('strategy', 'maCross');
  renderParams();
}

function renderParams(values) {
  const key = $('#bt-strategy').value;
  const p = values || { ...defaultParams(key), ...store.get(`params.${key}`, {}) };
  const defs = STRATEGIES[key].params;
  $('#bt-params').innerHTML = Object.entries(defs).map(([k, d]) => (d.options
    ? `<label>${esc(d.label)}<select data-p="${k}">${d.options.map((o) => `<option ${o === p[k] ? 'selected' : ''}>${o}</option>`).join('')}</select></label>`
    : `<label>${esc(d.label)}<input data-p="${k}" type="number" value="${p[k]}" min="${d.min}" max="${d.max}" step="${d.step}"></label>`)).join('')
    || '<p class="hint">Aucun paramètre.</p>';
  const numeric = Object.entries(defs).filter(([, d]) => !d.options);
  const opts = numeric.map(([k, d]) => `<option value="${k}">${esc(d.label)}</option>`).join('');
  $('#opt-p1').innerHTML = opts || '<option value="">—</option>';
  $('#opt-p2').innerHTML = `<option value="">(aucun)</option>${opts}`;
  if (numeric[1]) $('#opt-p2').value = numeric[1][0];
  $('#opt-run').disabled = numeric.length === 0;
}

function readParams() {
  const out = {};
  for (const el of $$('#bt-params [data-p]')) out[el.dataset.p] = el.tagName === 'SELECT' ? el.value : +el.value;
  return out;
}

function readOptions() {
  return {
    capital: +$('#bt-capital').value || 10000,
    positionPct: +$('#bt-size').value || 100,
    feeBps: +$('#bt-fee').value || 0,
    slippageBps: +$('#bt-slip').value || 0,
    stopLossPct: +$('#bt-sl').value || 0,
    takeProfitPct: +$('#bt-tp').value || 0,
  };
}

function syncSourceUI() {
  const src = $('#bt-source').value;
  $('#bt-remote').hidden = src === 'csv' || src === 'demo';
  $('#bt-csv-wrap').hidden = src !== 'csv';
  const sym = $('#bt-symbol');
  if (src === 'binance' && !/USDT|USDC|BUSD|EUR/i.test(sym.value)) sym.value = `${sym.value.toUpperCase()}USDT`;
  if (src === 'hyperliquid') sym.value = sym.value.toUpperCase().replace(/(USDT|USDC|BUSD)$/, '');
}

async function loadData() {
  const src = $('#bt-source').value;
  const sym = $('#bt-symbol').value.trim();
  const iv = $('#bt-interval').value;
  const days = Math.max(7, +$('#bt-days').value || 365);
  setStatus('#bt-data-status', 'Chargement…');
  try {
    if (src === 'hyperliquid') { bt.candles = await fetchHyperliquid(sym, iv, days); bt.label = `${sym.toUpperCase()}-PERP · ${iv}`; }
    else if (src === 'binance') { bt.candles = await fetchBinance(sym, iv, days); bt.label = `${sym.toUpperCase()} · ${iv}`; }
    else if (src === 'demo') { bt.candles = demoCandles(); bt.label = 'Démo · 1d'; }
    else {
      const f = $('#bt-csv').files[0];
      if (!f) throw new Error('Choisis un fichier CSV.');
      bt.candles = parseCSV(await f.text());
      bt.label = f.name;
    }
    const c = bt.candles;
    setStatus('#bt-data-status', `${c.length.toLocaleString('fr-FR')} bougies · ${dt(c[0].t)} → ${dt(c[c.length - 1].t)}`);
    store.set('data', { src, sym, iv, days });
    return true;
  } catch (e) {
    bt.candles = null;
    const hint = e instanceof TypeError ? ' (réseau ou CORS — ouvre la page via un serveur local, voir README)' : '';
    setStatus('#bt-data-status', `${e.message}${hint}`, true);
    return false;
  }
}

async function runBacktest() {
  if (!bt.candles && !(await loadData())) return;
  const key = $('#bt-strategy').value;
  const params = readParams();
  const options = readOptions();
  const allowShort = $('#bt-short').checked;
  store.set('strategy', key);
  store.set(`params.${key}`, params);
  store.set('options', { ...options, allowShort });

  const signals = computeSignals(bt.candles, key, params, allowShort);
  const res = simulate(bt.candles, signals, options);
  const bench = simulate(bt.candles, computeSignals(bt.candles, 'buyhold', {}, false), options);
  bt.result = { ...res, bench, key, params };
  $('#bt-empty').hidden = true;
  $('#bt-results').hidden = false;
  renderKpis(res.metrics, bench.metrics);
  renderCharts(res, bench);
  renderTrades(res.trades);
  $('#opt-out').innerHTML = '';
}

function renderKpis(m, b) {
  const tiles = [
    ['Rendement total', pct(m.totalReturn), `Achat-conservation : ${pct(b.totalReturn)}`, sgn(m.totalReturn)],
    ['Rendement annualisé', pct(m.cagr), `sur ${num(m.years, 1)} an(s)`, sgn(m.cagr)],
    ['Drawdown max.', pct(m.maxDrawdown), `Achat-conservation : ${pct(b.maxDrawdown)}`, 'neg'],
    ['Sharpe', num(m.sharpe), `Achat-conservation : ${num(b.sharpe)}`, sgn(m.sharpe - b.sharpe)],
    ['Sortino', num(m.sortino), `Calmar : ${num(m.calmar)}`, ''],
    ['Transactions', String(m.trades), `Gain moyen : ${num(m.avgTradePct)} %`, ''],
    ['Taux de réussite', pct(m.winRate, 0), `Profit factor : ${m.profitFactor === Infinity ? '∞' : num(m.profitFactor)}`, ''],
    ['Exposition', pct(m.exposure, 0), `Capital final : ${usd(m.finalEquity)}`, ''],
  ];
  $('#bt-kpis').innerHTML = tiles.map(([k, v, s, c]) =>
    `<div class="kpi"><div class="k">${k}</div><div class="v ${c}">${v}</div><div class="s">${s}</div></div>`).join('');
}

function renderCharts(res, bench) {
  charts.clear();
  $('#bt-chart-title').textContent = `Prix et transactions · ${bt.label}`;
  const up = css('--up');
  const down = css('--down');

  const pc = charts.make($('#chart-price'));
  const candles = pc.addCandlestickSeries({ upColor: up, downColor: down, wickUpColor: up, wickDownColor: down, borderVisible: false });
  candles.setData(bt.candles.map((k) => ({ time: toSec(k.t), open: k.o, high: k.h, low: k.l, close: k.c })));
  const markers = [];
  for (const t of res.trades) {
    markers.push({
      time: toSec(t.entryTime), position: t.dir > 0 ? 'belowBar' : 'aboveBar',
      color: t.dir > 0 ? up : down, shape: t.dir > 0 ? 'arrowUp' : 'arrowDown', text: t.dir > 0 ? 'L' : 'S',
    });
    markers.push({ time: toSec(t.exitTime), position: t.dir > 0 ? 'aboveBar' : 'belowBar', color: css('--muted'), shape: 'circle', text: '' });
  }
  markers.sort((a, b) => a.time - b.time);
  candles.setMarkers(markers.length > 2000 ? [] : markers);

  const ec = charts.make($('#chart-equity'));
  ec.addLineSeries({ color: css('--bench'), lineWidth: 1, priceLineVisible: false })
    .setData(bench.equity.map((e) => ({ time: toSec(e.t), value: e.v })));
  ec.addLineSeries({ color: css('--accent'), lineWidth: 2, priceLineVisible: false })
    .setData(res.equity.map((e) => ({ time: toSec(e.t), value: e.v })));

  const dc = charts.make($('#chart-dd'));
  dc.addAreaSeries({ lineColor: down, topColor: 'transparent', bottomColor: `${down}55`, lineWidth: 1, priceLineVisible: false, invertFilledArea: true })
    .setData(drawdownSeries(res.equity).map((e) => ({ time: toSec(e.t), value: e.v })));

  // synchronisation du zoom entre les trois graphiques
  const all = [pc, ec, dc];
  for (const c of all) {
    c.timeScale().fitContent();
    c.timeScale().subscribeVisibleLogicalRangeChange((r) => {
      if (!r) return;
      for (const o of all) if (o !== c) o.timeScale().setVisibleLogicalRange(r);
    });
  }
}

function renderTrades(trades) {
  $('#bt-trade-count').textContent = `(${trades.length})`;
  const rows = trades.slice().reverse().slice(0, 500).map((t) => `<tr>
    <td><span class="tag ${t.dir > 0 ? 'long' : 'short'}">${t.dir > 0 ? 'LONG' : 'SHORT'}</span></td>
    <td>${dt(t.entryTime)}</td><td class="num">${fmtPx(t.entryPrice)}</td>
    <td>${dt(t.exitTime)}</td><td class="num">${fmtPx(t.exitPrice)}</td>
    <td class="num">${t.bars}</td>
    <td class="num ${sgn(t.pnl)}">${usd(t.pnl)}</td>
    <td class="num ${sgn(t.pnl)}">${num(t.returnPct)} %</td>
    <td class="muted">${t.reason}</td></tr>`).join('');
  $('#bt-trades').innerHTML = `<thead><tr><th>Sens</th><th>Entrée</th><th class="num">Prix</th><th>Sortie</th>
    <th class="num">Prix</th><th class="num">Barres</th><th class="num">PnL</th><th class="num">%</th><th>Motif</th></tr></thead>
    <tbody>${rows || '<tr><td colspan="9" class="muted">Aucune transaction.</td></tr>'}</tbody>`;
}

function exportTrades() {
  if (!bt.result) return;
  const head = 'direction,entry_time,entry_price,exit_time,exit_price,bars,pnl,return_pct,reason';
  const lines = bt.result.trades.map((t) => [t.dir > 0 ? 'long' : 'short', new Date(t.entryTime).toISOString(), t.entryPrice,
    new Date(t.exitTime).toISOString(), t.exitPrice, t.bars, t.pnl.toFixed(2), t.returnPct.toFixed(3), t.reason].join(','));
  download(`trades-${bt.label.replace(/[^\w-]+/g, '_')}.csv`, [head, ...lines].join('\n'), 'text/csv');
}

function download(name, content, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

async function runOptimize() {
  if (!bt.candles) return;
  const key = $('#bt-strategy').value;
  const p1 = $('#opt-p1').value;
  const p2 = $('#opt-p2').value && $('#opt-p2').value !== p1 ? $('#opt-p2').value : null;
  $('#opt-out').innerHTML = '<p class="status">Calcul en cours…</p>';
  await new Promise((r) => setTimeout(r, 30)); // laisser le navigateur afficher le message
  const t0 = performance.now();
  const out = optimize(bt.candles, key, readParams(), readOptions(), $('#bt-short').checked, {
    p1, p2, steps: Math.min(20, Math.max(2, +$('#opt-steps').value || 8)), trainPct: +$('#opt-train').value || 70,
  });
  const ms = Math.round(performance.now() - t0);
  const top = out.rows.slice(0, 15);
  if (!top.length) { $('#opt-out').innerHTML = '<p class="status err">Aucune combinaison valide.</p>'; return; }

  const best = top[0];
  const degrade = best.ins.sharpe > 0 ? best.oos.sharpe / best.ins.sharpe : 0;
  const verdict = best.oos.sharpe <= 0
    ? '⚠️ La meilleure combinaison perd de l\'argent hors échantillon : signe fort de surapprentissage.'
    : degrade < 0.5
      ? `⚠️ Le Sharpe hors échantillon tombe à ${Math.round(degrade * 100)} % du score in-sample : robustesse douteuse.`
      : `✅ Le Sharpe hors échantillon reste à ${Math.round(degrade * 100)} % du score in-sample : plutôt robuste (à confirmer sur d'autres actifs).`;

  const labels = STRATEGIES[key].params;
  $('#opt-out').innerHTML = `<p class="hint">${out.rows.length} combinaisons testées en ${ms} ms · séparation au ${dt(out.splitTime)}. Clique sur une ligne pour l'appliquer.</p>
    <div class="table-wrap"><table><thead><tr>
      <th>${esc(labels[p1].label)}</th>${p2 ? `<th>${esc(labels[p2].label)}</th>` : ''}
      <th class="num">Sharpe IS</th><th class="num">Rendement IS</th>
      <th class="num">Sharpe OOS</th><th class="num">Rendement OOS</th><th class="num">DD max. OOS</th><th class="num">Trades OOS</th>
    </tr></thead><tbody>${top.map((r, i) => `<tr class="clickable" data-i="${i}">
      <td>${r.params[p1]}</td>${p2 ? `<td>${r.params[p2]}</td>` : ''}
      <td class="num">${num(r.ins.sharpe)}</td><td class="num ${sgn(r.ins.totalReturn)}">${pct(r.ins.totalReturn)}</td>
      <td class="num ${sgn(r.oos.sharpe)}"><b>${num(r.oos.sharpe)}</b></td><td class="num ${sgn(r.oos.totalReturn)}">${pct(r.oos.totalReturn)}</td>
      <td class="num neg">${pct(r.oos.maxDrawdown)}</td><td class="num">${r.oos.trades}</td></tr>`).join('')}</tbody></table></div>
    <p class="verdict">${verdict}</p>`;
  for (const tr of $$('#opt-out tr.clickable')) {
    tr.addEventListener('click', () => {
      renderParams({ ...readParams(), ...top[+tr.dataset.i].params });
      runBacktest();
      toast('Paramètres appliqués');
    });
  }
}

function initBacktest() {
  fillStrategySelect();
  const d = store.get('data', null);
  if (d) {
    $('#bt-source').value = d.src; $('#bt-symbol').value = d.sym; $('#bt-interval').value = d.iv; $('#bt-days').value = d.days;
  }
  const o = store.get('options', null);
  if (o) {
    $('#bt-capital').value = o.capital; $('#bt-size').value = o.positionPct; $('#bt-fee').value = o.feeBps;
    $('#bt-slip').value = o.slippageBps; $('#bt-sl').value = o.stopLossPct; $('#bt-tp').value = o.takeProfitPct;
    $('#bt-short').checked = !!o.allowShort;
  }
  syncSourceUI();
  $('#bt-source').addEventListener('change', () => { syncSourceUI(); bt.candles = null; });
  for (const id of ['#bt-symbol', '#bt-interval', '#bt-days', '#bt-csv']) $(id).addEventListener('change', () => { bt.candles = null; });
  $('#bt-strategy').addEventListener('change', () => renderParams());
  $('#bt-load').addEventListener('click', (e) => busy(e.target, loadData));
  $('#bt-run').addEventListener('click', (e) => busy(e.target, runBacktest));
  $('#bt-export').addEventListener('click', exportTrades);
  $('#opt-run').addEventListener('click', (e) => busy(e.target, runOptimize));
}

/** Appelé depuis l'onglet Smart money : backtester l'actif d'un portefeuille. */
function backtestCoin(coin) {
  $('#bt-source').value = 'hyperliquid';
  $('#bt-symbol').value = coin;
  syncSourceUI();
  bt.candles = null;
  showTab('backtest');
  busy($('#bt-run'), runBacktest);
}

// ================================================================= SMART MONEY

const sm = { plat: 'hyperliquid', rows: [] };

function setPlatform(p) {
  sm.plat = p;
  for (const b of $$('.seg button')) b.setAttribute('aria-pressed', String(b.dataset.plat === p));
  $('#sm-hl-filters').hidden = p !== 'hyperliquid';
  $('#sm-pm-filters').hidden = p !== 'polymarket';
  $('#sm-table').innerHTML = '<tbody><tr><td class="muted">Aucun classement chargé.</td></tr></tbody>';
  $('#sm-count').textContent = '';
}

async function loadLeaderboard() {
  setStatus('#sm-status', 'Téléchargement du classement…');
  try {
    if (sm.plat === 'hyperliquid') {
      const all = await hlLeaderboard();
      const win = $('#sm-window').value;
      sm.rows = filterSmartMoney(all, {
        window: win,
        minAccount: +$('#sm-minacc').value || 0,
        minRoi: (+$('#sm-minroi').value || 0) / 100,
        minVolume: +$('#sm-minvol').value || 0,
        consistent: $('#sm-consistent').checked,
        sortBy: $('#sm-sort').value,
      });
      setStatus('#sm-status', `${sm.rows.length} portefeuilles retenus sur ${all.length.toLocaleString('fr-FR')} classés.`);
      renderHlTable(win);
    } else {
      sm.rows = await pmLeaderboard($('#sm-pm-period').value, 50);
      setStatus('#sm-status', `${sm.rows.length} portefeuilles Polymarket.`);
      renderPmTable();
    }
  } catch (e) {
    setStatus('#sm-status', `${e.message}${e instanceof TypeError ? ' — API injoignable (réseau ou CORS). Tu peux toujours analyser une adresse précise.' : ''}`, true);
  }
}

const winLabel = { day: 'jour', week: 'sem.', month: 'mois', allTime: 'total' };

function renderHlTable(win) {
  $('#sm-count').textContent = `(${sm.rows.length})`;
  $('#sm-table').innerHTML = `<thead><tr><th>#</th><th>Portefeuille</th><th class="num">Compte</th>
    <th class="num">PnL ${winLabel[win]}</th><th class="num">ROI ${winLabel[win]}</th><th class="num">ROI total</th><th class="num">Volume ${winLabel[win]}</th><th></th></tr></thead>
    <tbody>${sm.rows.map((r, i) => `<tr>
      <td class="muted">${i + 1}</td>
      <td><span class="addr" title="${esc(r.address)}">${esc(r.name || short(r.address))}</span></td>
      <td class="num">${compact(r.accountValue)}</td>
      <td class="num ${sgn(r.perf[win].pnl)}">${compact(r.perf[win].pnl)}</td>
      <td class="num ${sgn(r.perf[win].roi)}">${pct(r.perf[win].roi)}</td>
      <td class="num ${sgn(r.perf.allTime?.roi)}">${pct(r.perf.allTime?.roi)}</td>
      <td class="num">${compact(r.perf[win].vlm)}</td>
      <td>${rowActions(r.address, r.name)}</td></tr>`).join('')
      || '<tr><td colspan="8" class="muted">Aucun portefeuille ne passe ces filtres. Assouplis-les.</td></tr>'}</tbody>`;
  bindRowActions('#sm-table', 'hyperliquid');
}

function renderPmTable() {
  $('#sm-count').textContent = `(${sm.rows.length})`;
  $('#sm-table').innerHTML = `<thead><tr><th>#</th><th>Portefeuille</th><th class="num">PnL</th><th class="num">Volume</th><th></th></tr></thead>
    <tbody>${sm.rows.map((r) => `<tr>
      <td class="muted">${r.rank}</td>
      <td><span class="addr" title="${esc(r.address)}">${esc(r.name || short(r.address))}</span></td>
      <td class="num ${sgn(r.pnl)}">${compact(r.pnl)}</td>
      <td class="num">${compact(r.volume)}</td>
      <td>${rowActions(r.address, r.name)}</td></tr>`).join('')}</tbody>`;
  bindRowActions('#sm-table', 'polymarket');
}

const rowActions = (addr, name) =>
  `<button class="mini" data-act="analyze" data-addr="${esc(addr)}">Analyser</button>
   <button class="mini" data-act="follow" data-addr="${esc(addr)}" data-name="${esc(name || '')}">+ Suivre</button>`;

function bindRowActions(scope, platform) {
  for (const b of $$(`${scope} button[data-act]`)) {
    b.addEventListener('click', () => {
      if (b.dataset.act === 'analyze') analyze(b.dataset.addr, platform);
      else follow({ address: b.dataset.addr, platform, label: b.dataset.name });
    });
  }
}

async function analyze(address, platform = sm.plat) {
  address = address.trim();
  if (!isAddress(address)) { setStatus('#sm-status', 'Adresse invalide (format 0x + 40 caractères hexadécimaux).', true); return; }
  const box = $('#sm-detail');
  box.innerHTML = `<div class="card-head"><h2>Analyse · <span class="addr">${short(address)}</span></h2></div><p class="status">Chargement…</p>`;
  try {
    if (platform === 'hyperliquid') await renderHlDetail(box, address);
    else await renderPmDetail(box, address);
    box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  } catch (e) {
    box.querySelector('.status').textContent = e.message;
    box.querySelector('.status').classList.add('err');
  }
}

function detailHead(address, platform) {
  const link = platform === 'hyperliquid'
    ? `https://app.hyperliquid.xyz/explorer/address/${address}`
    : `https://polymarket.com/profile/${address}`;
  return `<div class="card-head"><h2>Analyse · <span class="addr" title="${esc(address)}">${short(address)}</span></h2>
    <div class="actions" style="margin:0">
      <a class="mini" href="${link}" target="_blank" rel="noopener">Explorateur ↗</a>
      <button class="mini" id="sm-follow-cur">+ Suivre</button></div></div>`;
}

async function renderHlDetail(box, address) {
  const [state, fills] = await Promise.all([hlState(address), hlFills(address)]);
  const st = fillStats(fills);
  const pos = state.positions;
  box.innerHTML = `${detailHead(address, 'hyperliquid')}
    <div class="stats">
      <div><b>${compact(state.accountValue)}</b><span>Valeur du compte</span></div>
      <div><b>${compact(state.totalNotional)}</b><span>Exposition</span></div>
      <div><b class="${sgn(st.net)}">${compact(st.net)}</b><span>PnL net réalisé*</span></div>
      <div><b>${pct(st.winRate, 0)}</b><span>Clôtures gagnantes*</span></div>
      <div><b>${st.closes}</b><span>Clôtures*</span></div>
    </div>
    <p class="hint">* Sur les ${st.fills} dernières exécutions${st.since ? ` (depuis le ${dt(st.since)})` : ''}.</p>
    <h3>Positions ouvertes (${pos.length})</h3>
    <div class="table-wrap"><table><thead><tr><th>Actif</th><th>Sens</th><th class="num">Valeur</th><th class="num">Entrée</th>
      <th class="num">PnL latent</th><th class="num">Levier</th><th class="num">Liquidation</th><th></th></tr></thead><tbody>
      ${pos.map((p) => `<tr><td><b>${esc(p.coin)}</b></td><td><span class="tag ${p.side.toLowerCase()}">${p.side}</span></td>
        <td class="num">${compact(p.value)}</td><td class="num">${fmtPx(p.entry)}</td>
        <td class="num ${sgn(p.upnl)}">${compact(p.upnl)}</td><td class="num">${p.leverage ? `${p.leverage}×` : '—'}</td>
        <td class="num">${p.liq ? fmtPx(p.liq) : '—'}</td>
        <td><button class="mini" data-bt="${esc(p.coin)}">Backtester</button></td></tr>`).join('')
        || '<tr><td colspan="8" class="muted">Aucune position ouverte.</td></tr>'}
    </tbody></table></div>
    <h3>Actifs les plus tradés</h3>
    <div class="table-wrap"><table><thead><tr><th>Actif</th><th class="num">Exécutions</th><th class="num">Volume</th><th class="num">PnL réalisé</th><th></th></tr></thead><tbody>
      ${st.coins.slice(0, 8).map((c) => `<tr><td><b>${esc(c.coin)}</b></td><td class="num">${c.n}</td><td class="num">${compact(c.notional)}</td>
        <td class="num ${sgn(c.pnl)}">${compact(c.pnl)}</td><td><button class="mini" data-bt="${esc(c.coin)}">Backtester</button></td></tr>`).join('')}
    </tbody></table></div>
    <h3>Dernières exécutions</h3>
    <div class="table-wrap" style="max-height:300px"><table><thead><tr><th>Date</th><th>Actif</th><th>Action</th><th class="num">Prix</th><th class="num">Montant</th><th class="num">PnL</th></tr></thead><tbody>
      ${fills.slice(0, 40).map((f) => `<tr><td>${dt(f.time)}</td><td>${esc(f.coin)}</td><td>${esc(f.dir)}</td>
        <td class="num">${fmtPx(f.px)}</td><td class="num">${compact(f.notional)}</td>
        <td class="num ${sgn(f.closedPnl)}">${f.closedPnl ? compact(f.closedPnl) : ''}</td></tr>`).join('')}
    </tbody></table></div>`;
  for (const b of box.querySelectorAll('[data-bt]')) b.addEventListener('click', () => backtestCoin(b.dataset.bt));
  box.querySelector('#sm-follow-cur').addEventListener('click', () => follow({ address, platform: 'hyperliquid' }));
}

async function renderPmDetail(box, address) {
  const [pos, trades] = await Promise.all([pmPositions(address), pmTrades(address, 100)]);
  const value = pos.reduce((a, p) => a + p.value, 0);
  const upnl = pos.reduce((a, p) => a + p.pnl, 0);
  box.innerHTML = `${detailHead(address, 'polymarket')}
    <div class="stats">
      <div><b>${compact(value)}</b><span>Valeur des positions</span></div>
      <div><b class="${sgn(upnl)}">${compact(upnl)}</b><span>PnL latent</span></div>
      <div><b>${pos.length}</b><span>Positions</span></div>
      <div><b>${trades.length}</b><span>Ordres récents</span></div>
    </div>
    <h3>Positions ouvertes</h3>
    <div class="table-wrap"><table><thead><tr><th>Marché</th><th>Issue</th><th class="num">Prix moyen</th><th class="num">Actuel</th><th class="num">Valeur</th><th class="num">PnL</th></tr></thead><tbody>
      ${pos.slice(0, 40).map((p) => `<tr><td title="${esc(p.title)}">${esc(p.title?.slice(0, 60))}</td><td>${esc(p.outcome)}</td>
        <td class="num">${num(p.avg, 3)}</td><td class="num">${num(p.cur, 3)}</td><td class="num">${compact(p.value)}</td>
        <td class="num ${sgn(p.pnl)}">${compact(p.pnl)} (${num(p.pnlPct, 0)} %)</td></tr>`).join('')
        || '<tr><td colspan="6" class="muted">Aucune position.</td></tr>'}
    </tbody></table></div>
    <h3>Derniers ordres</h3>
    <div class="table-wrap" style="max-height:300px"><table><thead><tr><th>Date</th><th>Marché</th><th>Action</th><th class="num">Prix</th><th class="num">Montant</th></tr></thead><tbody>
      ${trades.slice(0, 40).map((t) => `<tr><td>${dt(t.time)}</td><td title="${esc(t.title)}">${esc(t.title?.slice(0, 50))}</td>
        <td><span class="tag ${t.side === 'BUY' ? 'long' : 'short'}">${esc(t.side)}</span> ${esc(t.outcome)}</td>
        <td class="num">${num(t.px, 3)}</td><td class="num">${compact(t.notional)}</td></tr>`).join('')}
    </tbody></table></div>`;
  box.querySelector('#sm-follow-cur').addEventListener('click', () => follow({ address, platform: 'polymarket' }));
}

function initSmart() {
  for (const b of $$('.seg button')) b.addEventListener('click', () => setPlatform(b.dataset.plat));
  $('#sm-load').addEventListener('click', (e) => busy(e.target, loadLeaderboard));
  $('#sm-analyze').addEventListener('click', (e) => busy(e.target, () => analyze($('#sm-addr').value)));
  $('#sm-addr').addEventListener('keydown', (e) => { if (e.key === 'Enter') analyze(e.target.value); });
}

// ================================================================= SURVEILLANCE

const watch = {
  wallets: store.get('wallets', []),
  feed: [],
  seen: new Map(), // address -> Set(ids)
  lastCheck: new Map(), // address -> ms
  timer: null,
  running: false,
};

function saveWallets() { store.set('wallets', watch.wallets); renderWatchlist(); }

function follow(w) {
  const address = w.address.trim();
  if (!isAddress(address)) return toast('Adresse invalide');
  if (watch.wallets.some((x) => x.address.toLowerCase() === address.toLowerCase())) return toast('Déjà suivi');
  watch.wallets.push({ address, platform: w.platform, label: w.label || '' });
  saveWallets();
  toast(`${w.label || short(address)} ajouté à la surveillance`);
  if (watch.running) seedWallet(watch.wallets[watch.wallets.length - 1]);
}

function renderWatchlist() {
  $('#w-count').textContent = `(${watch.wallets.length})`;
  $('#w-table').innerHTML = watch.wallets.length
    ? `<thead><tr><th>Nom</th><th>Plateforme</th><th>Adresse</th><th>Dernier mouvement</th><th></th></tr></thead><tbody>
      ${watch.wallets.map((w, i) => `<tr>
        <td><input data-label="${i}" value="${esc(w.label)}" placeholder="Nom…" style="max-width:160px;padding:4px 7px"></td>
        <td>${w.platform === 'polymarket' ? 'Polymarket' : 'Hyperliquid'}</td>
        <td class="addr" title="${esc(w.address)}">${short(w.address)}</td>
        <td class="muted">${w.lastEvent ? dt(w.lastEvent) : '—'}</td>
        <td><button class="mini" data-an="${i}">Analyser</button> <button class="mini" data-rm="${i}" aria-label="Retirer">✕</button></td>
      </tr>`).join('')}</tbody>`
    : '<tbody><tr><td class="muted">Aucun portefeuille suivi. Ajoute-en depuis l\'onglet Smart money.</td></tr></tbody>';
  for (const el of $$('#w-table [data-label]')) {
    el.addEventListener('change', () => { watch.wallets[+el.dataset.label].label = el.value.trim(); saveWallets(); });
  }
  for (const el of $$('#w-table [data-rm]')) {
    el.addEventListener('click', () => { watch.wallets.splice(+el.dataset.rm, 1); saveWallets(); });
  }
  for (const el of $$('#w-table [data-an]')) {
    el.addEventListener('click', () => {
      const w = watch.wallets[+el.dataset.an];
      setPlatform(w.platform);
      showTab('smart');
      analyze(w.address, w.platform);
    });
  }
}

function pushFeed(text, time = Date.now()) {
  watch.feed.unshift({ text, time });
  watch.feed = watch.feed.slice(0, 300);
  $('#w-feed').innerHTML = watch.feed.map((f) => `<li><time>${dt(f.time)}</time>${esc(f.text)}</li>`).join('');
}

async function seedWallet(w) {
  // premier passage : on mémorise l'historique existant sans alerter
  const events = await fetchWalletEvents(w, Date.now() - 24 * 3600e3);
  watch.seen.set(w.address, new Set(events.map((e) => e.id)));
  watch.lastCheck.set(w.address, Date.now());
  if (events[0]) { w.lastEvent = events[0].time; store.set('wallets', watch.wallets); }
}

async function pollOnce() {
  const min = +$('#w-min').value || 0;
  const token = $('#w-tg-token').value.trim();
  const chat = $('#w-tg-chat').value.trim();
  let alerts = 0;
  for (const w of watch.wallets) {
    try {
      if (!watch.seen.has(w.address)) { await seedWallet(w); continue; }
      const since = (watch.lastCheck.get(w.address) || Date.now()) - 10 * 60e3;
      const events = await fetchWalletEvents(w, since);
      watch.lastCheck.set(w.address, Date.now());
      const seen = watch.seen.get(w.address);
      const fresh = diffNew(events, seen).sort((a, b) => a.time - b.time);
      for (const e of fresh) {
        seen.add(e.id);
        w.lastEvent = Math.max(w.lastEvent || 0, e.time);
        if (e.notional < min) continue;
        const text = formatAlert(w, e);
        pushFeed(text, e.time);
        alerts++;
        if ($('#w-notif').checked && 'Notification' in window && Notification.permission === 'granted') {
          new Notification('Trading Lab', { body: text });
        }
        sendTelegram(token, chat, text).catch(() => {});
      }
      if (seen.size > 5000) watch.seen.set(w.address, new Set([...seen].slice(-2000)));
    } catch (e) {
      pushFeed(`⚠️ ${w.label || short(w.address)} : ${e.message}`);
    }
  }
  store.set('wallets', watch.wallets);
  renderWatchlist();
  $('#watch-badge').hidden = !watch.running;
  setStatus('#w-status', `Dernière vérification : ${new Date().toLocaleTimeString('fr-FR')} · ${alerts} nouvelle(s) alerte(s).`);
}

function toggleWatch() {
  if (watch.running) {
    clearInterval(watch.timer);
    watch.running = false;
    $('#w-toggle').textContent = 'Démarrer la surveillance';
    $('#watch-badge').hidden = true;
    setStatus('#w-status', 'Surveillance arrêtée.');
    return;
  }
  if (!watch.wallets.length) { setStatus('#w-status', 'Ajoute d\'abord des portefeuilles à suivre.', true); return; }
  watch.running = true;
  $('#w-toggle').textContent = 'Arrêter la surveillance';
  const every = Math.max(15, +$('#w-interval').value || 60) * 1000;
  setStatus('#w-status', 'Initialisation…');
  pushFeed(`▶ Surveillance de ${watch.wallets.length} portefeuille(s), toutes les ${every / 1000} s.`);
  pollOnce();
  watch.timer = setInterval(pollOnce, every);
}

function initWatch() {
  const cfg = store.get('watchcfg', {});
  if (cfg.interval) $('#w-interval').value = cfg.interval;
  if (cfg.min !== undefined) $('#w-min').value = cfg.min;
  $('#w-notif').checked = !!cfg.notif;
  $('#w-tg-token').value = cfg.token || '';
  $('#w-tg-chat').value = cfg.chat || '';
  const save = () => store.set('watchcfg', {
    interval: +$('#w-interval').value, min: +$('#w-min').value, notif: $('#w-notif').checked,
    token: $('#w-tg-token').value.trim(), chat: $('#w-tg-chat').value.trim(),
  });
  for (const id of ['#w-interval', '#w-min', '#w-tg-token', '#w-tg-chat']) $(id).addEventListener('change', save);
  $('#w-notif').addEventListener('change', async (e) => {
    if (e.target.checked && 'Notification' in window && Notification.permission !== 'granted') {
      const p = await Notification.requestPermission();
      if (p !== 'granted') { e.target.checked = false; toast('Notifications refusées par le navigateur'); }
    }
    save();
  });
  $('#w-tg-test').addEventListener('click', async () => {
    const token = $('#w-tg-token').value.trim();
    const chat = $('#w-tg-chat').value.trim();
    if (!token || !chat) return toast('Renseigne le jeton et le chat ID');
    await sendTelegram(token, chat, '✅ Trading Lab : alertes Telegram configurées.').catch(() => {});
    toast('Message envoyé — vérifie Telegram');
  });
  $('#w-toggle').addEventListener('click', toggleWatch);
  $('#w-clear').addEventListener('click', () => { watch.feed = []; $('#w-feed').innerHTML = '<li class="muted">Aucun mouvement pour l\'instant.</li>'; });
  $('#w-export').addEventListener('click', () => {
    const data = {
      interval_seconds: +$('#w-interval').value || 60,
      min_notional_usd: +$('#w-min').value || 0,
      wallets: watch.wallets.map(({ address, platform, label }) => ({ address, platform, label })),
    };
    download('watchlist.json', JSON.stringify(data, null, 2), 'application/json');
  });
  $('#w-import').addEventListener('change', async (e) => {
    try {
      const data = JSON.parse(await e.target.files[0].text());
      let n = 0;
      for (const w of data.wallets || []) {
        if (isAddress(w.address) && !watch.wallets.some((x) => x.address.toLowerCase() === w.address.toLowerCase())) {
          watch.wallets.push({ address: w.address, platform: w.platform === 'polymarket' ? 'polymarket' : 'hyperliquid', label: w.label || '' });
          n++;
        }
      }
      saveWallets();
      toast(`${n} portefeuille(s) importé(s)`);
    } catch { toast('Fichier invalide'); }
    e.target.value = '';
  });
  renderWatchlist();
}

// ================================================================= démarrage

initBacktest();
initSmart();
initWatch();
showTab(store.get('tab', 'backtest'));
window.addEventListener('beforeunload', (e) => { if (watch.running) e.preventDefault(); });
