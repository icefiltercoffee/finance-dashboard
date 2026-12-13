/**
 * Finance Intern — shared dashboard state.
 *
 * Stores the numbers Joseph and Melissa type into the dashboard (the balance
 * fields and any edited goal amounts) so they survive a refresh and follow you
 * to any device behind the same PIN.
 *
 * This route sits behind functions/_middleware.js, which runs first and 401s
 * every unauthenticated request. By the time onRequest here is reached the
 * caller already holds a valid session cookie, so there is no separate auth
 * check — but there is also no per-user identity: anyone with the PIN reads and
 * writes the same record. That is the intent (it is a household dashboard), and
 * it is why the PIN is the only thing protecting it.
 *
 *   GET   /api/state   -> {values, goalAmt, updatedAt}
 *   PATCH /api/state   -> merge {set:{k:v}, unset:[k]} into the record
 *
 * PATCH rather than whole-document PUT is deliberate: two devices editing
 * different fields both survive. A whole-document write from a stale tab would
 * silently revert whatever the other device had just entered.
 *
 * Binding: FINANCE_STATE (KV), declared in wrangler.toml. If it is missing the
 * route says so plainly instead of pretending to save — the client then falls
 * back to this-device-only storage and tells the user which mode it is in.
 */

const KEY = "dashboard-state-v1";
const MAX_FIELDS = 60;
const MAX_BODY_BYTES = 64 * 1024;
const KEY_RE = /^[A-Za-z0-9_]{1,48}$/;
const SCOPE_RE = /^(joseph|melissa)$/;
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const MAX_IMPORT_MONTHS = 48;
const MAX_CATS = 24;
const MAX_PARTS = 24;
const MAX_EXTRA = 60;
const PART_RE = /^([a-f0-9]{64}|earlier)$/;
const MAX_MERCHANT_RULES = 240;
const CAT_RE = /^[A-Za-z0-9 &'()\-\/]{1,40}$/;

const json = (obj, status) => new Response(JSON.stringify(obj), {
  status: status || 200,
  headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
});

const empty = () => ({ values: {}, goalAmt: {}, imports: {}, extra: {}, merchantRules: [], updatedAt: null });

function sanitiseMerchantRule(rule) {
  if (!rule || typeof rule !== "object") return null;
  const merchant = typeof rule.merchant === "string" ? rule.merchant.trim().slice(0, 80) : "";
  const category = typeof rule.category === "string" && CAT_RE.test(rule.category) ? rule.category : "";
  if (!merchant || !category) return null;
  const keywords = Array.isArray(rule.keywords) ? rule.keywords
    .filter(k => typeof k === "string" && /^[A-Z0-9 &.'-]{2,40}$/i.test(k))
    .map(k => k.trim().toUpperCase()).slice(0, 8) : [];
  const correctionCount = Math.max(1, Math.min(9999, Math.round(Number(rule.correctionCount) || 1)));
  return { merchant: merchant.toUpperCase(), keywords, category, correctionCount,
    ...(SCOPE_RE.test(rule.scope || "") ? { scope: rule.scope } : {}),       // whose tab taught it
    lastCorrectedAt: typeof rule.lastCorrectedAt === "string" && rule.lastCorrectedAt.length <= 32
      ? rule.lastCorrectedAt : new Date().toISOString() };
}

async function read(kv) {
  const raw = await kv.get(KEY);
  if (!raw) return empty();
  try {
    const p = JSON.parse(raw);
    return {
      values:   p && typeof p.values   === "object" && p.values   ? p.values   : {},
      goalAmt:  p && typeof p.goalAmt  === "object" && p.goalAmt  ? p.goalAmt  : {},
      imports:  p && typeof p.imports  === "object" && p.imports  ? p.imports  : {},
      extra:    p && typeof p.extra    === "object" && p.extra    ? p.extra    : {},
      merchantRules: Array.isArray(p?.merchantRules) ? p.merchantRules.map(sanitiseMerchantRule).filter(Boolean).slice(0, MAX_MERCHANT_RULES) : [],
      updatedAt: p ? p.updatedAt || null : null
    };
  } catch {
    return empty();                    // corrupt record: start clean, never throw
  }
}

/** {month: {what: amount}}: spending that counts towards a card's bonus cap. Months and totals only. */
function sanitiseCap(src) {
  if (!src || typeof src !== "object") return null;
  const out = {};
  for (const [month, cells] of Object.entries(src).slice(0, 4)) {
    if (!MONTH_RE.test(month) || !cells || typeof cells !== "object") continue;
    const clean = {};
    for (const [k, v] of Object.entries(cells).slice(0, MAX_CATS))
      if (CAT_RE.test(k) && Number.isFinite(Number(v)) && Math.abs(Number(v)) <= 1e7) clean[k] = Number(v);
    if (Object.keys(clean).length) out[month] = clean;
  }
  return Object.keys(out).length ? out : null;
}

/** Totals by category, type of shop and what each card earns, for the miles score. No single purchase, shop, date or card number. */
function sanitiseMiles(src) {
  if (!Array.isArray(src)) return null;
  const n = v => Number.isFinite(Number(v)) && Math.abs(Number(v)) <= 1e7 ? Number(v) : 0, out = [];
  for (const g of src.slice(0, 80)) {
    if (!g || typeof g !== "object" || !CAT_RE.test(g.c || "") || !g.r || typeof g.r !== "object") continue;
    const r = {};
    for (const [id, v] of Object.entries(g.r).slice(0, 12))
      if (/^[A-Za-z0-9]{1,24}$/.test(id) && Array.isArray(v)) r[id] = v.slice(0, 2).map(x => Math.min(20, Math.max(0, n(x))));
    out.push({ c: g.c, s: n(g.s), f: n(g.f), w: n(g.w), r, ...(/^[0-4]{1,5}$/.test(g.l || "") ? { l: g.l } : {}), n: Math.max(0, Math.round(n(g.n))),
      ...(/^[a-z_]{1,24}$/.test(g.t || "") ? { t: g.t } : {}), ...(Number.isInteger(g.m) && g.m > 0 && g.m < 10000 ? { m: g.m } : {}), ...(g.a === 1 ? { a: 1 } : {}) });
  }
  return out.length ? out : null;
}

/* An imported statement month. Deliberately narrow: a month, a total, a count
   and category totals. Merchant lines, card numbers, filenames and any other
   statement text are rejected here as well as never being sent — the schema is
   the second line of defence behind the client. */
function sanitiseImport(rec) {
  if (!rec || typeof rec !== "object") return null;
  if (rec.parts && typeof rec.parts === "object") {      // a whole month, one part per statement
    const parts = {};
    for (const [id, part] of Object.entries(rec.parts).slice(0, MAX_PARTS)) {
      const clean = PART_RE.test(id) ? sanitiseImport({ ...part, parts: undefined }) : null;
      if (clean) parts[id] = clean;
    }
    return foldParts(parts);
  }
  const total = Number(rec.total);
  const count = Number(rec.count);
  if (!Number.isFinite(total) || Math.abs(total) > 1e7) return null;      // below zero: more refunds than spending
  const cats = {};
  const src = rec.cats && typeof rec.cats === "object" ? rec.cats : {};
  for (const [k, v] of Object.entries(src)) {
    if (!CAT_RE.test(k)) continue;
    const n = Number(v);
    if (!Number.isFinite(n)) continue;
    cats[k] = n;
    if (Object.keys(cats).length >= MAX_CATS) break;
  }
  const cap = sanitiseCap(rec.cap), miles = sanitiseMiles(rec.miles);
  return {
    total,
    count: Number.isFinite(count) && count >= 0 ? Math.round(count) : 0,
    cats,
    card: typeof rec.card === "string" && /^[A-Za-z0-9]{1,24}$/.test(rec.card) ? rec.card : null,
    ...(/^\d{4}-(0[1-9]|1[0-2])-\d\d$/.test(rec.on || "") ? { on: rec.on } : {}),       // the statement's date
    ...(cap ? { cap } : {}),
    ...(miles ? { miles } : {}),
    ...(typeof rec.back === "number" && Math.abs(rec.back) <= 1e5 ? { back: rec.back } : {}),       // cashback paid
    ...(rec.src === "folder" ? { src: "folder" } : {}),       // read by Steven, not on the page
    statementId: typeof rec.statementId === "string" && /^[a-f0-9]{64}$/.test(rec.statementId) ? rec.statementId : null,
    at: typeof rec.at === "string" && rec.at.length <= 32 ? rec.at : new Date().toISOString()
  };
}

const cents = n => Math.round(n * 100) / 100;

/** A month can hold several statements (one per card, or two that each cover part of it).
 *  The month's total, count and categories are always the sum of its parts. */
function foldParts(parts) {
  const out = { total: 0, count: 0, cats: {}, parts, at: null };
  for (const p of Object.values(parts)) {
    out.total = cents(out.total + p.total);
    out.count += p.count;
    for (const [c, v] of Object.entries(p.cats)) out.cats[c] = cents((out.cats[c] || 0) + v);
    if (!out.at || p.at > out.at) out.at = p.at;
  }
  return Object.keys(parts).length ? out : null;
}
/** Months saved before parts existed become a month with one part. */
const partsOf = rec => !rec ? {} : rec.parts || { [rec.statementId || "earlier"]: sanitiseImport(rec) };

/** One box in the monthly calculator: an amount, and the sum it was typed as. */
function extraKeyOk(it) {
  return it && SCOPE_RE.test(it.scope || "") && MONTH_RE.test(it.month || "")
    && (it.side === "out" || it.side === "in") && CAT_RE.test(it.cat || "")
    && it.cat !== "__proto__" && it.cat !== "constructor";
}
function sanitiseExtra(it) {
  const a = Number(it.a);
  if (it.a === null || it.a === "" || !Number.isFinite(a) || a < 0 || a > 1e6) return null;
  const x = typeof it.x === "string" && /^[0-9+\-*\/(). ]{1,80}$/.test(it.x) ? it.x : null;
  return x ? { a: cents(a), x } : { a: cents(a) };
}

/** Only finite numbers under sane keys are storable. Anything else is dropped
 *  rather than coerced, so a bad client can't poison the record. */
function sanitiseSet(obj) {
  const out = {};
  if (!obj || typeof obj !== "object") return out;
  for (const [k, v] of Object.entries(obj)) {
    if (!KEY_RE.test(k)) continue;
    const n = typeof v === "number" ? v : Number(v);
    if (!Number.isFinite(n)) continue;
    out[k] = n;
  }
  return out;
}

export async function onRequest(context) {
  const { request, env } = context;
  const kv = env.FINANCE_STATE;

  if (!kv) {
    return json({
      error: "storage-unbound",
      message: "The FINANCE_STATE KV binding is not attached to this deployment, so nothing can be saved server-side."
    }, 501);
  }

  if (request.method === "GET") {
    return json(await read(kv));
  }

  if (request.method === "PATCH") {
    const body = await request.text();
    if (body.length > MAX_BODY_BYTES) return json({ error: "too-large" }, 413);

    let parsed;
    try { parsed = JSON.parse(body); } catch { return json({ error: "bad-json" }, 400); }

    const cur = await read(kv);
    const setVals  = sanitiseSet(parsed?.set);
    const setGoals = sanitiseSet(parsed?.goalAmt);
    const unset    = Array.isArray(parsed?.unset) ? parsed.unset.filter(k => KEY_RE.test(k)) : [];
    const unsetG   = Array.isArray(parsed?.unsetGoalAmt) ? parsed.unsetGoalAmt.filter(k => KEY_RE.test(k)) : [];

    const next = {
      values:  Object.assign({}, cur.values),
      goalAmt: Object.assign({}, cur.goalAmt),
      imports: JSON.parse(JSON.stringify(cur.imports || {})),
      extra: JSON.parse(JSON.stringify(cur.extra || {})),
      merchantRules: cur.merchantRules || [],
      updatedAt: new Date().toISOString()
    };
    unset.forEach(k => { delete next.values[k]; });
    unsetG.forEach(k => { delete next.goalAmt[k]; });
    Object.assign(next.values, setVals); Object.assign(next.goalAmt, setGoals);

    for (const raw of (Array.isArray(parsed?.upsertMerchantRules) ? parsed.upsertMerchantRules : [])) {
      const rule = sanitiseMerchantRule(raw);
      if (!rule) continue;
      const index = next.merchantRules.findIndex(x => x.merchant === rule.merchant && x.scope === rule.scope);
      if (index >= 0) next.merchantRules[index] = rule;
      else if (next.merchantRules.length < MAX_MERCHANT_RULES) next.merchantRules.push(rule);
    }

    /* Deletes run first. The page drops a delete from the same send once the figure is entered again. */
    for (const it of (Array.isArray(parsed?.unsetImports) ? parsed.unsetImports : [])) {
      if (!it || !SCOPE_RE.test(it.scope || "")) continue;
      if (it.month === "*") { delete next.imports[it.scope]; continue; }
      if (!MONTH_RE.test(it.month || "")) continue;
      if (!next.imports[it.scope]) continue;
      if (it.part) {
        const parts = { ...partsOf(next.imports[it.scope][it.month]) };
        delete parts[it.part];
        const rec = foldParts(parts);
        if (rec) { next.imports[it.scope][it.month] = rec; continue; }
      }
      delete next.imports[it.scope][it.month];
    }

    /* setImports: [{scope, month, rec}] replaces a month · {scope, month, part} adds or updates one statement
       unsetImports: [{scope, month}] · {scope, month, part} removes one statement */
    for (const it of (Array.isArray(parsed?.setImports) ? parsed.setImports : [])) {
      if (!it || !SCOPE_RE.test(it.scope || "") || !MONTH_RE.test(it.month || "")) continue;
      let rec = null;
      if (it.part) {
        const part = sanitiseImport({ ...it.part, parts: undefined });
        if (!part || !part.statementId) continue;
        const parts = { ...partsOf(next.imports[it.scope]?.[it.month]), [part.statementId]: part };
        if (Object.keys(parts).length > MAX_PARTS) return json({ error: "too-many-statements" }, 400);
        rec = foldParts(parts);
      } else rec = sanitiseImport(it.rec);
      if (!rec) continue;
      next.imports[it.scope] = next.imports[it.scope] || {};
      if (Object.keys(next.imports[it.scope]).length >= MAX_IMPORT_MONTHS
          && !next.imports[it.scope][it.month]) continue;
      next.imports[it.scope][it.month] = rec;
    }
    /* setExtra: [{scope, month, side, cat, a, x}] · unsetExtra: [{scope, month, side, cat}] */
    for (const it of (Array.isArray(parsed?.setExtra) ? parsed.setExtra : [])) {
      if (!extraKeyOk(it)) continue;
      const rec = sanitiseExtra(it);
      if (!rec) continue;
      const scope = next.extra[it.scope] = next.extra[it.scope] || {};
      const month = scope[it.month] = scope[it.month] || {};
      const side = month[it.side] = month[it.side] || {};
      if (!(it.cat in side) && Object.keys(side).length >= MAX_EXTRA) return json({ error: "too-many-categories" }, 400);
      side[it.cat] = rec;
    }
    for (const it of (Array.isArray(parsed?.unsetExtra) ? parsed.unsetExtra : [])) {
      if (!extraKeyOk(it)) continue;
      const month = next.extra[it.scope]?.[it.month];
      if (!month?.[it.side]) continue;
      delete month[it.side][it.cat];
      if (!Object.keys(month[it.side]).length) delete month[it.side];
      if (!Object.keys(month).length) delete next.extra[it.scope][it.month];
    }

    if (Object.keys(next.values).length + Object.keys(next.goalAmt).length > MAX_FIELDS)
      return json({ error: "too-many-fields" }, 400);

    await kv.put(KEY, JSON.stringify(next));
    return json(next);
  }

  return json({ error: "method-not-allowed" }, 405);
}
