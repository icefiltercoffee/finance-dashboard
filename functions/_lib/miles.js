/**
 * Bridge to Miles Pilot's spending engine (Joseph, 2026-10-18: one engine, one learning store).
 *
 * The engine itself and the learned merchant rules live on Miles Pilot (milespilot.net, its D1).
 * Finance reaches them server-to-server only:
 *   MILES_PILOT_ORIGIN    where Miles Pilot is served (default https://milespilot.net; a local
 *                         `wrangler pages dev` origin in development)
 *   MILES_SERVICE_TOKEN   bearer token Miles Pilot checks on /service/*; must equal its
 *                         FINANCE_SERVICE_TOKEN. A secret: never sent to the browser.
 * Every route that uses this sits behind functions/_middleware.js (the PIN gate).
 */
export const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
});

export function milesOrigin(env) {
  return String(env.MILES_PILOT_ORIGIN || "https://milespilot.net").replace(/\/+$/, "");
}

/** Calls a Miles Pilot /service route. Returns {status, data} — never throws. */
export async function milesService(env, path, init = {}) {
  if (!env.MILES_SERVICE_TOKEN) return { status: 503, data: { error: "miles-unconfigured" } };
  try {
    const response = await fetch(milesOrigin(env) + path, {
      ...init,
      headers: { "Authorization": `Bearer ${env.MILES_SERVICE_TOKEN}`, "Content-Type": "application/json", ...(init.headers || {}) }
    });
    let data = null;
    try { data = await response.json(); } catch { data = { error: "miles-bad-response" }; }
    return { status: response.status, data };
  } catch {
    return { status: 502, data: { error: "miles-unreachable" } };
  }
}

/* One-time move of the old KV merchant rules into Miles Pilot (see api/miles/learn.js). */
export const MIGRATION_KEY = "miles-migration-v1";

/* Shops learned by the statement reader on Joseph's Mac wait under SENDING until this hands them to
   Miles Pilot (name and type only). SHARED is Miles Pilot's list as last read, for that reader.
   Each shop is handed over once, so one removed or changed in Miles Pilot later stays that way. */
export const SENDING = "shops-to-share-v1", SHARED = "miles-shops-v1";
export async function shareShops(env, data) {
  const kv = env.FINANCE_STATE;
  if (!kv) return data;
  try {
    const waiting = await kv.get(SENDING, "json") || {}, before = await kv.get(SHARED, "json") || {};
    const taught = { ...(before.taught || {}) };
    const fresh = Object.entries(waiting).filter(([phrase, category]) => typeof category === "string" && taught[phrase] !== category);
    if (fresh.length) {
      const sent = await milesService(env, "/service/learn", { method: "POST",
        body: JSON.stringify({ rules: fresh.slice(0, 250).map(([phrase, category]) => ({ phrase, category })), evidence: "Taught from a card statement review." }) });
      if (sent.status === 200 && sent.data && sent.data.ok) {
        const refused = new Set((sent.data.refused || []).map(r => String(r.phrase).toUpperCase()));
        for (const [phrase, category] of fresh.slice(0, 250)) if (!refused.has(phrase.toUpperCase())) taught[phrase] = category;
        const again = await milesService(env, "/service/rules");
        if (again.status === 200) data = again.data;
        else return data;                                  // the list is not known for certain: try again next time
      }
    }
    const only = rows => (Array.isArray(rows) ? rows : []).map(r => ({ phrase: r.phrase, category: r.category }));
    const next = { rules: [...only(data.shared), ...only(data.learned)], taught };
    if (JSON.stringify(next) !== JSON.stringify({ rules: before.rules, taught: before.taught })) await kv.put(SHARED, JSON.stringify({ ...next, at: new Date().toISOString() }));
  } catch { /* the page still gets its rules; the shops wait for the next visit */ }
  return data;
}
