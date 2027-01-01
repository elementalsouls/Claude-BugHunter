// Onglets « Copie trader » et « Podium » + carte du Tableau de bord.
import { WINDOWS, avatarColors, shortAddress } from './copytrade.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const key = () => JSON.parse(localStorage.getItem('ama.robotKey') || '""');
const setKey = (v) => localStorage.setItem('ama.robotKey', JSON.stringify(v));
const nf = (x, d = 0) => (Number.isFinite(+x) ? (+x).toLocaleString('fr-FR', { maximumFractionDigits: d, minimumFractionDigits: d }) : '—');
const usd = (x) => (Number.isFinite(+x) ? `${+x >= 0 ? '+' : '−'}${nf(Math.abs(x))} $` : '—');
const money = (x, cur = '') => (Number.isFinite(+x) ? `${+x >= 0 ? '+' : '−'}${nf(Math.abs(x), 2)} ${esc(cur)}` : '—');
const cls = (x) => (+x > 0 ? 'up' : +x < 0 ? 'down' : '');
const when = (iso) => (iso ? new Date(iso).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');
const explorer = (a) => `https://app.hyperliquid.xyz/explorer/address/${encodeURIComponent(a)}`;
const kpi = (label, value, c = '') => `<div class="kpi"><div class="label">${label}</div><div class="value ${c}">${value}</div></div>`;

export function avatar(address, size = 40) {
  const [a, b] = avatarColors(address);
  return `<span class="avatar" style="width:${size}px;height:${size}px;background:conic-gradient(from ${a}deg, hsl(${a} 90% 60%), hsl(${b} 90% 55%), hsl(${a} 90% 60%))" aria-hidden="true"></span>`;
}

let last = null; // dernier état reçu de /api/copy

async function api(method = 'GET', body) {
  if (!key()) throw Object.assign(new Error('Saisissez d\'abord la clé du robot (CRON_SECRET).'), { noKey: true });
  const r = await fetch('/api/copy', { method, headers: { 'Content-Type': 'application/json', 'x-robot-key': key() }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || `Erreur ${r.status}`), { status: r.status });
  return j;
}

function stateLine(st) {
  if (!st.actif_vercel) return ['off', '○ Copie DÉSACTIVÉE (COPY_ENABLED=false)'];
  return st.actif ? ['on', '● Copie EN MARCHE'] : ['off', '○ Copie ARRÊTÉE'];
}

function renderDash(st, err) {
  const s = $('dbCopyState'); const b = $('dbCopyToggle'); const i = $('dbCopyInfo');
  if (!s) return;
  if (!st || err) {
    s.className = 'robot-state'; s.textContent = 'Copie trader : état inconnu';
    i.textContent = err || ''; b.disabled = true; b.className = 'btn robot-toggle'; b.textContent = '…';
    return;
  }
  const [c, t] = stateLine(st);
  s.className = `robot-state ${c}`; s.textContent = t;
  i.innerHTML = st.trader ? `Trader copié : <b>${esc(shortAddress(st.trader.adresse))}</b> · ${st.positions.length} position(s) copiée(s) · compte ${esc(st.mode)}` : 'Aucun trader choisi pour l\'instant.';
  b.disabled = !st.actif_vercel; b.className = `btn robot-toggle ${st.actif ? 'stop' : 'start'}`;
  b.textContent = st.actif ? 'Arrêter la copie' : 'Démarrer la copie';
}

function render(st, err) {
  last = st && !err ? st : last;
  renderDash(st, err);
  $('cpKeyCard').hidden = !!st && !err;
  const state = $('cpState'); const btn = $('cpToggle');
  if (!st || err) {
    state.className = `robot-state${err ? ' error' : ''}`; state.textContent = err ? `⚠ ${err}` : 'État inconnu';
    btn.disabled = true; btn.className = 'btn robot-toggle'; btn.textContent = '…';
    return;
  }
  if (st.erreur) { state.className = 'robot-state error'; state.textContent = `⚠ ${st.erreur}`; btn.disabled = true; return; }
  const [c, t] = stateLine(st);
  state.className = `robot-state ${c}`; state.textContent = `${t} · compte ${st.mode}${st.ordres ? '' : ' (simulation : AUTOTRADE_ENABLED≠true)'}`;
  btn.disabled = !st.actif_vercel; btn.className = `btn robot-toggle ${st.actif ? 'stop' : 'start'}`;
  btn.textContent = st.actif ? 'Arrêter la copie' : 'Démarrer la copie';
  const tr = st.trader;
  $('cpTrader').innerHTML = tr
    ? `${avatar(tr.adresse, 48)}<div><div class="addr"><a href="${explorer(tr.adresse)}" target="_blank" rel="noopener">${esc(tr.adresse)}</a></div><div class="muted small">copié depuis le ${when(tr.depuis)}</div></div>`
    : '<div class="muted">Aucun trader choisi : la première recherche a lieu au prochain passage (chaque minute).</div>';
  $('cpReason').innerHTML = tr ? `Raison du choix : ${esc(tr.raison)}${st.derniere_erreur ? ` · <span class="down">dernière erreur : ${esc(st.derniere_erreur)}</span>` : ''}` : '';
  const s = tr?.stats || {};
  const upl = st.positions.reduce((a, p) => a + (+p.upl || 0), 0);
  $('cpKpis').innerHTML = [
    kpi('Gains du jour du trader', usd(s.day?.pnl), cls(s.day?.pnl)),
    kpi('Rendement du jour', s.day ? `${nf(s.day.roi * 100, 1)} %` : '—', cls(s.day?.roi)),
    kpi('Gains du mois', usd(s.month?.pnl), cls(s.month?.pnl)),
    kpi('Valeur de son compte', s.accountValue ? `${nf(s.accountValue)} $` : '—'),
    kpi('Positions copiées', st.positions.length),
    kpi('Latent de la copie', money(upl), cls(upl)),
  ].join('');
  $('cpPositions').innerHTML = st.positions.length
    ? `<thead><tr><th>Marché</th><th>Sens</th><th class="num">Taille</th><th class="num">Entrée</th><th class="num">Latent</th><th>Ouverte</th></tr></thead><tbody>${st.positions.map((p) => `<tr><td>${esc(p.epic)}</td><td><span class="pill ${p.direction}">${p.direction === 'BUY' ? 'Achat' : 'Vente'}</span></td><td class="num">${nf(p.size, 4)}</td><td class="num">${nf(p.entry, 2)}</td><td class="num ${cls(p.upl)}">${money(p.upl)}</td><td>${when(p.opened_at)}</td></tr>`).join('')}</tbody>`
    : '<tbody><tr><td class="muted">Aucune position copiée pour l\'instant.</td></tr></tbody>';
  $('cpCandidates').innerHTML = st.candidats.length
    ? `<thead><tr><th>#</th><th>Trader</th><th class="num">Jour</th><th class="num">Mois</th><th class="num">Compte</th></tr></thead><tbody>${st.candidats.map((c2, i) => `<tr class="${c2.address === tr?.adresse ? 'current' : ''}"><td>${i + 1}</td><td class="who">${avatar(c2.address, 22)}<a href="${explorer(c2.address)}" target="_blank" rel="noopener">${esc(c2.name || shortAddress(c2.address))}</a></td><td class="num up">${usd(c2.day.pnl)}</td><td class="num ${cls(c2.month.pnl)}">${usd(c2.month.pnl)}</td><td class="num">${nf(c2.accountValue)} $</td></tr>`).join('')}</tbody>`
    : '<tbody><tr><td class="muted">Classement pas encore chargé.</td></tr></tbody>';
  $('cpHistory').innerHTML = st.historique.length
    ? `<thead><tr><th>Trader</th><th>Début</th><th>Fin</th><th class="num">Gains du jour (officiel)</th><th class="num">Résultat de la copie</th><th class="num">Trades</th><th>Raison</th></tr></thead><tbody>${st.historique.map((h) => `<tr><td class="who">${avatar(h.trader, 22)}${esc(shortAddress(h.trader))}</td><td>${when(h.selected_at)}</td><td>${h.ended_at ? when(h.ended_at) : '<b class="up">en cours</b>'}</td><td class="num">${usd(h.stats?.day?.pnl)}</td><td class="num ${cls(h.copy_pnl)}">${money(h.copy_pnl)}</td><td class="num">${h.trades || 0}</td><td class="small">${esc(h.reason_end || h.reason_start)}</td></tr>`).join('')}</tbody>`
    : '<tbody><tr><td class="muted">Pas encore d\'historique.</td></tr></tbody>';
}

export async function loadCopy() {
  try { render(await api()); } catch (e) { render(null, e.message); }
}

export async function loadDashCopy() {
  if (!key()) { renderDash(null, 'Saisissez la clé du robot dans l\'onglet Copie trader pour piloter la copie ici.'); return; }
  try { render(await api()); } catch (e) { renderDash(null, e.message); }
}

async function toggle(ev) {
  const on = !last?.actif;
  const msg = on
    ? 'Démarrer la copie automatique sur votre compte Capital.com ? Les positions du meilleur trader du jour seront copiées automatiquement (compte réel si configuré).'
    : 'Arrêter la copie ? Plus aucun ordre ne sera passé ; les positions déjà copiées restent ouvertes avec leur stop.';
  if (!confirm(msg)) return;
  ev.currentTarget.disabled = true;
  try { await api('POST', { actif: on }); await loadCopy(); } catch (e) { render(null, e.message); }
}

async function search() {
  if (!confirm('Lancer tout de suite une recherche du meilleur trader du jour ? Ses positions seront copiées aussitôt sur votre compte.')) return;
  const b = $('cpSearch'); b.disabled = true; b.textContent = 'Recherche…';
  try { const r = await api('POST', { rechercher: true }); render(r); $('cpCheckOut').innerHTML = passage(r.passage); } catch (e) { $('cpCheckOut').innerHTML = `<span class="down">⚠ ${esc(e.message)}</span>`; }
  finally { b.disabled = false; b.textContent = 'Rechercher maintenant'; }
}

function passage(p) {
  if (!p) return '';
  const acts = (p.actions || []).map((a) => `<li>${esc(a.action)} ${esc(a.marche)} ${esc(a.sens || '')}${a.taille ? ` · taille ${a.taille}` : ''}${a.montant ? ` · ≈ ${nf(a.montant, 2)}` : ''} — ${a.erreur ? `<span class="down">${esc(a.erreur)}</span>` : esc(a.statut || 'ok')}</li>`).join('');
  return `<div>${esc(p.statut)}</div>${p.recherche ? `<div>Trader : <b>${esc(p.recherche.trader)}</b>${p.recherche.reconduit ? ' (reconduit)' : ''}${p.recherche.dernier_trade ? ` · dernier trade il y a ${Math.max(0, Math.round((Date.now() - Date.parse(p.recherche.dernier_trade)) / 60e3))} min` : ''}${p.recherche.inactifs_ecartes ? ` · ${p.recherche.inactifs_ecartes} trader(s) inactif(s) depuis plus de 2 h écarté(s)` : ''}</div>` : ''}${p.positions_trader ? `<div class="muted">Positions copiables du trader : ${esc(p.positions_trader.join(', ') || 'aucune')}</div>` : ''}${acts ? `<ul>${acts}</ul>` : ''}`;
}

async function check() {
  const out = $('cpCheckOut'); const b = $('cpCheck'); b.disabled = true; out.textContent = 'Vérification (jusqu\'à 30 s)…';
  try { const r = await api('POST', { verifier: true }); out.innerHTML = `${passage(r.passage)}<div class="muted">Simulation : aucun ordre envoyé, rien enregistré.</div>`; }
  catch (e) { out.innerHTML = `<span class="down">⚠ ${esc(e.message)}</span>`; }
  finally { b.disabled = false; }
}

// ---------- Podium ----------
const PERIODS = { copied: [['7', '7 jours'], ['30', '30 jours'], ['90', '90 jours'], ['0', 'Tout']], official: Object.entries(WINDOWS) };
let pdSource = 'copied'; let pdPeriod = { copied: '30', official: 'day' };

/** Traders copiés regroupés sur la période : gain moyen par copie (résultat réel de la copie). */
export function copiedPodium(history, days, now = Date.now()) {
  const from = days > 0 ? now - days * 86400e3 : 0;
  const by = new Map();
  for (const h of history || []) {
    if (Date.parse(h.selected_at) < from) continue;
    const t = by.get(h.trader) || { address: h.trader, name: h.trader_name, sessions: 0, total: 0, trades: 0, official: 0 };
    t.sessions += 1; t.total += +h.copy_pnl || 0; t.trades += +h.trades || 0; t.official += +h.stats?.day?.pnl || 0;
    by.set(h.trader, t);
  }
  return [...by.values()].map((t) => ({ ...t, avg: t.total / t.sessions, avgOfficial: t.official / t.sessions }))
    .sort((a, b) => b.avg - a.avg || b.avgOfficial - a.avgOfficial);
}

export async function renderPodium() {
  if (!last) { try { last = await api(); } catch (e) { $('pdNote').innerHTML = `<span class="down">⚠ ${esc(e.message)}</span> — saisissez la clé dans l'onglet Copie trader.`; return; } }
  const periods = PERIODS[pdSource];
  $('pdPeriod').innerHTML = periods.map(([k, v]) => `<button data-p="${k}" class="${String(pdPeriod[pdSource]) === k ? 'active' : ''}">${v}</button>`).join('');
  document.querySelectorAll('#pdSource button').forEach((b) => b.classList.toggle('active', b.dataset.src === pdSource));
  let rows; let note;
  if (pdSource === 'copied') {
    rows = copiedPodium(last.historique, +pdPeriod.copied).map((t) => ({ ...t, main: money(t.avg), mainCls: cls(t.avg), sub: `${t.sessions} copie(s) · total ${money(t.total)} · ${t.trades} trade(s)`, extra: `gain officiel moyen du jour ${usd(t.avgOfficial)}` }));
    note = 'Classés par gain moyen de la copie sur votre compte (résultat réel par période de copie), puis par gains officiels du jour au moment du choix.';
  } else {
    const w = pdPeriod.official;
    rows = (last.podium_officiel?.[w] || []).map((t) => ({ address: t.address, name: t.name, main: usd(t[w].pnl), mainCls: 'up', sub: `rendement ${nf(t[w].roi * 100, 1)} % · compte ${nf(t.accountValue)} $`, extra: `mois ${usd(t.month.pnl)} · depuis toujours ${usd(t.allTime.pnl)}` }));
    note = `Classement officiel public de Hyperliquid (${WINDOWS[w].toLowerCase()}), comptes d'au moins 10 000 $, mis à jour le ${when(last.podium_date)}.`;
  }
  $('pdNote').textContent = note;
  const top = rows.slice(0, 3);
  const order = [1, 0, 2].filter((i) => top[i]);
  $('pdPodium').innerHTML = top.length ? order.map((i) => {
    const t = top[i];
    return `<div class="step rank${i + 1}"><div class="medal">${i + 1}</div>${avatar(t.address, i ? 56 : 72)}<a class="addr" href="${explorer(t.address)}" target="_blank" rel="noopener">${esc(t.name || shortAddress(t.address))}</a><div class="gain ${t.mainCls}">${t.main}</div><div class="muted small">${t.sub}</div><div class="muted small">${t.extra}</div><div class="plinth">${['Or', 'Argent', 'Bronze'][i]}</div></div>`;
  }).join('') : '<p class="muted">Aucun trader copié sur cette période pour l\'instant : le podium se remplit au fil des jours de copie.</p>';
  $('pdTable').innerHTML = rows.length > 3 ? `<thead><tr><th>#</th><th>Trader</th><th class="num">Gain</th><th>Détail</th></tr></thead><tbody>${rows.slice(3).map((t, i) => `<tr><td>${i + 4}</td><td class="who">${avatar(t.address, 22)}${esc(t.name || shortAddress(t.address))}</td><td class="num ${t.mainCls}">${t.main}</td><td class="small muted">${t.sub}</td></tr>`).join('')}</tbody>` : '';
}

export function initCopy() {
  $('cpKey').value = key();
  $('cpKeySave').addEventListener('click', () => { setKey($('cpKey').value.trim()); loadCopy(); });
  $('cpToggle').addEventListener('click', toggle);
  $('dbCopyToggle').addEventListener('click', toggle);
  $('cpSearch').addEventListener('click', search);
  $('cpCheck').addEventListener('click', check);
  $('cpRefresh').addEventListener('click', loadCopy);
  $('cpTg').addEventListener('click', async () => {
    try { await api('POST', { testTelegram: true }); $('cpCheckOut').innerHTML = '<span class="up">✅ Message test envoyé sur Telegram.</span>'; }
    catch (e) { $('cpCheckOut').innerHTML = `<span class="down">⚠ ${esc(e.message)}</span>`; }
  });
  $('pdSource').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { pdSource = b.dataset.src; renderPodium(); } });
  $('pdPeriod').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { pdPeriod[pdSource] = b.dataset.p; renderPodium(); } });
}
