# Finance Dashboard — go live

Same process as Miles Dashboard, Portfolio Command Center and Wedding Dashboard:
**private GitHub repo → GitHub Actions → Cloudflare Pages**.

**Live URL: https://finance-dashboard-153.pages.dev**

> Cloudflare appended `-153` because `finance-dashboard.pages.dev` was already claimed by
> another account — `pages.dev` subdomains are globally unique. The *project* is still named
> `finance-dashboard`, which is what `wrangler.toml`, `package.json` and the GitHub workflow
> all reference. Don't "fix" those to match the URL.

Working copy lives at `~/Projects/finance-dashboard` — **outside iCloud**, because iCloud
sync corrupts git repos. The copy in the Cowork folder is staging only; don't run git there.

Run everything from this folder.

```bash
cd "$HOME/Library/Mobile Documents/com~apple~CloudDocs/Joseph CoWork/Finance Dashboard"
```

---

## Step 1 — Local check

```bash
npm install
npm run build
npm run dev          # http://localhost:4124
```

You should see the dashboard rendering from `data/finance.json` — no figures are hardcoded
in `index.html` any more.

---

## Step 2 — Private GitHub repo

```bash
git init -b main
git add .
git commit -m "Finance dashboard: initial commit"
```

With the GitHub CLI:

```bash
gh repo create finance-dashboard --private --source=. --remote=origin --push
```

Without `gh`: create an empty **private** repo named `finance-dashboard` at
https://github.com/new (no README, no .gitignore), then:

```bash
git remote add origin https://github.com/<your-username>/finance-dashboard.git
git push -u origin main
```

Sanity check that build output and secrets aren't tracked:

```bash
git ls-files | grep -E "dist/|\.env|\.dev\.vars"   # should print nothing
```

---

## Step 3 — Cloudflare Pages project

