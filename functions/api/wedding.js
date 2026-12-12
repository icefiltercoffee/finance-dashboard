/**
 * GET /api/wedding — totals from Joseph and Melissa's wedding dashboard, read live.
 * The wedding dashboard owns these figures; this route only reads, and only totals leave it.
 * Binding: WEDDING_DB (D1 steven-execution, table dashboard_state), declared in wrangler.toml.
 */
const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
});
const num = v => Number.isFinite(Number(v)) ? Number(v) : 0;
const cents = n => Math.round(n * 100) / 100;

export async function onRequestGet({ env }) {
  if (!env.WEDDING_DB) return json({ error: "wedding-unbound" }, 501);
  try {
    const { results } = await env.WEDDING_DB.prepare(
      "SELECT domain, value, updated_at FROM dashboard_state WHERE dashboard = 'wedding' AND domain IN ('expenses','payments','totalBudget')"
    ).all();
    const rows = Object.fromEntries((results || []).map(r => [r.domain, r]));
    if (!rows.expenses || !rows.totalBudget) return json({ error: "wedding-empty" }, 502);
    const expenses = JSON.parse(rows.expenses.value), budget = num(JSON.parse(rows.totalBudget.value));
    const payments = rows.payments ? JSON.parse(rows.payments.value) : [];
    const inBudget = expenses.filter(e => !e.offBudget), ids = new Set(inBudget.map(e => e.id));
    const sum = (list, key) => cents(list.reduce((a, e) => a + num(e[key]), 0));
    const paidBy = {};
    for (const p of payments) if (ids.has(p.expenseId)) paidBy[p.payer] = cents((paidBy[p.payer] || 0) + num(p.amount));
    return json({
      budget, booked: sum(inBudget, "amount"), paid: sum(inBudget, "paid"), paidBy,
      outsideBudget: sum(expenses.filter(e => e.offBudget), "amount"),
      source: "Wedding dashboard", observed_at: rows.expenses.updated_at
    });
  } catch { return json({ error: "wedding-unavailable" }, 502); }
}
