# Plan: mint Telegram alerts + .xah stats in the dashboard

Two additions requested for XahauName. Both read from data we already have:
`packages/indexer` already subscribes to the Xahau **treasury**
(`rBSL7ebFGUt6yEMfJjCfu51xKKgR74cnRC`) and decodes its Payments/Mints.

## 1. Telegram alert on successful mint

**Where:** in `packages/indexer`, where a validated treasury mint is already
observed (the buy Payment → URIToken minted + sell offer to the buyer).

**On a confirmed mint, send one Telegram message:**
`✅ <name>.xah minted · <price> XAH · buyer <r…short> · <ledger time>` with a
link to `https://xahau.xrpl.org/transactions/<txHash>`.

**Transport:** POST `https://api.telegram.org/bot<token>/sendMessage`
(reuse the existing bot; SmartPortalApp already does this in C# —
`Crypto/FaucetTool/TelegramBot.cs`). Token + channel come from env/secret,
never committed.

**Channel:** DECIDED — reuse `@DomainChainReport`, prefix messages with
`[.xah]` so they're distinguishable from XRPName reports.

**Idempotency:** key the alert by `txHash` so restarts / ledger replays never
double-post. Only fire on `validated` + `tesSUCCESS`.

Owner: Codex (indexer/back end). No UI.

## 2. .xah stats in the dashboard

**Data:** add a sales projection to the indexer (it already holds treasury
history): `totals {xah, count}`, `daily [{date,count,xah}]`, `recent
[{when,name,buyer,xah,txHash}]`, `by_length`. Serve it at
`/xah/api/salesStats?bucket=&from=&to=` with the **same envelope** as
`/api/xrplnftv3/salesStats`, but XAH-denominated, plus a `xah_usd` rate.
Admin-only (same `X-Admin-Token`).

**Key point on "combined revenue":** XRP and XAH are different assets, so a
single combined number only makes sense in **USD** (XRP·rate + XAH·rate).
Native XRP and native XAH are always shown separately next to it.

### UI mapping — DECIDED: Option A (chain switcher)

Build Option A. B and C are kept below for context.


**Option A — chain switcher (recommended).** A segmented control
`[ All · XRPL · Xahau ]` beside the time-range buttons.
- *All*: Revenue tile = combined USD with sub-line `X XRP + Y XAH`; Domains
  sold = total with sub-line `N XRPL · M .xah`; charts stack the two chains;
  Recent sales merged with a chain badge and native price.
- *XRPL*: today's dashboard, unchanged.
- *Xahau*: `.xah` only — XAH revenue, `.xah` count, recent `.xah` sales.
- One dashboard, scales to future chains; combined view needs a XAH/USD rate.

**Option B — stacked sections.** Keep the XRPL dashboard; add a top *Combined*
strip (total USD, total domains, XRP/XAH split chips) and a new *Xahau (.xah)*
section (own KPI tiles in XAH + Recent .xah sales). Everything on one screen,
more scrolling, no toggling.

**Option C — dual-value tiles.** Each KPI tile shows both values
(Revenue: `$T · 1,234 XRP · 5,678 XAH`); charts carry a per-chain series;
recent sales merged. Most compact, but tiles get busy.

All three cover the asks: overall picture (combined USD), total .xah,
per-chain revenue, per-chain counts, and Recent sales. Recommended: **A**,
with the All view showing both the USD sum and the native split so nothing is
hidden.

Split of work: back end (projection + `/xah/api/salesStats`, Telegram) =
Codex; dashboard UI (the chosen option) = Claude.

## Data contract — `/xah/api/salesStats` (so UI and back end align)

Mirror `/api/xrplnftv3/salesStats`. Request: `?bucket=day|week|month&from=&to=`,
header `X-Admin-Token`. Response:

```json
{ "status": true,
  "data": {
    "xah_usd": 0.12, "rate_source": "…",
    "totals": { "xah": 12345.0, "count": 97, "paid_count": 90 },
    "daily":  [ { "date": "2026-12-01", "count": 5, "xah": 625.0 } ],
    "by_length": [ { "len": 3, "count": 4, "xah": 500 } ],
    "recent": [ { "when": 1734000000, "name": "hello.xah",
                  "buyer": "r…", "xah": 125.0, "txHash": "…" } ],
    "registered_total": 97 } }
```

