// node --test test/    Invented figures only.
const test = require("node:test"), assert = require("node:assert"), S = require("../assets/miles-score.js");
const row = (s, o = {}) => ({ c: "Wedding", n: 1, s, f: Math.floor(s / 5) * 5, w: Math.floor(s), r: { dbsWomansWorld: [4, .4], dbsAltitude: [1.3] }, ...o });
const her = ["dbsWomansWorld", "dbsAltitude"], caps = { dbsWomansWorld: 1000 }, adds = g => assert.ok(Math.abs(g.earned + g.causes.cap + g.causes.card + g.causes.round - g.best) <= 2, JSON.stringify(g));
const go = (rows, win, own = her, c = caps, card = "dbsWomansWorld") => { const g = S.score([{ card, rows }], own, c, null, win); adds(g); return g; };

test("two S$1,000 payments in one cap month: the second should have waited", () => {
  const g = go([row(1000), row(1000)], { dbsWomansWorld: { used: 2000, next: 0 } });
  assert.deepEqual([g.earned, g.best, g.pct, g.causes.cap], [4400, 8000, 55, 3600]);
  assert.deepEqual([g.misses[0].why, g.misses[0].better, g.misses[0].from, g.misses[0].to, g.misses[0].spend], ["cap", null, .4, 4, 1000]);
  assert.equal(g.by.dbsWomansWorld.pct, 55);
});
test("no room next month either: the next best card", () => {
  const g = go([row(1000), row(1000)], { dbsWomansWorld: { used: 2000, next: 1000 } });
  assert.deepEqual([g.misses[0].why, g.misses[0].better, g.causes.cap], ["cap", "dbsAltitude", 900]);
});
test("a full cap, exactly used, scores 100", () => assert.equal(go([row(1000)], { dbsWomansWorld: { used: 1000 } }).pct, 100));
test("without cap figures the purchases themselves are counted", () => assert.equal(go([row(1000), row(1000)]).causes.cap, 3600));
const r = { trustFreedom: [1.3], citiRewards: [4, .4], krisflyerUob: [1.2] };
test("S$5 blocks with no better card", () => {
  const g = go([row(9.99, { r: { trustFreedom: [1.3] } }), row(4, { r: { trustFreedom: [1.3] } })], {}, ["trustFreedom"], {}, "trustFreedom");
  assert.deepEqual([g.causes.card, g.causes.cap, g.misses[0].why, g.misses[0].better, g.misses[0].dust], [0, 0, "round", null, 8.99]);
  assert.equal(g.earned, 7);
});
test("a card that only wins because it has no blocks is a rounding loss", () => {
  const g = go([row(4, { n: 1, r: { trustFreedom: [1.3], hsbcRevolution: [1.3] } }), row(24, { r: { trustFreedom: [1.3], hsbcRevolution: [1.3] } })], {}, ["trustFreedom", "hsbcRevolution"], {}, "trustFreedom");
  assert.equal(g.causes.card, 0); assert.ok(g.causes.round > 0);
});
test("wrong card, limited by the room really left on the better one", () => {
  const g = go([row(200, { n: 10, r })], { citiRewards: { used: 900 } }, ["trustFreedom", "citiRewards", "krisflyerUob"], { citiRewards: 1000 }, "trustFreedom");
  assert.deepEqual([g.misses[0].why, g.misses[0].better, g.misses[0].spend, g.causes.card], ["card", "citiRewards", 100, 270]);
});
test("one large purchase is never split over two cards", () => {
  const g = go([row(1500, { r })], { citiRewards: { used: 900 } }, ["trustFreedom", "citiRewards"], { citiRewards: 1000 }, "trustFreedom");
  assert.equal(g.best, g.earned);
});
test("Woman's World loses only the base on small purchases, Altitude nothing", () => {
  assert.equal(go([row(4)]).earned, 14);
  assert.equal(go([row(4, { r: { dbsAltitude: [1.3] } })], {}, ["dbsAltitude"], {}, "dbsAltitude").pct, 100);
});
test("cap months: Lady's reads its chosen category, the year turns over", () => {
  const w = S.windows([{ card: "uobLadys", cap: { "2026-12": { "Food & Drinks": 700, Travel: 50 }, "2027-01": { "Food & Drinks": 20 } } }, { card: "citiRewards", cap: { "2026-12": { Bonus: 5, Other: 9 } } }, { card: "mari" }], 0, "2026-12");
  assert.deepEqual(w, { uobLadys: { used: 700, next: 20 }, citiRewards: { used: 5 } });
});
test("a refund comes off, and nothing left means no score", () => assert.equal(S.score([{ card: "dbsAltitude", rows: [row(50), row(-50, { n: 1 })] }], her, caps, null), null));