One-time browser auth (skip if you're still logged in from the Miles deploy):

```bash
npx wrangler login
```

First deploy — this creates the project:

```bash
npm run deploy
```

Returns `https://finance-dashboard-153.pages.dev`. That's it live.

---

## Step 4 — Auto-deploy on push

`.github/workflows/deploy.yml` is already in the repo — same workflow as Miles Dashboard.
It needs the same two secrets.

**API token:** Cloudflare dashboard → profile menu → **API Tokens** → *Create Token* →
**Custom token**:

| Field | Value |
|---|---|
| Permissions | `Account` · `Cloudflare Pages` · **Edit** |
| Account Resources | Include → your account |

Shown once — copy it.

**Account ID:** Cloudflare dashboard → Workers & Pages overview → **Account ID**, right sidebar.

*(If you reuse the token from the Miles repo, it already has Pages:Edit across the account —
same token works. You still have to add it to this repo's secrets; GitHub secrets don't
carry across repos.)*

**Add to GitHub:** repo → *Settings* → *Secrets and variables* → *Actions* → *New repository secret*:

- `CLOUDFLARE_API_TOKEN`
- `CLOUDFLARE_ACCOUNT_ID`

Test:

```bash
git commit --allow-empty -m "trigger deploy" && git push
```

Watch the **Actions** tab. Green = every future push to `main` ships automatically.

---

## Where the figures come from (Joseph, 12 Dec 2026)

No monthly refresh. From September 2026 a month is its card statements plus what Joseph saves under
*What your cards don't show* on his tab. Both live in KV, not in this repo.

- **Statements** put in `~/Steven/Finance Dashboard/Card Statements/` are read by Steven's
  `statement-upload` skill, which saves month totals per card to KV and deletes the file.
- **January to August 2026** is closed history in `data/finance.json`. The Google Sheet is no longer read.
- **Wedding totals** are read live by `functions/api/wedding.js` from D1 `steven-execution`
  (`WEDDING_DB` in `wrangler.toml`). Read-only; without the binding the page says they are unavailable.

---

## The three person tabs

| Tab | Data | Notes |
|---|---|---|
| **Joseph** | `data/finance.json` | Full ledger. Has the Finance Brief. |
| **Melissa** | `data/finance-melissa.json` | Same layout, awaiting her source sheet. Everything renders as "not known", never as `$0`. |
| **Combined** | derived in the browser | Joseph + Melissa. **Never stored.** No Finance Brief. |

Balances are per person — **Cash, Investment and CPF OA**, three per tab. All nine are
typeable, including the Combined trio: a joint account is a real balance, not an
arithmetic result. Leave a Combined field blank and it falls back to Joseph's plus
Melissa's; type it and it stands on its own, and the dashboard flags it if it disagrees
with the two sides (with a one-click "use that" to adopt the sum).

### Where typed numbers are stored

Balances and edited goal amounts are saved **server-side in Cloudflare KV**, so they
survive a refresh and follow you to any device behind the same PIN. `localStorage` is
only an offline mirror.

| Piece | Where |
|---|---|
| `functions/api/state.js` | `GET` / `PATCH` the shared record. Sits behind the PIN gate. |
| KV namespace `FINANCE_STATE` | Bound in `wrangler.toml`. Namespace id `bb81418e7e044e5eae2d99dd91670cc8`. |

Writes are a **merge patch**, not a whole-document overwrite, so two devices editing
different fields both survive — a stale tab can't silently revert the other's entry.
There is no per-user identity: anyone with the PIN reads and writes the same record.
That is the intent for a household dashboard, and it is why the PIN is the only thing
protecting it.

### Attach Statement

Under **What can I do?** on the Joseph and Melissa tabs. Reads a credit-card
statement (CSV, TXT, or a PDF with selectable text — a scan will not work) entirely
in the browser, sorts the purchases into the sheet's own categories and totals them
by month.

**The file never leaves the page.** It is read in the tab, and the handle plus the
password field are cleared the moment parsing finishes. Merchant lines are shown for
checking and are never saved. Only what you tick and save leaves the browser, and only
as: month, transaction count, and per-category totals. `functions/api/state.js` rejects
anything else in an import record, as a second line of defence behind the client.

pdf.js is fetched from cdnjs on first PDF use. That is a library download — no statement
data is in the request, and it does not happen for CSV or TXT.

Payments to the card, refunds, credits and the summary block are excluded from totals.
A month can hold several statements, one part per card; they add up. January to August 2026 is
closed history, so a statement for one of those months is shown beside it, never added.

Combined adds both people's imports together. Importing happens on a person's own tab.

**The status chip** in the "Fill in what's missing" header is the live check:

- *Saved · syncs across devices* — the KV binding is working.
- *This device only — …* — the API is unreachable or the binding is missing. The
  dashboard keeps working and mirrors to `localStorage`, but nothing leaves the browser.

**Goals** and **FAQ** always run on the combined model, because goals are household-scale
and are held once, in `finance.json`. They are not duplicated into Melissa's file.

### Spending habits on Joseph's tab — Miles Pilot's spending engine

Since 2026-10-18 (Joseph's decision, recorded in CONTRACT §5) Joseph's Spending habits is a
statement review run by **Miles Pilot's engine**, not by this dashboard's own keyword list. The
statement panel moves into that card on his tab (*Attach Statement* and *Upload Joseph's
statement* both open it). Each line shows the engine's category, the MCC (marked *assumed* when
inferred from the category) and the card among his six that earns most, plus what the card he
picks for the statement earned. Mari is compared only as cashback; Trust Freedom is not in Miles
Pilot's card data and is never recommended.

- **One engine.** `engine.js` and `lib/profile.js` are fetched from Miles Pilot on every load
  through `/api/miles/script/` — never copied here.
- **One learning store.** Learned merchant rules live in Miles Pilot's D1. A correction (or a
  confirmed Claude guess) is sent server-to-server to Miles Pilot's `/service/learn`, which
  saves it to Joseph's private Miles Pilot profile **and** files a shared-rule suggestion that
  only goes live after he approves it as admin. Rules taught in Miles Pilot apply here.
- **Unknown merchants** go straight to Needs Review. Joseph sorts each one once and that answer
  becomes a learned rule. No AI is asked (Joseph, 2026-10-18: no API key).
- **Category totals** still map onto the sheet's categories and feed Expenses by category. Only
  the month, count and totals are saved here; merchant lines are not, except a phrase he chooses
  to teach (sent to Miles Pilot).
- **Old KV merchant rules** no longer classify his statements. A one-time *Move into Miles
  Pilot* control copies them across; the KV copy stays because Melissa's tab still uses it.
- Melissa's and the Combined tab keep the previous Spending habits (*Analyse my spending*).

### Connecting Melissa's sheet later

1. Fill `actuals.months`, `actuals.incomeByCategory` and `actuals.expenseByCategory` in
   `data/finance-melissa.json`, in exactly the shape `finance.json` uses.
2. Set `"source"` to the real sheet name and `"placeholder": false`.
3. Set `employment.startedWork` if her salary should be added to ledger months.

Nothing in `index.html` needs to change — the Combined tab picks it up automatically and
the "Ledger is Joseph's only" flag clears itself.

---

## Structure