### Option A view logic (Claude, admin/dashboard.html)
- Switcher `All · XRPL · Xahau` stored next to the existing time range.
- `XRPL` → existing path unchanged (`/api/xrplnftv3/salesStats`).
- `Xahau` → `/xah/api/salesStats`, render the same tiles/charts in XAH.
- `All` → fetch both; Revenue tile = `xrp*rate + xah*rate` (USD) with sub-line
  `… XRP · … XAH`; Domains sold = sum with sub-line `… XRPL · … .xah`; time
  chart stacks the two; Recent sales = merge, sort by time, badge each row's
  chain and show native price. If `/xah/api/salesStats` 404s, the Xahau/All
  views show a "Xahau stats not available yet" note and XRPL stays intact.

## Findings after review (2026-12-13)

**Telegram cannot be web-app-only.** The web-app is a public static bundle;
embedding the Telegram bot token there leaks it (anyone can read it and spam
the channel). There is no existing generic notify endpoint to reuse —
XRPName's `/api/domains/add2Queue` now only enqueues names; its Telegram alert
was moved server-side to the signer-verified mint-success webhook
(`XRPLNFT.createOfferedOrder`). So two safe options:
  - **T1 (web-app trigger + tiny server relay):** on mint success the /xah
    web-app POSTs to a small server endpoint (e.g. `/xah/api/notify`) that
    holds the token and forwards to Telegram. Claude wires the trigger; Codex
    adds the ~10-line endpoint. Fires only while the buyer's tab is open.
  - **T2 (server watcher):** `packages/indexer` watches the treasury and sends
    the alert itself — robust (fires even if the tab is closed), pure Codex.
  Recommended: T2 for reliability; T1 if we want it shipped from the web-app
  fastest. Either way the token stays server-side.

**Dashboard can be built client-side via @xahauname/sdk now.** The SDK client
allows `account_tx`, so the dashboard can page the treasury's history, filter
buy Payments + mints, and aggregate totals/daily/recent/by-length in the
browser — no `/xah/api/salesStats` needed to start. Fine while volume is
small; swap to the indexer endpoint later for speed/caching. This unblocks the
dashboard UI immediately.

## DECIDED: Telegram = T1, Dashboard = SDK client-side

**T1 wired in web-app (Claude, done).** On a confirmed buy Payment
(`tesSUCCESS` ⇒ the hook minted), the web-app fires fire-and-forget:

`GET /api/domains/notifyMint?domain=<name>.xah&chain=xah&price=<n> XAH&buyer=<r…>&tx=<hash>&network=<label>`

