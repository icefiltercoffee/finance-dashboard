/* Miles score (Joseph, 13 Dec 2026): miles earned, against what the best of the person's own cards would have earned.
   One file for both readers: the page loads it, and the statement-upload skill runs it with node.
   rows()  turns purchases into totals by category, type of shop and earning rates. No single purchase, shop, date or card number is kept.
   ladyCats() says which Lady's category each purchase earns the bonus in, as the bank reads the shop.
   score() compares one month's rows across all the cards, sharing each card's monthly bonus cap. */
(function (root) {
  "use strict";
  const CARDS = { uobLadys: "uob-ladys", citiRewards: "citi-rewards", hsbcRevolution: "hsbc-revolution", krisflyerUob: "krisflyer-uob", trustFreedom: "trust-freedom", dbsWomansWorld: "dbs-womans-world", dbsAltitude: "dbs-altitude" };
  const FIVE = new Set(["uobLadys", "krisflyerUob", "trustFreedom", "dbsWomansWorld", "dbsAltitude"]);          // miles come in whole $5 blocks, the others in $1
  const LADY = ["dining", "fashion", "transport", "travel", "entertainment"];  // the same order as the page's Lady's list
  const LADY_RATE = 4, BIG = 250, SINGLES = 5;                                  // a total this large that was one purchase cannot be split over two cards
  const r2 = n => Math.round(n * 100) / 100;

  /** lines: [{name, amount, cat, abroad}] of one card and month. Null for a card that earns no miles. */
  function rows(engine, profile, used, lines) {
    if (!CARDS[used]) return null;
    const set = lady => profile.personalise(engine.cards, engine.bonusRows, { ...profile.defaults(), kfAnnualMet: true, citiNetwork: "Mastercard", ladyCategory: lady });
    const plain = set(null), ladies = LADY.map(set), out = new Map();
    const rate = (who, id, tags) => {
      const card = who.cards.find(c => c.slug === CARDS[id]);
      const got = card && engine.rank({ cards: [card], bonusRows: who.rows, redemptionNotes: engine.redemptionNotes, spendRows: [] }, tags, 100, "2026-12", 1)[0];
      return got ? { mpd: got.mpd || 0, capped: !!(got.is_bonus && got.cap_group && got.cap_amount), base: Math.min(got.mpd || 0, card.base_earn_rate) } : { mpd: 0, capped: false, base: 0 };
    };
    for (const l of lines) {
      const cents = Math.round(l.amount * 100); if (!cents) continue;
      const read = engine.classifyMerchant(l.name), tags = l.abroad ? { ...read.tags, foreign: true } : read.tags;
      const r = {};
      for (const id of Object.keys(CARDS)) { const x = rate(plain, id, tags); r[id] = x.capped ? [x.mpd, x.base] : [x.mpd]; }
      const lady = r.uobLadys[0] ? LADY.map((_, i) => rate(ladies[i], "uobLadys", tags).capped || (!i && l.cat === "Food & Drinks") ? i : "").join("") : "";
      const whole = n => Math.sign(cents) * Math.floor(Math.abs(cents) / (n * 100)) * n;
      const type = read.category || "", mcc = read.mcc || 0, away = l.abroad ? 1 : 0, key = JSON.stringify([l.cat, type, mcc, away, r, lady]);      // type, mcc and away let a new card be scored later without the statement
      const g = out.get(key) || { c: l.cat, n: 0, s: 0, f: 0, w: 0, r, ...(lady ? { l: lady } : {}), ...(type ? { t: type } : {}), ...(mcc ? { m: mcc } : {}), ...(away ? { a: 1 } : {}) };
      g.n++; g.s = r2(g.s + cents / 100); g.f += whole(5); g.w += whole(1); out.set(key, g);
    }
    return [...out.values()];
  }

  /** For each line, the budget name of the Lady's category it earns the bonus in, or "Other". A cafe overseas is still dining. */
  function ladyCats(engine, profile, lines) {
    const names = ["Food & Drinks", "Shopping", "Transport", "Travel", "Miscellaneous"];
    return lines.map(l => { if (l.cat === names[0]) return names[0];
      const g = rows(engine, profile, "uobLadys", [{ ...l, amount: Math.abs(l.amount) || 1 }])[0]; return g && g.l ? names[+g.l[0]] : "Other"; });
  }

  /** gain[i][j] a dollar, have[i] dollars, room[j] dollars: the split that earns the most. Small sizes only. */
  function share(gain, have, room) {
    const n = have.length, m = room.length, x = have.map(() => Array(m).fill(0)), left = have.slice(), free = room.slice();
    for (let turn = 0; turn < 400; turn++) {
      // best way to place one more dollar, moving earlier ones if that helps
      const best = Array(m).fill(-Infinity), from = Array(m).fill(null);
      for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) if (left[i] > 1e-6 && gain[i][j] > best[j]) { best[j] = gain[i][j]; from[j] = { i, j: -1 }; }
      for (let k = 0; k < m; k++) for (let a = 0; a < m; a++) for (let b = 0; b < m; b++) if (a !== b && best[a] > -Infinity)
        for (let i = 0; i < n; i++) if (x[i][a] > 1e-6 && best[a] - gain[i][a] + gain[i][b] > best[b] + 1e-9) { best[b] = best[a] - gain[i][a] + gain[i][b]; from[b] = { i, j: a }; }
      let end = -1; for (let j = 0; j < m; j++) if (free[j] > 1e-6 && best[j] > 1e-9 && (end < 0 || best[j] > best[end])) end = j;
      if (end < 0) break;
      const path = []; for (let j = end, hops = 0; j >= 0 && hops <= m; hops++) { path.push({ ...from[j], to: j }); j = from[j].j; }
      let amount = free[end]; for (const p of path) amount = Math.min(amount, p.j < 0 ? left[p.i] : x[p.i][p.j]);
      for (const p of path) { x[p.i][p.to] += amount; if (p.j < 0) left[p.i] -= amount; else x[p.i][p.j] -= amount; }
      free[end] -= amount;
    }
    return x;
  }

  /** items: [{card, rows}] of one month. own: the cards the person holds. caps: {card: dollars}. lady: index of the Lady's bonus category, or null. */
  function score(items, own, caps, lady) {
    const list = [];
    for (const { card, rows } of items) for (const g of rows) if (g.s > 0 && own.includes(card)) list.push({ ...g, card, one: g.n === 1 && g.s >= BIG });
    for (const { card, rows } of items) for (const g of rows) if (g.s < 0) {      // a refund comes off what was bought
      const t = list.filter(x => x.card === card && x.c === g.c).sort((a, b) => b.s - a.s)[0];
      if (t) { const keep = Math.max(0, (t.s + g.s) / t.s); t.s *= keep; t.f *= keep; t.w *= keep; }
    }
    const buys = list.filter(g => g.s > 0.005); if (!buys.length) return null;
    const rate = (g, id) => {                                                     // [top, rest] miles a dollar; rest only when the top is capped
      let [top, rest] = g.r[id] || [0]; if (id === "uobLadys" && lady != null && (g.l || "").includes(lady)) { rest = top; top = LADY_RATE; }
      const part = (FIVE.has(id) ? g.f : g.w) / g.s; return [top * part, rest == null ? null : rest * part];
    };
    const capped = own.filter(id => caps[id] != null), rates = buys.map(g => Object.fromEntries(own.map(id => [id, rate(g, id)])));
    const flat = rates.map(r => Math.max(0, ...own.map(id => r[id][1] == null ? r[id][0] : r[id][1])));        // the best card without using a cap
    const gain = rates.map((r, i) => capped.map(id => r[id][1] == null ? 0 : Math.max(0, r[id][0] - flat[i])));

    // what was earned
    const room = { ...caps }, earned = buys.map(() => 0), split = buys.map(g => [g.s, 0]);      // split: dollars at the top rate, dollars past the cap
    buys.map((g, i) => i).sort((a, b) => rates[b][buys[b].card][0] - rates[a][buys[a].card][0]).forEach(i => {
      const g = buys[i], [top, rest] = rates[i][g.card];
      if (rest == null) { earned[i] = g.s * top; return; }
      const in_ = Math.min(g.s, room[g.card] ?? Infinity); if (room[g.card] != null) room[g.card] -= in_;
      earned[i] = in_ * top + (g.s - in_) * rest; split[i] = [in_, g.s - in_];
    });

    // the most it could have been: try every card for the few large purchases, and share out the rest
    const big = buys.map((g, i) => i).filter(i => buys[i].one).sort((a, b) => buys[b].s - buys[a].s).slice(0, SINGLES), small = buys.map((g, i) => i).filter(i => !big.includes(i));
    let top = 0;
    const tryAll = (n, left, sum) => {
      if (n < big.length) {
        const i = big[n]; for (const id of own) { const [a, b] = rates[i][id], in_ = b == null ? buys[i].s : Math.min(buys[i].s, left[id] ?? Infinity), miles = in_ * a + (buys[i].s - in_) * (b || 0);
          tryAll(n + 1, b == null || left[id] == null ? left : { ...left, [id]: left[id] - in_ }, sum + miles); }
        return;
      }
      const x = share(small.map(i => gain[i]), small.map(i => buys[i].s), capped.map(id => left[id]));
      const miles = small.map((i, a) => buys[i].s * flat[i] + x[a].reduce((t, v, j) => t + v * gain[i][j], 0)), all = sum + miles.reduce((t, v) => t + v, 0);
      top = Math.max(top, all);
    };
    tryAll(0, { ...caps }, 0);

    // each miss on its own: what this spending alone would have gained on another card, with the cap room that was really left
    const miss = {};
    buys.forEach((g, i) => {
      const [at, low] = rates[i][g.card], lots = g.one ? [[g.s, earned[i] / g.s]] : [[split[i][0], at], [split[i][1], low || 0]];
      for (const [dollars, now] of lots) {
        if (dollars < 0.005) continue;
        let best = null;
        for (const id of own) if (id !== g.card) {
          const [a, b] = rates[i][id], in_ = b == null ? dollars : Math.min(dollars, Math.max(0, room[id] ?? Infinity));
          const more = g.one ? in_ * a + (dollars - in_) * (b || 0) - dollars * now : in_ * (a - now);
          if (more > 0 && (!best || more > best.more)) best = { id, more, spend: g.one ? dollars : in_ };
        }
        if (!best) continue;
        const k = g.c + "|" + g.card + "|" + best.id, m = miss[k] = miss[k] || { cat: g.c, used: g.card, better: best.id, spend: 0, miles: 0 };
        m.spend += best.spend; m.miles += best.more;
      }
    });
    const got = earned.reduce((t, v) => t + v, 0);
    return { earned: Math.round(got), best: Math.round(top), pct: top ? Math.min(100, Math.round(got / top * 100)) : null,
      spend: r2(buys.reduce((t, g) => t + g.s, 0)), cards: [...new Set(buys.map(g => g.card))],
      misses: Object.values(miss).filter(m => m.miles >= 10).sort((a, b) => b.miles - a.miles).map(m => ({ ...m, spend: r2(m.spend), miles: Math.round(m.miles) })) };
  }

  const api = { CARDS, LADY, rows, ladyCats, score };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.MilesScore = api;
})(typeof window === "undefined" ? globalThis : window);
