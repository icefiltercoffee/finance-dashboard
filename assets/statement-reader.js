/* The statement-upload skill's reader, for the browser. It runs on the person's own device: the PDF is never sent anywhere,
   no AI sees it, and card numbers, names and reference numbers are dropped as the page is read.
   Same rules as ~/Steven/.claude/skills/statement-upload/scripts/statement.py. Change both together, then run
   test_page_reader.py beside that script: it feeds both the same statements and compares every answer. */

const MON = Object.fromEntries("JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC".split(" ").map((m, i) => [m, i + 1]));
const CARDS = [["uobLadys", /LADY'?S/i], ["krisflyerUob", /KRISFLYER/i], ["citiRewards", /CITI REWARDS/i],
  ["dbsWomansWorld", /^DBS WOMAN'?S WORLD/i], ["dbsAltitude", /^DBS ALTITUDE/i]];
export const CATS = ["Food & Drinks", "Groceries", "Transport", "Travel", "Insurance", "Handphone Bills", "Gym Membership",
  "Firstfruits", "Shopping", "Online subscriptions", "Wedding", "Miscellaneous", "Not counted"];
const PAID = /^(PAYMENT|PAYMT|GIRO|AUTOPAY|AXS|FAST( (PAYMENT|TRANSFER|CREDIT|INCOMING)|$)|INTERBANK|(INTERNET|CASH|BILL|ONLINE|(DBS|POSB|OCBC|UOB|CITI|HSBC) BILL) PAYMENT)\b|THANK YOU/;
const paidOff = what => !/\b(REFUND|REVERSAL)/i.test(what) && (PAID.test(what.toUpperCase().trim()) || shop(what) === "TRANSFER TO A PERSON");        // money to the card, never spending
const NOT_A_SHOP = /\b(FEES?|CHARGES?|INTERESTS?|REBATE|CASHBACK|TRANSFER|ADVANCE|GST|INSTAL\w*|ADJUSTMENT|REVERSAL)\b/;

class Refused extends Error {}
const no = why => { throw new Refused(why + " Nothing was counted."); };
const cents = s => Math.round(parseFloat(s.replace(/,/g, "")) * 100);
const sum = (list, f) => list.reduce((a, x) => a + f(x), 0);
const tidy = s => s.replace(/\s+/g, " ").trim();
const byPlace = (a, b) => a[0] - b[0] || a[1] - b[1] || (a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : 0);
/** Days since 1970 for a real date, else null. */
function dayNo([y, m, d]) {
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.getTime() / 864e5 : null;
}

export function shop(text) {
  text = text.toUpperCase();
  if (/PAY ?N[O0]W|PAY ?LAH|\bTRANSFER\b|\b(PYMT|PAYMENT|PAYMT) TO\b|\bIBG\b|\bTRF\b|\bFAST (PAYMENT|TRANSFER)/.test(text)) return "TRANSFER TO A PERSON";
  if (/^SINGAPORE ?(AIR\w*)? ?618\d{10}\b/.test(text)) return "SINGAPORE AIRLINES";
  text = text.replace(/\S+@\S+/g, "").replace(/\b[STFGM]\d{7}[A-Z]\b/g, "").replace(/\d(?:[ -]?\d){5,}/g, "")
    .replace(/\b[A-Z]-[A-Z0-9]{11,}|\b(?=(?:[A-Z]*\d){3})(?=\d*[A-Z])[A-Z0-9]{8,}/g, "")
    .replace(/\bSGD [\d,]+\.\d\d$/, "").replace(/\d{4,}/g, "").replace(/ \/ /g, "/")
    .trim().replace(/(\s+(SINGAPORE|SINGAPOR|SG|S\/G|-[A-Z0-9]{2,7}))+$/, "");
  return text.replace(/\s+/g, " ").replace(/^[ \-*(,.]+|[ \-*(,.]+$/g, "") || "UNNAMED";
}

const COUNTRY = ("AE AU BN BR CA CH CN CZ DE DK EG ES FI FR GB GR HK HR HU ID IE JP KH KR LA LK MM MO MV MX MY NL NP NZ PH PT QA SA SE TH TR TW UK US VN ZA "
  + "AUS CHN FRA GBR HKG IDN JPN KHM KOR LAO MYS NZL PHL THA TWN USA VNM").split(" ");
const MAYBE = ("AT BE PL IN IS IT NO MAC IND AUSTRALIA CHINA FRANCE GERMANY INDIA INDONESIA ITALY JAPAN KOREA MALAYSIA PHILIPPINES SPAIN SWITZERLAND TAIWAN THAILAND VIETNAM MACAU "
  + "BALI BANGKOK BATAM BUSAN CEBU DANANG DENPASAR FUKUOKA HANOI HCM JAKARTA KYOTO LONDON MELBOURNE NAGOYA OSAKA PARIS PENANG PERTH PHUKET SAPPORO SEOUL SYDNEY TAIPEI TOKYO").split(" ")
  .concat(["CHIANG MAI", "DA NANG", "HONG KONG", "HO CHI MINH", "JOHOR BAHRU", "KUALA LUMPUR", "NEW ZEALAND", "SIEM REAP"]);
const COIN = "AED|AUD|BND|CAD|CHF|CNY|CZK|DKK|EUR|GBP|HKD|HUF|IDR|INR|JPY|KHR|KRW|LAK|LKR|MOP|MVR|MYR|NOK|NPR|NZD|PHP|PLN|QAR|SEK|THB|TRY|TWD|USD|VND|ZAR";
const FOREIGN = new RegExp(`\\b(${COIN}) ?([\\d,]+\\.\\d\\d|\\d{1,3}(,\\d{3})+|\\d{3,})\\b|(\\d\\.\\d\\d|,\\d{3}|\\d{3}) ?(${COIN})\\b`);
const COIN_ROW = new RegExp(`^(${COIN}) ?[\\d,]+\\.\\d\\d$`);
const ends = words => new RegExp(`\\S\\s+(${words.join("|")})$`);
const IN_COUNTRY = ends(COUNTRY), IN_PLACE = ends(MAYBE);

/** 2: a foreign currency or country code. 1: only ends in a foreign place name, so ask. 0: local. */
export function abroad(text) {
  text = text.toUpperCase().trim();
  if (FOREIGN.test(text)) return 2;
  text = text.replace(/[\s\d,.+-]+$/, "");
  if (/\b(SINGAPORE?|SGP?)$/.test(text)) return 0;
  return IN_COUNTRY.test(text) ? 2 : IN_PLACE.test(text) ? 1 : 0;
}

export function rowsOf(lines) {
  const rows = [];
  for (const [y, x, text] of [...lines].sort(byPlace)) {
    const last = rows[rows.length - 1];
    if (last && y - last[0] <= 2) last[1].push([x, text]); else rows.push([y, [[x, text]]]);
  }
  return rows.map(r => tidy(r[1].sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : 1)).map(p => p[1]).join(" ")));
}

const cardIn = text => (CARDS.find(([, rx]) => rx.test(text)) || [null])[0];
const yearOf = (when, mon) => when[0] - (MON[mon] > when[1] ? 1 : 0);
function closeFile(when, cur, sections, owed) {
  if (cur || new Set(sections.map(s => s.card)).size !== sections.length) no("I cannot tell this file's cards apart.");
  if (sections.length && owed !== sum(sections, s => Math.max(0, s.closing))) no("The cards do not add up to the statement's amount to pay.");
  return { when, sections };
}

function parseCiti(rows) {
  let when = null, cur = null, owed = null, m; const sections = [];
  for (let t of rows) {
    t = t.replace(/(\.\d\d\)?)( \d{4}| \d{12,})+$/, "$1");
    if (!when && (m = t.match(/Statement Date:? ([A-Z][a-z]+) (\d\d?), (\d{4})/))) when = [+m[3], MON[m[1].slice(0, 3).toUpperCase()], +m[2]];
    if (owed === null && (m = t.match(/Current Balance \$([\d,]+\.\d\d)( ?CR)?/))) owed = m[2] ? 0 : cents(m[1]);
    if ((m = t.match(/TRANSACTIONS FOR (.+)/)) && !t.startsWith("ALL ")) {
      if (cur) no("One card ends without a total before the next begins.");
      sections.push(cur = { card: cardIn(m[1]), previous: null, buys: [], paid: 0, closing: null });
      continue;
    }
    if (cur && (m = t.match(/BALANCE PREVIOUS STATEMENT \(?([\d,]+\.\d\d)(\)?)/))) { cur.previous = cents(m[1]) * (m[2] ? -1 : 1); continue; }
    if (cur && (m = t.match(/GRAND TOTAL \(?([\d,]+\.\d\d)(\)?)/))) { cur.closing = cents(m[1]) * (m[2] ? -1 : 1); cur = null; continue; }
    if (cur && cur.buys.length && COIN_ROW.test(t)) { cur.buys[cur.buys.length - 1].abroad = 2; continue; }
    m = t.match(/^(\d\d) ([A-Z]{3}) (.+)$/);
    if (!m || !MON[m[2]]) continue;
    const a = m[3].match(/ (\()?([\d,]+\.\d\d)\)?$/);
    if (!(cur && when && cur.previous !== null)) no("There are purchases outside any card I can recognise.");
    if (!a) no("A purchase line has no amount I can read.");
    const amount = cents(a[2]) * (a[1] ? -1 : 1), what = m[3].slice(0, a.index);
    if (amount < 0 && paidOff(what)) { cur.paid -= amount; continue; }
    const day = [yearOf(when, m[2]), MON[m[2]], +m[1]];
    cur.buys.push({ posted: day, date: day, shop: shop(what), cents: amount, abroad: abroad(what) });
  }
  return closeFile(when, cur, sections, owed);
}

const DBS_CARD = /^(DBS .+?) CARD NO\.? ?:/i;
const DBS_COIN = new RegExp(`^((${COIN})|[A-Z. ]*\\b(DOLLARS?|YEN|EUROS?|WON|BAHT|RINGGIT|DONG|POUNDS?|RUPIAH|RUPEES?|YUAN|RENMINBI|PESOS?|FRANCS?|KRON[AE]R?|DIRHAMS?)) ?[\\d,]+(\\.\\d+)?$`, "i");
function parseDbs(rows) {
  let when = null, cur = null, name = null, owed = null, m; const sections = [];
  const signed = x => cents(x[1]) * (x[2] ? -1 : 1);
  for (const t of rows) {
    if (!when && (m = t.match(/^(\d\d) ([A-Z]{3}) (\d{4}) \$[\d,]+\.\d\d/i)) && MON[m[2].toUpperCase()]) when = [+m[3], MON[m[2].toUpperCase()], +m[1]];
    if ((m = t.match(/^GRAND TOTAL FOR ALL CARD ACCOUNTS ?: ?([\d,]+\.\d\d)( ?CR)?$/i))) { owed = signed(m); continue; }
    if ((m = t.match(DBS_CARD))) {
      const card = cardIn(m[1]);
      if (cur && card !== cur.card) no("One card ends without a total before the next begins.");
      name = card; continue;
    }
    if ((m = t.match(/^PREVIOUS BALANCE ([\d,]+\.\d\d)( ?CR)?$/i))) {
      if (cur) no("One card ends without a total before the next begins.");
      sections.push(cur = { card: name, previous: signed(m), buys: [], paid: 0, closing: null });
      continue;
    }
    if (cur && (m = t.match(/^TOTAL ?: ?([\d,]+\.\d\d)( ?CR)?$/i))) { cur.closing = signed(m); cur = null; continue; }
    if (cur && cur.buys.length && DBS_COIN.test(t) && !/SINGAPORE/i.test(t)) { cur.buys[cur.buys.length - 1].abroad = 2; continue; }
    m = t.match(/^(\d\d) ([A-Z]{3}) (.+)$/);
    if (!m || !MON[m[2]]) continue;
    if (!(cur && when)) no("There are purchases outside any card I can recognise.");
    const a = m[3].match(/ ([\d,]+\.\d\d)( ?CR)?$/);
    if (!a) no("A purchase line has no amount I can read.");
    const amount = signed(a), what = m[3].slice(0, a.index);
    if (amount < 0 && paidOff(what)) { cur.paid -= amount; continue; }
    const day = [yearOf(when, m[2]), MON[m[2]], +m[1]];
    cur.buys.push({ posted: day, date: day, shop: shop(what), cents: amount, abroad: abroad(what) });
  }
  if (cur || new Set(sections.map(s => s.card)).size !== sections.length) no("I cannot tell this file's cards apart.");
  if (sections.length && owed !== sum(sections, s => s.closing)) no("The cards do not add up to the statement's grand total.");
  return { when, sections };
}

function parseUob(rows) {
  let when = null, cur = null, pending = null, last = "", owed = null, m; const sections = [];
  const ROW = /^(\d\d) ([A-Z]{3}) (\d\d) ([A-Z]{3}) (.+)$/;
  for (const t of rows) {
    if (!when && (m = t.match(/Statement Date (\d\d) ([A-Z]{3}) (\d{4})/))) when = [+m[3], MON[m[2]], +m[1]];
    if (owed === null && (m = t.match(/Amount to Pay SGD ([\d,]+\.\d\d)( ?CR)?/))) owed = m[2] ? 0 : cents(m[1]);
    if (/\d{4}[- ]\d{4}[- ]\d{4}[- ]\d{4}/.test(t) && !ROW.test(t)) {
      pending = (CARDS.find(([, rx]) => rx.test(t) || rx.test(last)) || [null])[0];
      if (cur && pending !== cur.card) no("One card ends without a total before the next begins.");
    }
    last = t;
    if ((m = t.match(/PREVIOUS BALANCE ([\d,]+\.\d\d)( ?CR)?/))) {
      if (cur) no("One card ends without a total before the next begins.");
      sections.push(cur = { card: pending, previous: cents(m[1]) * (m[2] ? -1 : 1), buys: [], paid: 0, closing: null });
      continue;
    }
    if (cur && (m = t.match(/SUB TOTAL ([\d,]+\.\d\d)( ?CR)?/))) { cur.closing = cents(m[1]) * (m[2] ? -1 : 1); cur = null; continue; }
    if (cur && cur.buys.length && COIN_ROW.test(t)) { cur.buys[cur.buys.length - 1].abroad = 2; continue; }
    if (!(m = t.match(ROW))) continue;
    if (!(cur && when)) no("There are purchases outside any card I can recognise.");
    const a = m[5].match(/\s*([\d,]+\.\d\d)( ?CR)?$/);
    if (!a) no("A purchase line has no amount I can read.");
    const amount = cents(a[1]) * (a[2] ? -1 : 1), what = m[5].slice(0, a.index);
    if (amount < 0 && paidOff(what)) { cur.paid -= amount; continue; }
    const date = (d, mon) => [yearOf(when, mon), MON[mon], +d];
    if (!MON[m[2]] || !MON[m[4]]) no("A purchase line has a date I cannot read.");
    cur.buys.push({ posted: date(m[1], m[2]), date: date(m[3], m[4]), shop: shop(what), cents: amount, abroad: abroad(what) });
  }
  return closeFile(when, cur, sections, owed);
}

const DATED = /^(\d\d) ([A-Z]{3}) (\d\d) ([A-Z]{3})\b ?/i;
/** Reads "11 Dec 2026 - 10 Jan 2027" into [start, end]. */
function span(m) {
  const end = m && MON[m[5].toUpperCase()] && [+m[6], MON[m[5].toUpperCase()], +m[4]];
  const start = m && MON[m[2].toUpperCase()] && [+m[3], MON[m[2].toUpperCase()], +m[1]];
  return start && end && dayNo(start) !== null && dayNo(end) !== null ? [start, end] : null;
}
function datesOf(d, when) {
  const date = (dd, mon) => MON[mon.toUpperCase()] ? [yearOf(when, mon.toUpperCase()), MON[mon.toUpperCase()], +dd] : null;
  return [date(d[1], d[2]), date(d[3], d[4])].map(x => x && dayNo(x) !== null ? x : null);
}

function parseTrust(lines, rows) {
  const wrong = () => no("The figures in this Trust statement do not match each other.");
  const head = [...lines].sort(byPlace).filter(([y, x]) => x >= 400 && y < 9400).map(l => l[2]).join(" ");
  const period = span(head.match(/(\d\d) ([A-Z]{3}) (\d{4}) - (\d\d) ([A-Z]{3}) (\d{4})/i));
  const sums = [...lines.map(l => l[2]), ...rows].map(t => t.match(/-?S\$-?[\d,]+\.\d\d/g) || []).find(a => a.length === 6);
  if (!period || !sums) wrong();
  const [start, when] = period, [previous, buys, cash, fees, credits, now] = sums.map(a => cents(a.replace("S$", "")));
  const marks = lines.filter(l => l[1] < 100 && DATED.test(l[2])).sort(byPlace), near = new Map(marks.map(a => [a, []])), used = new Set();
  for (const l of lines) {
    if (l[1] < 200) continue;
    const close = marks.filter(a => Math.abs(a[0] - l[0]) <= 14).sort((a, b) => Math.abs(a[0] - l[0]) - Math.abs(b[0] - l[0]))[0];
    if (close) { near.get(close).push(l); used.add(l); }
  }
  if (marks.length) for (const l of lines)
    if (l[0] > marks[0][0] && l[0] < marks[marks.length - 1][0] && l[1] >= 200 && !used.has(l)
      && !/Trust Bank|GST Reg|Transaction|Posting|\bdate\b|Description|Amount in|Page \d/i.test(l[2])) wrong();
  const cur = { card: "trustFreedom", previous, buys: [], paid: 0, closing: now, plans: [] }, plan = [];
  let opened = null, closed = null;
  for (const a of marks) {
    const d = a[2].match(DATED), rest = a[2].slice(d[0].length);
    let text = (rest ? [rest] : []).concat(near.get(a).sort(byPlace).map(l => l[2])).join(" ");
    const foreign = new RegExp(`\\d (${COIN})\\b(?! =)`).test(text) ? abroad(text) : abroad(text.replace(/[+-]?[\d,]+\.\d\d/g, " "));
    text = text.replace(/\b1 [A-Z]{3} = [\d.,]+ SGD\b/g, " ").replace(new RegExp(`[\\d,]+(\\.\\d\\d)? (${COIN})\\b`, "g"), " ");
    const found = [...text.matchAll(/(^|[^\d,.])([+-]?)([\d,]+\.\d\d)(?![\d.])/g)];
    if (found.length !== 1) wrong();
    const amount = cents(found[0][3]) * (found[0][2] ? -1 : 1), what = tidy(text.replace(/[+-]?[\d,]+\.\d\d/g, " "));
    if (/^Previous balance/i.test(what)) { opened = amount; continue; }
    if (/^Total outstanding balance/i.test(what)) { closed = amount; continue; }
    const [bought, posted] = datesOf(d, when);
    if (!bought || !posted) wrong();
    const lag = dayNo(posted) - dayNo(bought);
    if (dayNo(posted) < dayNo(start) || dayNo(posted) > dayNo(when) || lag < 0 || lag > 60) wrong();
    if (amount < 0 && /REVERSAL.*INSTAL/i.test(what)) plan.push(-amount);
    else if (amount < 0 && (/CREDIT PAYMENT|^(GIRO|PAYNOW|AUTOPAY)\b|^PAYMENT( RECEIVED| - |$)/i.test(what) || paidOff(what))) cur.paid -= amount;
    else cur.buys.push({ posted, date: bought, shop: shop(what), cents: amount, abroad: foreign });
  }
  for (const amount of plan) {
    const same = cur.buys.filter(b => b.cents === amount);
    if (same.length !== 1) wrong();
    cur.buys.splice(cur.buys.indexOf(same[0]), 1); cur.plans.push(same[0]);
  }
  const up = sum(cur.buys.filter(b => b.cents > 0), b => b.cents), down = cur.paid - sum(cur.buys.filter(b => b.cents < 0), b => b.cents);
  if (opened === null || closed === null || Math.abs(opened) !== Math.abs(previous) || Math.abs(closed) !== Math.abs(now)
    || up !== buys + cash + fees || down !== Math.abs(credits)) wrong();
  return { when, sections: [cur] };
}

function parseMari(lines, rows) {
  const wrong = () => no("The figures in this MariBank statement do not match each other.");
  const texts = [...lines.map(l => l[2]), ...rows];
  const period = span(texts.map(t => t.match(/STATEMENT PERIOD: (\d\d) ([A-Z]{3}) (\d{4}) to (\d\d) ([A-Z]{3}) (\d{4})/i)).find(Boolean));
  const sums = texts.map(t => t.match(/-?[\d,]+\.\d\d/g) || []).find(a => a.length === 9);
  const below = lines.find(l => /^CURRENT OUTSTANDING \(/i.test(l[2]));
  const total = below && lines.find(l => Math.abs(l[0] - below[0]) <= 1 && l[1] > 480 && /^-?[\d,]+\.\d\d$/.test(l[2]));
  if (!period || !sums || !total) wrong();
  const [start, when] = period, now = cents(total[2]);
  const [before, paid, refund, buys, other, cashback, late, early, rest] = sums.map(cents);
  const marks = lines.filter(l => l[1] < 100 && l[0] > 10000 && DATED.test(l[2])).sort(byPlace), near = new Map(marks.map(a => [a, []]));
  for (const l of lines) {
    if (l[1] < 290 || !marks.length) continue;
    const a = marks.reduce((p, q) => Math.abs(q[0] - l[0]) < Math.abs(p[0] - l[0]) ? q : p);
    if (Math.abs(a[0] - l[0]) <= 18) near.get(a).push(l);
    else if (l[0] > marks[0][0] && l[0] < marks[marks.length - 1][0] && l[0] % 10000 > 9250 && l[0] % 10000 < 9950
      && !/^(TRANSACTION DATE|DESCRIPTION|AMOUNT)/i.test(l[2])) wrong();
  }
  const cur = { card: "mari", previous: before, buys: [], paid: 0, closing: now }, got = { out: 0, refund: 0, cashback: 0 };
  const COINS = new RegExp(`^([A-Z]{3} [\\d,]+\\.\\d\\d|(${COIN}) [\\d,]+)$`);
  for (const a of marks) {
    const d = a[2].match(DATED), own = a[2].slice(d[0].length);
    const bits = (own ? [[a[0], a[1], own]] : []).concat(near.get(a)).sort(byPlace);
    const isMoney = t => /^[+-][\d,]+\.\d\d$/.test(t);
    const found = bits.map(b => b[2]).filter(isMoney), words = bits.map(b => b[2]).filter(t => !isMoney(t)), coins = words.filter(t => COINS.test(t));
    const kind = (words.find(t => /^(Card Payment|Repayment|Cashback|Refund|.*\d+\/\d+ Instalment.*)$/i.test(t)) || "").toUpperCase();
    if (found.length !== 1 || !kind) wrong();
    const amount = cents(found[0].slice(1)) * (found[0][0] === "+" ? -1 : 1), what = words.filter(t => !coins.includes(t) && t.toUpperCase() !== kind).join(" ");
    const [posted, bought0] = datesOf(d, when);
    let bought = bought0;
    if (!posted || !bought) wrong();
    const plan = kind.includes("INSTALMENT"), lag = dayNo(posted) - dayNo(bought);
    if (dayNo(posted) < dayNo(start) || dayNo(posted) > dayNo(when) || !plan && (lag < 0 || lag > 60)) wrong();
    if (plan) bought = posted;
    if (amount > 0 && ["REPAYMENT", "CASHBACK", "REFUND"].includes(kind)) wrong();
    if (amount < 0 && kind === "REPAYMENT") { cur.paid -= amount; continue; }
    if (amount > 0) got.out += amount; else got[kind === "CASHBACK" ? "cashback" : "refund"] -= amount;
    cur.buys.push({ posted, date: bought, shop: kind === "CASHBACK" ? "CASHBACK" : shop(what), cents: amount, abroad: coins.some(c => c.slice(0, 3) !== "SGD") ? 2 : abroad(what) });
  }
  if (cur.paid !== paid || got.out !== buys + other + late + early + rest || got.refund !== refund || got.cashback !== cashback
    || before - paid - refund + buys + other - cashback + late + early + rest !== now) wrong();
  return { when, sections: [cur] };
}

/** Cents from an amount read off a picture. Its comma or decimal point can come out wrong or missing, but the last two digits are
 *  always cents, and every figure is checked against the bank's sums. Null when it is not clearly an amount. */
function scanned(text) {
  const m = text.trim().match(/^(\d[\d.,]*?)[., ]?(\d\d)( ?CR)?$/);
  return m ? parseInt(m[1].replace(/\D/g, "") + m[2], 10) * (m[3] ? -1 : 1) : null;
}

const point = t => t.replace(/(\d) (\d\d)( ?CR)?$/, "$1.$2$3");            // "574 17CR": the decimal point was too faint
const HSBC_ROW = /^(\d\d) ?([A-Z]{3}) (\d\d) ?([A-Z]{3}) (.+?) (\S+(?: CR)?)$/i;

/** HSBC is a picture: purchases on the left, the bank's own sums on the right. Every sum must match, so a misread figure stops the file. */
function parseHsbc(lines) {
  const wrong = () => no("I could not read every figure in this picture for certain.");
  const left = rowsOf(lines.filter(l => l[1] < 380)).map(point), rows = rowsOf(lines.filter(l => l[1] >= 380)).map(point);
  const right = rows.map((t, i) => t === "Total Account Balance" ? t + " " + (rows[i + 1] || "") : t);        // its amount is printed half a line lower
  if (left.some(t => CARDS.some(([, rx]) => rx.test(t)))) no("I cannot tell which card this is, or there is more than one.");
  if (new Set(left.map(t => t.match(/From \d\d [A-Z]{3} \d{4} to \d\d [A-Z]{3} \d{4}/i)).filter(Boolean).map(m => m[0].toUpperCase())).size > 1)
    no("There is more than one statement here. Choose one at a time.");
  let period = null;
  for (const t of left) {
    const m = t.match(/From (\d\d) ([A-Z]{3}) (\d{4}) to (\d\d) ([A-Z]{3}) (\d{4})/i);
    if (!m || period) continue;
    period = span(m);
    const days = period ? dayNo(period[1]) - dayNo(period[0]) : 0;
    if (days < 25 || days > 36) wrong();
  }
  if (!period) wrong();
  const [start, when] = period;
  const one = rx => { const t = right.find(r => rx.test(r)), v = t ? scanned(t.match(rx)[1]) : null; if (v === null) wrong(); return v; };
  const before = one(/^Previous Statement Balance (.+)/i), credits = one(/^Payments & Credits (.+)/i), total = one(/^Total Account Balance (.+)/i), buys = one(/^Purchases & \w+ (.+)/i);
  const from = right.findIndex(t => /^Purchases &/i.test(t)), to = right.findIndex(t => /^Total Account Balance/i.test(t));
  const fees = right.slice(from + 1, to).map(t => t.match(/^\w+ \w+ ([\d.,]+)$/)).filter(Boolean).map(m => scanned(m[1]));     // the two lines between purchases and the total
  if (fees.length !== 2 || fees.includes(null)) wrong();
  const seen = [];
  const cur = { card: "hsbcRevolution", previous: null, buys: [], paid: 0, closing: total };
  let inside = false, m;
  for (const t of left) {
    if (cur.previous === null && (m = t.match(/^Previous Statement Balance (.+)/i))) { cur.previous = scanned(m[1]); if (cur.previous === null) wrong(); inside = true; continue; }
    if (inside && /^Total Due\b/i.test(t)) { inside = false; if (scanned(t.slice(9)) !== total) wrong(); }
    if (!inside || !/^\d\d? ?[A-Z]{3}\b/i.test(t)) continue;
    m = t.match(HSBC_ROW);
    const amount = m ? scanned(m[6]) : null;
    if (amount === null) wrong();
    const [posted, bought] = datesOf(m, when);
    if (!posted || !bought) wrong();
    if (amount < 0 && (/^PYMT\b/i.test(m[5]) || paidOff(m[5]))) { cur.paid -= amount; seen.push(rowKey(t)); continue; }
    const lag = dayNo(posted) - dayNo(bought);
    if (dayNo(posted) < dayNo(start) || dayNo(posted) > dayNo(when) || lag < 0 || lag > 14) wrong();
    seen.push(rowKey(t));
    cur.buys.push({ posted, date: bought, shop: shop(m[5]), cents: amount, abroad: abroad(m[5]) });
  }
  const up = sum(cur.buys.filter(b => b.cents > 0), b => b.cents), down = cur.paid - sum(cur.buys.filter(b => b.cents < 0), b => b.cents);
  if (inside || cur.previous !== before || up !== buys + fees[0] + fees[1] || down !== Math.abs(credits)) wrong();
  return { when, sections: [cur], rows: [...seen, span0(period)] };
}
const span0 = p => "period " + p.flat().join(" ");
/** One HSBC row's dates, amount, sign and whether it is a payment or an instalment; null when it is not a row. */
function rowKey(t) {
  const m = point(t).match(HSBC_ROW), amount = m && scanned(m[6]);
  return m && amount !== null ? [m[1], m[2], m[3], m[4], amount, amount < 0 && (/^PYMT\b/i.test(m[5]) || paidOff(m[5])), /\bINSTAL/i.test(m[5])].join(" ").toUpperCase() : null;
}
/** Every HSBC row and period one reading saw, even if that reading as a whole did not add up. */
export function rowsSeen(pages) {
  const out = new Set();
  for (const gap of [0.9, 2, 4, 0.5]) for (const t of rowsOf(linesOf(pages, gap).filter(l => l[1] < 380))) {
    const k = rowKey(t), m = t.match(/From (\d\d) ([A-Z]{3}) (\d{4}) to (\d\d) ([A-Z]{3}) (\d{4})/i), p = m && span(m);
    if (k) out.add(k);
    if (p) out.add(span0(p));
  }
  return out;
}

/** The statement, or null when it is not a bank this knows. Throws Refused when it knows the bank but a figure does not add up. */
export function parse(lines) {
  const rows = rowsOf(lines), has = rx => lines.some(l => rx.test(l[2])) || rows.some(t => rx.test(t));
  let got = null;
  if (has(/HSBC VISA REVOLUTION/i)) got = parseHsbc(lines);
  else if (has(/YOUR TRUST CREDIT CARD STATEMENT/i)) got = parseTrust(lines, rows);
  else if (has(/^MARI CREDIT CARD STATEMENT/i)) got = parseMari(lines, rows);
  else if (rows.some(t => DBS_CARD.test(t))) got = parseDbs(rows);
  else if (has(/Statement Date \d\d [A-Z]{3} \d{4}|Amount to Pay SGD/)) got = parseUob(rows);
  else if (has(/\bCITIBANK\b/i)) got = parseCiti(rows);
  if (!got || !got.when || !got.sections.length) return null;
  for (const s of got.sections) {
    if (!s.card) no("I do not know this card yet.");
    if (s.closing === null || s.previous - s.paid + sum(s.buys, b => b.cents) !== s.closing) no("This statement does not add up to the bank's total.");
    for (const b of s.buys) if (/\bINSTAL/.test(b.shop)) b.date = b.posted;
  }
  return got;
}

/** [category, "known" | "guess" | "new"]: the skill's own order. `rules` is Miles Pilot's shop list with the budget's own choices. */
export function sortShop(name, rules, away = 0) {
  const learned = rules.learned || {};
  const hit = Object.keys(learned).filter(p => learned[p] !== "Not counted" ? name.includes(p) : name === p || name === "CR " + p)
    .reduce((a, p) => a === null || p.length > a.length ? p : a, null);
  const stays = hit !== null && ((rules.online || []).includes(hit) || ["Online subscriptions", "Wedding", "Not counted"].includes(learned[hit]));
  if (away && !stays && !NOT_A_SHOP.test(name)) return ["Travel", away > 1 ? "known" : "guess"];
  if (hit !== null) return [learned[hit], "known"];
  if (rules.seen && rules.seen[name] && !NOT_A_SHOP.test(name)) return [rules.seen[name], "guess"];
  for (const [cat, rx] of Object.entries(rules.guess || {})) if (new RegExp(rx, "i").test(name)) return [cat, "guess"];
  return ["Needs Review", "new"];
}

/** Names never kept: people, and shops known only through a wallet, where a person's name often follows. */
export const UNKEPT = /^(UNNAMED|TRANSFER TO A PERSON)$|\b(PAYPAL|VENMO|WISE|REVOLUT|PAYLAH|PAYNOW|GRABPAY)\b|\bTRANSFER\b/;

export const digest = async text => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))), b => b.toString(16).padStart(2, "0")).join("");
/** The skill's own name for one statement's month, so the same statement read here and by Steven replaces itself. */
export const statementId = (who, card, when, month) => digest(`${who}|${card}|(${when.join(", ")})|${month}`);

