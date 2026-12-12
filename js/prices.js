// Единая база для графика цен, сравнения магазинов и оценки рецепта.
(() => {
  function measure(qty, unit) {
    const n = U.qtyVal(qty), u = U.normUnit(String(unit || '').trim());
    if (!u || !Number.isFinite(n) || n <= 0) return null;
    if (u === 'г' || u === 'мл') return { n: n / 1000, unit: u === 'г' ? 'кг' : 'л' };
    return { n, unit: u };
  }
  const key = (name, unit) => JSON.stringify([U.norm(name), unit]);
  const canPack = unit => ['шт', 'уп.', 'банка', 'бутылка', 'коробка', 'контейнер'].includes(U.normUnit(unit));
  function history(rows, priceOf) {
    const groups = new Map();
    for (const s of rows) {
      if (s.status !== 'bought' || s.lump || !s.bought_on || !U.norm(s.name)) continue;
      const price = priceOf(s), q = measure(s.qty, s.unit);
      if (!price || !q) continue;
      const pack = measure(s.packQty, s.packUnit);
      if (canPack(q.unit) && pack && ['кг','л','шт'].includes(pack.unit)) {
        q.n *= pack.n;
        q.unit = pack.unit;
      }
      const id = key(s.name, q.unit);
      if (!groups.has(id)) groups.set(id, { name: s.name, unit: q.unit, rows: [] });
      groups.get(id).rows.push({ day: s.bought_on, time: s.created_at || '', shop: String(s.shop || '').trim(),
        amount: q.n, paid: price, rate: price / q.n });
    }
    for (const group of groups.values()) {
      group.rows.sort((a,b) => b.day.localeCompare(a.day) || b.time.localeCompare(a.time));
    }
    return groups;
  }
  function shops(group) {
    const seen = new Map();
    for (const row of group.rows) {
      const shop = row.shop.toLowerCase().replace(/\s+/g, ' ');
      if (shop && !seen.has(shop)) seen.set(shop, row);
    }
    return [...seen.values()].sort((a,b) => a.rate - b.rate);
  }
  function estimate(ingredients, groups) {
    const lines = ingredients.map(i => {
      const q = measure(i.qty, i.unit);
      const group = q && (groups.get(key(i.name, q.unit)) || (i.key && groups.get(key(i.key, q.unit))));
      const row = group && group.rows[0];
      return { name: i.name || i.key, row, cost: row ? row.rate * q.n : null };
    });
    const priced = lines.filter(i => i.cost !== null);
    return { lines, count: priced.length, total: priced.reduce((sum,i) => sum + i.cost, 0) };
  }
  function compare(rows, month, today, priceOf, category) {
    const previous = U.addMonths(month + '-01', -1).slice(0,7);
    const current = month === today.slice(0,7);
    const end = m => Number(U.addDays(U.addMonths(m + '-01', 1), -1).slice(-2));
    const days = current ? Math.min(+today.slice(-2), end(previous)) : 31;
    const cats = new Map(), totals = [0,0], missing = [0,0];
    for (const s of rows) {
      const ix = [month, previous].indexOf(s.bought_on.slice(0,7));
      if (ix < 0 || +s.bought_on.slice(-2) > days) continue;
      const value = priceOf(s);
      if (!value) { missing[ix]++; continue; }
      const c = category(s);
      if (!cats.has(c)) cats.set(c, [0,0]);
      cats.get(c)[ix] += value;
      totals[ix] += value;
    }
    return { previous, days: current ? days : 0, cats, totals, missing };
  }
  window.Prices = { canPack, history, shops, estimate, compare };
})();
