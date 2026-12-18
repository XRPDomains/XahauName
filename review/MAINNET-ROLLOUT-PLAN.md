# XahauName Mainnet rollout plan

The Hook candidate passed all 27 Testnet cases and the Mainnet upgrade simulation. The Auction page is available in the local web app. Public deployment and Mainnet signing are pending.

| Release reference | Value |
| --- | --- |
| Testnet installation ledger | 15020591 |
| Testnet installation transaction | A27ECD5C4FBA47F9DEBD80C6D06F9750031241F1254D6B38A3F6FAE17749463E |
| Source branch | release/auction-15020591 |
| Source commit | 252e3b7f4c43d7a9d5814716dddb749e18041a3c |

## 1. Freeze the Hook candidate and verify the starting policy

- Use the ten reproducibly built WASM files. Slot 4 handles both setting and clearing text records. Slot 5 handles auctions. Keep the source commit, ordered Hook hashes, namespace and gate results in the release record.
- Read the auction policy from the ledger before opening the first campaign. If the namespace has no auction configuration, verify standard registration as in case A01. If a configuration exists, display and apply its stored values.
- Test SDK and interface changes against the affected workflows. Changes to WASM or installation parameters require a new candidate and a fresh gate run.

## 2. Upgrade the SDK before switching the Mainnet deployment

- Support both slot layouts. On the legacy layout, verify clearText receipts against the clear-text Hook. On the candidate layout, verify both setText and clearText against set-text. Check all ten hashes in order and derive auction support from the verified deployment profile.
- Preserve the registration, profile and transfer APIs. Add reads for campaign policy, opening prices for one- to four-character names, ledger time, round status, leading bidder, next valid bid, refundable credit and pending claims. Use integer drops and the Hook's rounding rules.
- Add transaction builders for opening a round, bidding, closing, minting, claiming an offer and withdrawing a refund. Expose registry configuration through the admin API. Verify receipts against the network, Hook, round and expected outcome.
- Test both deployments. Cover clearing a legacy name's text, rejecting an incorrect slot order, distinguishing an unregistered name from one available for direct purchase, handling signing errors and recovering the interface after a validated transaction followed by a disconnect.

## 3. Integrate auctions into the existing web app

- Use the existing hash route `#/auction`. The scaffold looks up names through the SDK, links registered names to their profiles and identifies cases where auction eligibility has yet to be checked.
- Use the same SDK classification in Find a name and Auctions. Open the profile for registered names, offer direct registration for eligible names, open or display the round for auction names and show the next step for pending issuance.
- Show the campaign opening and closing times separately from each round's deadline. Display opening prices, the next valid bid and extension rules. The wallet view should show leading bids, awards awaiting claim and refundable balances. Use the indexer for discovery and refresh the round and price from the ledger before signing.
- Claude owns the visual handoff: layout, typography, spacing, responsive behavior, and loading, empty and error states. Keep permissions, network selection, deployment verification, transaction construction and receipt handling in the SDK or controller. Check deep links, browser history, keyboard access and mobile layouts.

## 4. Build a shared admin area for registration and auctions

- Bring existing registrar operations into one admin area. The overview should show the network, registry, pause state and auction policy, with a lookup that previews the effect on a specific name.
- Registration settings cover ten pricing tiers, TLD availability, name issuance and pausing or resuming minting. Auction settings cover campaign dates, eligible lengths, four opening prices, fixed and percentage bid increments, round duration, extension window and maximum extension.
- Include the revenue destination, referral rate and budget, metadata URI, per-name profile reset and transaction history. Give stopping new auction rounds and pausing registration/minting separate controls. Show how a mint pause affects winners waiting to claim.
- The ledger holds one active policy. Keep drafts in the application. Before signing, show the current and proposed values, network, account and affected operations. After validation, read the stored policy back from the ledger. Restrict admin changes to the authorized registry account and allow public information to be viewed separately.

## 5. Rehearse on Testnet and release compatible clients

- On the legacy deployment, test wallet connection, purchase and claim, lookup, profiles, text updates and removal, transfers and primary names. On the candidate deployment, compare a pre-existing name's token ID, owner, primary name and text records across the upgrade.
- Create a test campaign from Admin. Follow the user journey from name discovery through bidding, closing, claiming and refunds. Test changing length groups, stopping new rounds and displaying outstanding obligations.
- Pin the tested SDK version in the web app. Produce a staging build for Claude's interface work, then rebuild and test the final version, including deployment mismatch detection.
- Release dual-layout clients before the registry upgrade. Keep Mainnet on its installed manifest and enable auction operations only for the verified auction deployment. Stage the new web build and manifest for the switch after installation.

## 6. Refresh the approval package and upgrade Mainnet

- Immediately before approval, verify the registry, slot order, namespace, account sequence, balance and current fee. Snapshot active names and pending purchases, mints and offers. Record the payer, recipient and next action for each pending transaction.
- Prepare a fresh unsigned SetHook with a new ledger expiry. The earlier draft returned terQUEUED. Simulate the exact payload at the fee under review and verify success before approval. Obtain a fresh quote for the approval package.
- Obtain approval for the payload and fee before signing. Signing and submission require explicit release authorization. Record the transaction hash and wait for ledger validation.

## 7. Switch manifests, verify existing names and open the first campaign

- After SetHook validates successfully, read all ten slots and the namespace. Inspect transaction metadata, control tokens and profiles. Reconcile pending operations against the snapshot at the upgrade boundary, accounting for intervening user activity.
- Switch the SDK, web app and indexer to the verified deployment. Check public reads, wallet connection, profiles, direct registration and short-name routing. Verify which web build is being served.
- Once operations are ready, have the admin approve the first campaign policy. Monitor rounds, offers, claims, refunds and settlement. If an incident occurs, stop new rounds using the appropriate policy and continue servicing existing obligations. Reverting the Hook requires a state compatibility review and separate transaction approval.

## Completion criteria

The rollout is complete when Mainnet has a validated installation receipt; the SDK, web app and indexer agree on the deployment; existing names and direct registration work; the admin can read back the saved policy; and Auctions displays and processes a live round correctly.
## Local staging handoff for the interface review

Build the candidate from the repository root with `npm --prefix web-app run build:auction-testnet`. The command selects network 21338 and the registry installed at ledger 15020591 for both the app and its generated deployment reference. Preview it with `npm --prefix web-app run preview`. The compiled site is in `web-app/dist/`.

- Open `#/auction` for name lookup, round details, bidding, closing, winner minting, refund credit and the link to incoming claim offers. Find a name uses the SDK quote to route auction-reserved names here.
- Open `#/admin` for the public registry overview and name preview. Connecting the registry wallet exposes registration controls and the auction policy editor. The four length selections govern new rounds. Existing rounds use their stored rules. Amounts are in drops, campaign timestamps use the Xahau epoch, and durations use seconds.
- The view templates are in `web-app/src/auction.ts`, `web-app/src/admin-policy.ts` and `web-app/src/app-markup.ts`. Preserve form names, element IDs, submit handlers and live regions when restyling. Transaction handling and ledger reads belong in the controller and SDK.
- From `web-app/`, run `node tests/auction-staging-smoke.mjs` to verify the compiled site's registry identity, disconnected admin view, legacy name lookup, settled round and history navigation in Chrome. This check uses public Testnet reads.
- Remaining rehearsal work includes wallet-signed Testnet transactions through the new screens and indexed discovery of rounds by wallet. The current round lookup starts with a specific name.