/** A date misread from a picture would move a purchase to another month without changing any total, so dates must make sense. */
function checkDates({ when, sections }) {
  for (const s of sections) for (const b of s.buys) {
    const posted = dayNo(b.posted), bought = dayNo(b.date), end = dayNo(when);
    if (posted === null || bought === null || posted > end || posted < end - 36 || bought > posted || posted - bought > 60)
      no("I could not read every date in this picture for certain.");
  }
}

/** What two readings of a picture must agree on: everything that decides an amount, a sign or a month. */
export const figures = got => JSON.stringify([got.when, got.sections.map(s => [s.card, s.previous, s.paid, s.closing, s.buys.map(b => [b.cents, b.date, b.posted])])]);

/** Words found in a picture, as pdf.js would give them. `scale`: picture dots per point on an A4 page. */
export function picturePage(words, scale, height) {
  const rows = [];
  words = words.filter(w => /[A-Za-z0-9&@*-]/.test(w.text));          // stray marks
  for (const w of [...words].sort((a, b) => a.bbox.y0 + a.bbox.y1 - b.bbox.y0 - b.bbox.y1)) {
    const mid = (w.bbox.y0 + w.bbox.y1) / 2 / scale, last = rows[rows.length - 1];
    if (last && mid - last.at <= 3.5) last.words.push(w); else rows.push({ at: mid, words: [w] });
  }
  return rows.flatMap(r => r.words.map(w => ({ str: w.text, width: (w.bbox.x1 - w.bbox.x0) / scale, transform: [8, 0, 0, 8, w.bbox.x0 / scale, height / scale - r.at] })));
}

