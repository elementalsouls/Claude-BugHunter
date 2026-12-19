// Journal de performance : résultats réels du compte Capital.com, à partir de
// l'historique des transactions (gains et pertes réalisés, frais de nuit, commissions).

const COST = /SWAP|FINANCING|OVERNIGHT|COMMISSION|FEE|CHARGE/;
const IGNORE = /DEPOSIT|WITHDRAW|TRANSFER|BONUS|ADJUST/;

export function buildJournal(transactions) {
  const by = new Map();
  let realized = 0;
  let costs = 0;
  const daily = new Map();
  const trades = [];
  for (const t of transactions) {
    if (!t.amount || IGNORE.test(t.type)) continue;
    const isCost = COST.test(t.type);
    const isTrade = /TRADE|POSITION|CLOSE|DEAL/.test(t.type) && !isCost;
    if (!isCost && !isTrade) continue;
    const name = t.name || '—';
    if (!by.has(name)) by.set(name, { name, trades: 0, wins: 0, pnl: 0, costs: 0 });
    const r = by.get(name);
    if (isCost) {
      r.costs += t.amount;
      costs += t.amount;
    } else {
      r.trades++;
      if (t.amount > 0) r.wins++;
      r.pnl += t.amount;
      realized += t.amount;
      trades.push(t);
    }
    const day = new Date(t.time).toISOString().slice(0, 10);
    daily.set(day, (daily.get(day) || 0) + t.amount);
  }
  let cum = 0;
  const curve = [...daily.entries()].sort().map(([day, v]) => ({ day, v: (cum += v) }));
  const markets = [...by.values()].map((m) => ({ ...m, net: m.pnl + m.costs })).sort((a, b) => b.net - a.net);
  const n = trades.length;
  return {
    trades: n,
    winRate: n ? trades.filter((t) => t.amount > 0).length / n : 0,
    realized,
    costs,
    net: realized + costs,
    best: trades.reduce((m, t) => Math.max(m, t.amount), 0),
    worst: trades.reduce((m, t) => Math.min(m, t.amount), 0),
    currency: transactions.find((t) => t.currency)?.currency || '',
    markets,
    curve,
  };
}