| File | Role |
|---|---|
| `index.html` | Template + renderer (Finance Intern). Contains **no figures**. |
| `functions/_middleware.js` | Server-side PIN gate. Runs before every request, including `/data/finance.json`. |
| `functions/api/state.js` | Shared store for typed balances and goal amounts, in KV. Behind the gate. |
| `functions/api/miles/*`, `functions/_lib/miles.js` | Bridge to Miles Pilot's spending engine: engine script proxy, learned rules, teaching. Behind the gate; the service token never reaches the browser. |
| `.dev.vars` | Local secrets. **Gitignored — never commit.** |
| `data/finance.json` | **Joseph's dataset**, plus the household facts (goals, liabilities, emergency fund). January to August 2026 is closed history. |
| `data/finance-melissa.json` | **Melissa's dataset.** Placeholder — her source sheet has not been specified yet, so every ledger figure is `null`. Her salary is carried across from `finance.json`. Set `"placeholder": false` once it is real. |
| `wrangler.toml` | Pages project config (`finance-dashboard`, builds from `dist/`). |
| `package.json` | `dev` / `build` / `deploy` scripts. |
| `.github/workflows/deploy.yml` | Push to `main` → Pages deploy. |
| `.gitignore` | Keeps `dist/`, `.env`, `.dev.vars`, `node_modules/` out of git. |

---

## The login gate — server-side PIN

The dashboard is behind a real PIN check enforced by Cloudflare Pages Functions.
`functions/_middleware.js` runs in front of **every** request — `/`, HTML, JS, CSS and
`/data/finance.json` — and calls `context.next()` only once a valid session cookie is present.
An unauthenticated request to the JSON gets the login screen with a `401`, not your data.

### Required secrets

Set both in **Workers & Pages → finance-dashboard → Settings → Variables and Secrets**,
type **Secret** (encrypted), for the **Production** environment (and Preview if you use it):

| Name | Value |
|---|---|
| `FINANCE_PIN` | Your 4-digit PIN. The login screen draws one dot per digit, so a 4-digit PIN keeps the original design. Longer works — you just get more dots. |
| `SESSION_SECRET` | A long random string used to sign the session cookie. Generate one with `openssl rand -base64 48`. Changing it invalidates every existing session. |

**Statement classification by AI: off.** The *Classify Needs Review* button was removed on
2026-10-18 (Joseph will not create an API key); no statement review calls `/api/classify`.
`functions/api/classify.js` is still in the repo, unused, and returns 503 without `ANTHROPIC_API_KEY`.
Unresolved lines stay in Needs Review for manual sorting.
(`OPENAI_API_KEY` is still used by *What can I do* and by *Spending habits* on the Melissa and
Combined tabs, which receive only category totals.)

**Miles Pilot spending engine (Joseph's tab).** Two values:

| Name | Value |
|---|---|
| `MILES_SERVICE_TOKEN` | Secret. Must equal Miles Pilot's `FINANCE_SERVICE_TOKEN`. Generate once with `openssl rand -hex 32` and set it on both projects. Without it the engine still classifies, but learned rules are unavailable and corrections cannot be taught (the panel says so). |
| `MILES_PILOT_ORIGIN` | Plain variable, optional. Defaults to `https://milespilot.net`; set to a local Miles Pilot origin only for development. |

Neither value is ever sent to the browser, written to `finance.json`, committed to git, or
placed in `wrangler.toml`. The only thing the login page discloses is how many digits to draw.

**If either secret is missing the site returns 503 and serves nothing.** It fails closed on
purpose — a misconfiguration must not silently make the dashboard public.

### How the session works

- `POST /__auth/login` with `{"pin":"…"}` → compared server-side against `FINANCE_PIN` using a
  constant-time digest comparison.
- Correct → `Set-Cookie: fi_session=<payload>.<HMAC-SHA256>; HttpOnly; Secure; SameSite=Strict;
  Path=/; Max-Age=604800` (7 days).
- Wrong → `401 {"error":"Incorrect passcode."}`. The response never reveals the PIN or its value.
- `POST /__auth/logout` clears the cookie. The **Sign out** link in the dashboard header calls it.

### Rate limiting

Per-IP attempt counters live in the Cache API — no KV, D1 or other infrastructure. Failed
attempts get an exponential delay (250 ms doubling to a 4 s cap) and the 8th attempt within
15 minutes returns `429` until the window expires.

This is **best effort**: the Cache API is per-datacentre and evictable, and an attacker with
many IPs gets more attempts. With a 4-digit PIN (10,000 combinations) the delay is doing real
work — if you want more margin, use a 6-digit PIN and the screen will render 6 dots.

### Local development

`.dev.vars` holds the local values and is gitignored — never commit it. Use throwaway
values here; they must not match the production secrets:

```
FINANCE_PIN="0000"          # any 4 digits, local only
SESSION_SECRET="anything-long-and-random-local-only"
```

```bash
npm run dev            # wrangler pages dev — runs the middleware, port 4124
```

`npm run dev:static` still serves the raw files with Python, but that bypasses the middleware
entirely, so use it only for pure layout work.

### Verifying it after deploy

```bash
curl -s -o /dev/null -w "%{http_code}\n" https://finance-dashboard-153.pages.dev/data/finance.json
```

`401` means the gate is live. `200` means it is still public — check the secrets are set on the
**Production** environment and redeploy.
