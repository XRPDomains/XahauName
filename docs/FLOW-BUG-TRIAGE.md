# Registration flow — bug triage (wallet-kit vs XahauName)

Mainnet (`networkId 21337`, treasury `rBSL7eb…cnRC`). Observed on 2026-12-12:

- Connect: wallet reports success, but the dapp needs several taps to bind and
  often drops the session.
- Payment step: errors.
- Final step (`Accept offer`): errors; `Claim` from "My names" also fails.
- On-chain truth (treasury account): **Payment OK, mint OK, `URITokenBuy` is
  never submitted by the buyer.**
- Mobile fails more often than laptop.

## The sign/submit boundary (who owns what)

The SDK only **builds** a transaction and hands it to a signer:

    registrar.ts  → ctx.submit(tx)              (XahauName: builds URITokenBuy etc.)
    index.ts:301  → this.signer.signAndSubmit() (delegates to the injected signer)
    app.ts:186    → createWalletSigner(kit.manager, …)   (wallet-kit: signs + submits)

So everything up to and including building `URITokenBuy` and deciding the
registration **stage** is XahauName. Opening the wallet, the mobile deep-link,
collecting the signature and submitting is **wallet-kit**.

## Bucket A — wallet-kit (shared package)

1. **Connect needs several taps / drops the session.**
   `kit.manager.on('connected', syncWallet)` fires, but `getAccount()` lags or
   the event repeats, so the web-app retry loop (`syncWallet`, app.ts:193) has
   to re-run. Root cause is in wallet-kit's connect lifecycle / connectButton
   (`createWalletKit` connectButton target `#connect-wallet`, `autoReconnect`).
   web-app only works around it.

2. **`URITokenBuy` never reaches the ledger even though the flow asked to sign.**
   If `claim()` is reached (see B2) but no `URITokenBuy` appears on-chain, the
   signer never obtained a signature — wallet-kit's `createWalletSigner` →
   mobile deep-link to Xaman/GemWallet/Xyra did not round-trip. This is the
   strongest match for "mobile worse than laptop": the sign request opens the
   wallet app but the signed blob never returns, so `signAndSubmit` never
   submits. Owner: wallet-kit (deep-link / return-to-dapp handling).

## Bucket B — XahauName (SDK `packages/sdk` + web-app)

1. **Stage detection may block the claim before signing is ever attempted.**
   `claim()` (registrar.ts:266) submits `URITokenBuy` only when
   `getRegistrationStatus(domain)` returns `stage === 'awaitingClaim'` **and**
   `recipient === signer`; otherwise it throws `NOT_CLAIMABLE` / `NOT_RECIPIENT`
   and **no URITokenBuy is built**. If the treasury's `URITokenCreateSellOffer`
   is not being read back as `awaitingClaim` on mainnet, the flow dead-ends here
   and the UI shows "Payment needs checking". Owner: XahauName SDK
   (`getRegistrationStatus` / offer read on mainnet).

2. **Payment-step error surfacing.** The generic "We could not complete this
   action. Open Activity for details" is the web-app fallback
   (`explainError` → `notice`, app.ts:172). It hides the real `engineResult`.
   Owner: XahauName web-app (surface the engineResult/`tec*` in Activity so the
   above can be told apart without the explorer).

## The one decisive test

Run the claim **on laptop** (readable logs), open **Activity** / console:

| What you see                                   | Bucket | Fix location |
|------------------------------------------------|--------|--------------|
| `NOT_CLAIMABLE` / `NOT_RECIPIENT`              | B1     | SDK `getRegistrationStatus` offer read on mainnet |
| `URITokenBuy` submitted, returns `tec*`/`tem*` | B (hook/offer) | SDK params / hook; read `engineResult` |
| No `URITokenBuy` line at all, wallet opened    | A2     | wallet-kit deep-link / signature return |
| Connect re-fires / needs retries               | A1     | wallet-kit connect lifecycle |

## UI (done, Claude)

- Route-heading focus box removed (styles.css, tabindex=-1 targets) — commit
  `509669d`. Needs a `/xah` rebuild to ship.