**Codex to add that endpoint** (same server as /api/domains/*): validate +
rate-limit (mirror add2Queue), then send one Telegram `sendMessage` to
`@DomainChainReport` prefixed `[.xah]`, e.g.
`[.xah] ✅ <domain> · <price> · buyer <r…> · <tx link>`. Token stays in server
config (QueueTelegramBotToken). De-dupe by `tx`. It must NOT enqueue a mint
(the Xahau hook already mints) — notify only.

**Dashboard = SDK client-side (no new backend module).** Build Option A in
admin/dashboard.html; compute the Xahau figures in the browser from the SDK's
treasury `account_tx`. Replace with the indexer endpoint only later if needed.

## REVISED Telegram (reuse existing endpoint — no new endpoint)

Decision: don't add a new endpoint. The web-app now calls the **existing**
`GET /api/domains/add2Queue?domain=<name>.xah&chain=xah&price=<n> XAH&buyer=<r…>&tx=<hash>&network=<label>`
on a confirmed buy Payment. `add2Queue` is already public, rate-limited and
chain-aware.

**Codex — one C# change in `add2Queue` (Domains.cs):** add a `chain=="xah"`
branch that sends the Telegram "Domain report" (reuse `XRPLUtils
.SendDomainReportOnce` or a direct `sendMessage`) prefixed `[.xah]`, and does
NOT append to `queue.txt` (the Xahau hook mints on-chain — no XRPL mint queue).
De-dupe by `tx`. Today `.xah` isn't in the XRPL `config.tlds`, so the call is a
harmless no-op until this branch lands — safe before and after.

## Why add2Queue returns Success but no Telegram (verified live)

`GET /api/domains/add2Queue?...&chain=xah` returns
`{"status":true,"message":"Success","data":""}` but sends nothing, because the
current C# only appends to queue.txt (Telegram was moved to the mint webhook)
and `.xah` isn't in the XRPL `config.tlds`, so it's a no-op. The web-app call
path is correct; the `chain=="xah"` Telegram branch just doesn't exist yet.

### Codex — paste into `add2Queue` (Domains.cs), right after the validation block (before the "// DomainChain Alert" comment)

```csharp
// .xah mints on-chain via the hook — don't queue; just send the Telegram report.
if (!string.IsNullOrEmpty(chain) && chain.ToLower() == "xah")
{
    var buyer = Digitvision.Portal.Core.Utilities.StrUtil.RemoveHtmlTag(HttpContext.Current.Request.Params["buyer"]);
    var tx    = Digitvision.Portal.Core.Utilities.StrUtil.RemoveHtmlTag(HttpContext.Current.Request.Params["tx"]);
    var seen  = HttpContext.Current.Server.MapPath("/NFTDomains/xah-notified.txt");
    var dup   = File.Exists(seen) && System.Array.IndexOf(File.ReadAllLines(seen), tx) >= 0;
    if (!dup && !string.IsNullOrEmpty(tx))
    {
        var botToken = System.Configuration.ConfigurationManager.AppSettings["QueueTelegramBotToken"];
        var channel  = System.Configuration.ConfigurationManager.AppSettings["QueueTelegramChannel"];
        if (!string.IsNullOrEmpty(botToken) && !string.IsNullOrEmpty(channel))
        {
            var sb   = (buyer != null && buyer.Length > 12) ? (buyer.Substring(0,6) + "…" + buyer.Substring(buyer.Length-4)) : buyer;
            var text = "[.xah] ✅ <b>" + domain + "</b> · " + price + " · buyer " + sb
                     + " · <a href=\"https://xahau.xrpl.org/transactions/" + tx + "\">tx</a>";
            var url  = "https://api.telegram.org/" + botToken + "/";
            var json = @"{'chat_id':'" + channel + "','text':'" + text.Replace("'", "\\'") + "','parse_mode':'HTML','disable_web_page_preview':'true'}";
            Digitvision.Portal.Core.Utilities.RestfulHelper.callRestSharp(url + "sendMessage", json, "POST", false);
            File.AppendAllText(seen, tx + "\n");
        }
    }
    return JObject.FromObject(new { status = true, message = "Success", data = "" });
}
```

Uses the existing `QueueTelegramBotToken` / `QueueTelegramChannel` config and the
same `callRestSharp(... "sendMessage" ...)` pattern already in this file; dedupes
by `tx`; never queues `.xah`. After this + a redeploy, the live call above posts
to @DomainChainReport.

## IMPLEMENTED in C# (SmartPortalApp, not git-tracked — lives in the working files)

Written directly (replacing the snippet-handoff plan above):
- `Crypto/XRPL/XRPLUtils.cs` → new `public static void SendXahReport(domain, price, buyer, tx)`:
  reuses the shared `SendTelegram`, same channel, same "Domainchain Report"
  format (Chain: Xahau + Xahau explorer tx link), deduped by `tx` via `_reported`.
- `Crypto/DomainChain/Domains.cs` → `add2Queue` gets a `chain=="xah"` branch that
  parses buyer/tx (tx validated 64-hex), calls `SendXahReport`, returns Success,
  and never queues `.xah`.

Remaining: **compile + deploy SmartPortalApp** (ASP.NET) and rebuild/deploy
`/xah`. No new endpoint, no hook change. Couldn't compile C# in this environment,
so build-verify on deploy.