/** Banks space their columns differently, so try a few gaps. Only one that adds up to the bank's total is ever accepted. */
export function read(pages, picture = false) {
  let refused = null;
  for (const gap of [0.9, 2, 4, 0.5]) {
    try { const got = parse(linesOf(pages, gap)); if (got && picture) checkDates(got); if (got) return got; }
    catch (e) { if (!(e instanceof Refused)) throw e; refused = refused || e; }
  }
  if (refused) throw refused;
  if (linesOf(pages).some(l => /United Overseas Bank|UOB (Lady|KrisFlyer|Cards?)|KRISFLYER UOB|Citibank Singapore|CITI REWARDS|Trust Bank Singapore|MariBank|MARI CREDIT CARD|HSBC|^DBS .+ CARD NO|(KRISFLYER|LADY'?S).* CARD/i.test(l[2])))
    no("This bank's statement has a layout I do not know.");
  return null;
}

/** pdf.js text pieces as [y, x, text], joined the way the skill's Mac reader joins them. `wide`: the gap that starts a new column, in letter heights. */
export function linesOf(pages, wide = 0.9) {
  const out = [];
  pages.forEach((items, n) => {
    const rows = [];
    for (const it of items) {
      if (!it.str || !it.str.trim()) continue;
      const x = it.transform[4], y = it.transform[5], size = Math.abs(it.transform[3]) || Math.abs(it.transform[0]) || 9;
      let row = rows.find(r => Math.abs(r.y - y) < 1.5);
      if (!row) rows.push(row = { y, bits: [] });
      row.bits.push({ x, end: x + (it.width || 0), size, text: it.str });
    }
    for (const r of rows) {
      const bits = r.bits.sort((a, b) => a.x - b.x), joined = [];
      for (const b of bits) {
        const p = joined[joined.length - 1], gap = p ? b.x - p.end : 0;
        if (p && gap < b.size * wide) { p.text += (gap > b.size * 0.15 ? " " : "") + b.text; p.end = Math.max(p.end, b.end); }
        else joined.push({ ...b });
      }
      const day = /^\d\d [A-Z]{3}$/i;
      if (joined.length > 1 && day.test(tidy(joined[0].text)) && day.test(tidy(joined[1].text))) { joined[0].text = tidy(joined[0].text) + " " + tidy(joined[1].text); joined.splice(1, 1); }
      for (const j of joined) out.push([(n + 1) * 10000 - Math.trunc(r.y), Math.trunc(j.x), tidy(j.text)]);
    }
  });
  return out;
}
