/* Miles score (Joseph, 13 Dec 2026): miles earned, against what the best of the person's own cards would have earned.
   One file for both readers: the page loads it, and the statement-upload skill runs it with node.
   rows()  turns purchases into totals by category, type of shop and earning rates. No single purchase, shop, date or card number is kept.
   ladyCats() says which Lady's category each purchase earns the bonus in, as the bank reads the shop.
   windows() says how much of each cap a month used, by the bank's own cap month.
   score() compares one month's rows across all the cards and gives every lost mile a cause. */
(function (root) {
  "use strict";
  const CARDS = { uobLadys: "uob-ladys", citiRewards: "citi-rewards", hsbcRevolution: "hsbc-revolution", krisflyerUob: "krisflyer-uob", trustFreedom: "trust-freedom", dbsWomansWorld: "dbs-womans-world", dbsAltitude: "dbs-altitude" };
  const LADY = ["dining", "fashion", "transport", "travel", "entertainment"];  // the same order as the page's Lady's list
  const LADY_RATE = 4, BIG = 250;                                               // a total this large that was one purchase cannot be split over two cards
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

  /** Miles a dollar really pays, after each bank's rounding (checked in the banks' terms, 20 Dec 2026).
   *  Trust and KrisFlyer UOB: whole S$5 blocks, per purchase. UOB Lady's and DBS Woman's World: only the 0.4 base is in S$5 blocks.
   *  Citi: whole dollars, per purchase. HSBC rounds the month's total and DBS Altitude the points, so nothing worth counting is lost. */
  const BLOCKS = new Set(["trustFreedom", "krisflyerUob"]), BASE_BLOCKS = new Set(["uobLadys", "dbsWomansWorld"]), BASE = 0.4;
  const paid = (g, id, mpd) => BLOCKS.has(id) ? mpd * g.f / g.s : BASE_BLOCKS.has(id) ? Math.min(mpd, BASE) * g.f / g.s + Math.max(0, mpd - BASE) : id === "citiRewards" ? mpd * g.w / g.s : mpd;

  const nextMonth = k => { const y = +k.slice(0, 4), m = +k.slice(5); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`; };
  /** {card: {used, next}}: dollars that counted towards each cap in month k and the one after, by the bank's own cap month. Cards with nothing saved are left out. */
  function windows(parts, lady, k) {
    const out = {}, what = ["Food & Drinks", "Shopping", "Transport", "Travel", "Miscellaneous"][lady];
    for (const p of parts) for (const [at, m] of [["used", k], ["next", nextMonth(k)]]) if (p.cap && p.cap[m]) {
      const w = out[p.card] = out[p.card] || {}; w[at] = r2((w[at] || 0) + ((p.card === "uobLadys" ? p.cap[m][what] : p.cap[m].Bonus) || 0));
    }
    return out;
  }

  /** The cards to compare in month k. Joseph's five, plus any other from its first saved statement on (Kimmee's DBS Woman's World), so earlier months are not
   *  marked down for a card he did not have. Melissa's are the ones with a statement. parts: [{card, month}] */
  const HIS = ["uobLadys", "citiRewards", "hsbcRevolution", "krisflyerUob", "trustFreedom"];
  const owned = (parts, his, k) => Object.keys(CARDS).filter(id => his && HIS.includes(id) || parts.some(p => p.card === id && (!his || p.month <= k)));

  /** items: [{card, rows}] of one month. own: the cards the person holds. caps: {card: dollars}. lady: index of the Lady's bonus category, or null. win: windows().
   *  earned + every miss = best, so each lost mile has a cause: "cap" (paid after the cap was full), "card" (another own card pays more).
   Miles lost only to S$5 blocks or cents are never a miss and never lower the score (Joseph, 20 Dec 2026).
   *  Misses are found one at a time, the most miles first, using only the cap room that was really left, so best never promises more than was possible. */
  function score(items, own, caps, lady, win) {
    const list = [];
    for (const { card, rows } of items) for (const g of rows) if (g.s > 0 && own.includes(card)) list.push({ ...g, card, one: g.n === 1 && g.s >= BIG });
    for (const { card, rows } of items) for (const g of rows) if (g.s < 0) {      // a refund comes off what was bought
      const t = list.filter(x => x.card === card && x.c === g.c).sort((a, b) => b.s - a.s)[0];
      if (t) { const keep = Math.max(0, (t.s + g.s) / t.s); t.s *= keep; t.f *= keep; t.w *= keep; }
    }
    const buys = list.filter(g => g.s > 0.005); if (!buys.length) return null;
    const rate = (g, id) => {                                                     // [top, rest] miles a dollar; rest is null when no cap applies
      const [top, rest] = g.r[id] || [0]; if (id === "uobLadys" && lady != null && (g.l || "").includes(lady)) return [LADY_RATE, top];
      return [top, rest == null || caps[id] == null ? null : rest];
    };

    // what was earned, in lots: dollars at the card's rate, and dollars that went past its cap
    const room = {}, lots = [], misses = {}, by = {};
    for (const id of own) if (caps[id] != null) {
      const mine = buys.filter(g => g.card === id && rate(g, id)[1] != null).sort((a, b) => b.s - a.s), sum = mine.reduce((t, g) => t + g.s, 0), w = win && win[id] || {}, used = w.used ?? sum;
      let over = Math.min(sum, Math.max(0, used - caps[id])); room[id] = Math.max(0, caps[id] - used);
      const wait = Math.max(0, caps[id] - (w.next || 0)); let left = wait;         // room in the next cap month, had the payment waited
      for (const g of mine) {
        const past = Math.min(g.s, over), can = Math.min(past, left); over -= past; left -= can;
        if (g.s - past > 0.005) lots.push({ g, d: g.s - past, mpd: rate(g, id)[0] });
        if (can > 0.005) lots.push({ g, d: can, mpd: rate(g, id)[1], wait: rate(g, id)[0] });
        if (past - can > 0.005) lots.push({ g, d: past - can, mpd: rate(g, id)[1], past: true });
      }
    }
    for (const g of buys) if (rate(g, g.card)[1] == null) lots.push({ g, d: g.s, mpd: rate(g, g.card)[0] });

    const add = (why, l, d, more, better, to) => {
      const k = [why, l.g.c, l.g.card, better || "", l.mpd, to].join("|"), m = misses[k] = misses[k] || { why, cat: l.g.c, used: l.g.card, better: better || null, from: l.mpd, to, n: 0, spend: 0, miles: 0 };
      const share = d / l.g.s; m.n += Math.max(1, Math.round(l.g.n * share)); m.spend += d; m.miles += more; by[l.g.card].lost += more; l.d -= d;
    };
    for (const l of lots) {
      l.now = paid(l.g, l.g.card, l.mpd); const c = by[l.g.card] = by[l.g.card] || { earned: 0, lost: 0 }; c.earned += l.d * l.now;
    }
    for (const l of lots) if (l.wait) add("cap", l, l.d, l.d * (paid(l.g, l.g.card, l.wait) - l.now), null, l.wait);
    for (let turn = 0; turn < 500; turn++) {
      let top = null;
      for (const l of lots) if (l.d > 0.005) for (const id of own) if (id !== l.g.card) {
        const [a, b] = rate(l.g, id), fits = b == null ? l.d : Math.min(l.d, room[id]); if (fits <= 0.005 || !l.past && a <= l.mpd + 1e-6) continue;
        const whole = l.g.one && !l.past, d = whole ? l.d : fits, each = (fits * paid(l.g, id, a) + (d - fits) * paid(l.g, id, b || 0)) / d - l.now;
        if (each > 1e-6 && (!top || each > top.each + 1e-9)) top = { l, id, each, d, fits, a, capped: b != null };
      }
      if (!top) break;
      if (top.capped) room[top.id] -= top.fits;
      add(top.l.past ? "cap" : "card", top.l, top.d, top.d * top.each, top.id, top.a);
    }

    const got = Object.values(by).reduce((t, c) => t + c.earned, 0), lost = Object.values(by).reduce((t, c) => t + c.lost, 0), pct = (a, b) => a + b > 0.5 ? Math.min(b >= 1 ? 99 : 100, Math.round(a / (a + b) * 100)) : null;
    const all = Object.values(misses).filter(m => m.miles > 0.5).sort((a, b) => b.miles - a.miles).map(m => ({ ...m, spend: r2(m.spend), miles: Math.round(m.miles) }));
    const causes = { cap: 0, card: 0 }; for (const m of Object.values(misses)) causes[m.why] += m.miles; for (const k in causes) causes[k] = Math.round(causes[k]);
    return { earned: Math.round(got), best: Math.round(got + lost), pct: pct(got, lost), spend: r2(buys.reduce((t, g) => t + g.s, 0)), cards: [...new Set(buys.map(g => g.card))], causes, misses: all,
      by: Object.fromEntries(Object.entries(by).map(([id, c]) => [id, { earned: Math.round(c.earned), best: Math.round(c.earned + c.lost), pct: pct(c.earned, c.lost) }])) };
  }

  const api = { CARDS, LADY, rows, ladyCats, windows, owned, score };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.MilesScore = api;
})(typeof window === "undefined" ? globalThis : window);
