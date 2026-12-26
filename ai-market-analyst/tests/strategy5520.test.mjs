import { test } from 'node:test';
import assert from 'node:assert/strict';
import { breakout5520, closedDaily, newEvent5520 } from '../js/strategy5520.js';

const DAY = 86400;
const bar = (i, c) => ({ time: i * DAY, open: c, high: c + 1, low: c - 1, close: c });
const series = (closes) => closes.map((c, i) => bar(i, c));

test('pas assez d\'historique : null', () => {
  assert.equal(breakout5520(series(Array(55).fill(100))), null);
});

test('entrée sur cassure du plus haut 55 jours, sortie sous le plus bas 20 jours', () => {
  const closes = [...Array(60).fill(100), 105, 106, 107, ...Array(5).fill(106), 90];
  const st = breakout5520(series(closes));
  assert.equal(st.events.length, 2);
  assert.equal(st.events[0].type, 'entry');
  assert.equal(st.events[0].time, 60 * DAY);
  assert.equal(st.events[0].level, 101); // plus haut des 55 jours précédents
  assert.equal(st.events[1].type, 'exit');
  assert.ok(st.events[1].pnlPct < 0);
  assert.equal(st.pos, false);
});

test('reste investi et donne le niveau de sortie', () => {
  const closes = [...Array(60).fill(100), 105, 110, 115];
  const st = breakout5520(series(closes));
  assert.equal(st.pos, true);
  assert.equal(st.entryPrice, 105);
  assert.equal(st.nextExit, 99); // plus bas des 20 derniers jours terminés
  assert.equal(st.nextEntry, 116);
});

test('jamais de vente : une cassure à la baisse sans position ne fait rien', () => {
  const st = breakout5520(series([...Array(60).fill(100), 80, 70]));
  assert.equal(st.events.length, 0);
  assert.equal(st.pos, false);
});

test('ignore la bougie du jour en cours', () => {
  const c = series([100, 101, 102]);
  assert.equal(closedDaily(c, 2 * DAY + 3600).length, 2);
  assert.equal(closedDaily(c, 3 * DAY).length, 3);
});

test('notification seulement sur un nouvel événement', () => {
  const base = [...Array(60).fill(100)];
  const before = breakout5520(series(base));
  const after = breakout5520(series([...base, 105]));
  assert.equal(newEvent5520(undefined, after), null);
  assert.equal(newEvent5520({}, after), null); // premier passage : on mémorise seulement
  assert.equal(newEvent5520({ pos: before.pos, lastTime: before.lastTime }, before), null);
  const ev = newEvent5520({ pos: before.pos, lastTime: before.lastTime }, after);
  assert.equal(ev.type, 'entry');
  assert.equal(ev.price, 105);
  assert.equal(newEvent5520({ pos: after.pos, lastTime: after.lastTime }, after), null);
});

test('robot : taille selon l\'exposition, sans levier par défaut', async () => {
  const { exposureSize } = await import('../js/strategy5520.js');
  assert.deepEqual(exposureSize({ balance: 10000, exposurePct: 100, price: 4000, step: 0.01 }).size, 2.5);
  assert.equal(exposureSize({ balance: 1000, exposurePct: 100, price: 4000, step: 0.01, min: 0.5 }).size, 0);
  assert.equal(exposureSize({ balance: 10000, exposurePct: 100, price: 4000, quoteToAccount: 0.5, step: 0.1 }).size, 5);
});

test('robot : décision ouvrir / fermer / remonter le stop', async () => {
  const { decide5520, protectiveStop } = await import('../js/strategy5520.js');
  const inv = breakout5520(series([...Array(60).fill(100), 105, 110, 115]));
  const out = breakout5520(series([...Array(60).fill(100)]));
  assert.equal(decide5520(inv, null).action, 'open');
  assert.equal(decide5520(inv, null).stop, protectiveStop(inv));
  assert.equal(decide5520(out, { dealId: 'd' }).action, 'close');
  assert.equal(decide5520(out, null).action, 'wait');
  assert.equal(decide5520(inv, { dealId: 'd', stopLevel: 50 }).action, 'trail');
  assert.equal(decide5520(inv, { dealId: 'd', stopLevel: 200 }).action, 'hold'); // le stop ne descend jamais
  assert.equal(decide5520(null, null).action, 'wait');
});

test('robot : événement frais seulement dans l\'heure qui suit la clôture', async () => {
  const { freshEvent } = await import('../js/strategy5520.js');
  const st = breakout5520(series([...Array(60).fill(100), 105]));
  const close = st.lastTime + DAY;
  assert.equal(freshEvent(st, close + 120).type, 'entry');
  assert.equal(freshEvent(st, close + 4000), null);
  assert.equal(freshEvent(breakout5520(series([...Array(60).fill(100), 105, 106])), close + DAY + 60), null);
});
