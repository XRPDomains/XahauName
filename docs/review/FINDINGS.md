# Current assurance findings

Reviewed: 2026-10-26. Scope: hook 0.3.0, SDK/UI verification paths, performance, tests and indexing. The [full follow-up audit](FULL-AUDIT-2026-10-24.md) recorded eight Medium findings (OCR2-01..08). All eight have implementation fixes and regression coverage; see [repair evidence](AUDIT-REPAIRS-2026-10-24.md). The refactor was subsequently installed on testnet and passed [P2 lifecycle and indexing verification](P2-TESTNET-2026-10-25.md). No new Critical/High vulnerability was confirmed; F-01 native assurance remains open.

## F-01 / P1 / IMPLEMENTED; PARTIAL NATIVE VERIFICATION: weak lifecycle reconciliation

The latest refactor is [installed and smoke-verified on testnet](TESTNET-AUDIT-DEPLOYMENT.md). This does not close the native fault-injection gate.

The candidate deployed to testnet on 2026-10-23 adds a durable cleanup journal and permissionless strong Invoke17 reconciliation, plus SDK/indexer quarantine and an explicit SDK recovery method. Initial production-WASM fault probes retained partial weak writes and exercised repair/replay; the cumulative native follow-ups below now cover selected actual API-error paths. They do not certify arbitrary consensus/process failures.

The original gate required failures at journal, primary/index/root/identity boundaries, actual native outcomes, committed HookState and strong recovery retry. Selected boundary and maximum-inventory cases are now covered below. Expiry/stale callbacks, safe refund retry/settlement, legacy lost evidence and broader native failure coverage remain open. See [fix details](RECOVERY-AND-CLIENT-FIXES.md).

**Native follow-up, 2026-10-26:** [Isolated verification](P2-STANDALONE-2026-10-26.md) covers 31 selected native state_set errors across first claim, transfer and burn, partial weak persistence, SDK quarantine, failed strong repair with unchanged state, successful repair/retry and native indexer quarantine/recovery replay. Production issuance also handles duplicate-mint failure with one successful refund; a failed refund retains pending/correlation. Injection uses separately built test-only wrappers, not arbitrary engine/process faults. Later follow-ups below extend offer and maximum-inventory coverage. This evidence does not authorize mainnet deployment.

**Refund diagnostics:** the SDK exposes tracked `refundTxHash` without extra registration-read RPC and an explicit `registrar.getRefundStatus()` for validated matching Payment receipts, bounded by the state snapshot. It distinguishes failed, paid-but-tracked, unvalidated and unknown outcomes; none authorizes payment retry. A [journal/strong-queue proposal](REFUND-RECOVERY-DESIGN.md) documents the double-payment boundary and migration requirements; no refund retry opcode is implemented.

[Native paid-tracking evidence](REFUND-DIAGNOSTICS-2026-10-26.md) now confirms a validated successful refund whose callback cleanup fails, leaving pending/correlation. SDK diagnosis returns paid with operator settlement required; additional ledger closes do not pay twice. The isolated run has 21 checks; only this cleanup-fault case replaces issuance with a guarded test-only copy. Production issuance remains close to its static instruction ceiling, so adding a journal requires resource planning.

[Offer and maximum-inventory follow-up](OFFER-AND-LIMITS-2026-10-26.md) verifies a production emitted offer rejected by a recipient hook, one successful refund, reserved treasury-token cleanup/reissue, full 15-address/15-custom inventory at maximum byte lengths, atomic overflow rejection and selected mid-cleanup failures with repair. Native indexer replay verifies the same stages. This closes those selected test gaps; it does not implement refund retry or certify all failure interleavings.

### Native evidence required for the mainnet candidate

Target window is early 2027. Run the [standalone production baseline](P2-STANDALONE-2026-10-26.md) on a disposable ledger with NetworkID 65535. Repeat against the intended mainnet node revision and amendment set before release. Record the node build and commit, amendments, Hook artifact hashes, validated receipts and relevant before/after state. Record any test-only artifact or modified runtime separately.

| Case | Evidence required to pass |
| --- | --- |
| Emitted mint, offer or refund expires | Validated ledger advances beyond the emission's last ledger. Capture the native expiry outcome, callback metadata if present, token custody, pending state and refund correlation. An unresolved outcome remains blocked from another payment or refund. |
| Callback arrives after its correlation is superseded | The active registration and refund correlation remain intact. The earlier callback produces no additional payment, ownership change or cleanup of the active registration. |
| Refund succeeds while settlement is incomplete | Validated receipts and balance deltas show exactly one refund. Repeated verification preserves the paid outcome. Any proposed settlement operation must be idempotent. |

The refund retry design stays open until these native outcomes are recorded. Compare the next callback and strong settlement implementation against the unchanged guard limits before freezing its protocol. Track separate evidence for legacy pending records, which lack the proposed journal's payment provenance. See the [refund recovery design](REFUND-RECOVERY-DESIGN.md).

**Preparation on 2026-11-27.** The Windows host had no installed WSL Linux runtime, Docker or `xahaud` on PATH. The configured localhost RPC refused connection, and this checkout had no built Hook artifacts. The seven offline SDK refund diagnostics tests passed, including a receipt after the selected snapshot. Native expiry and callback ordering remain unverified.

**Baseline on 2026-12-01.** A local build from `7968d7f` used the pinned npm compiler dependencies outside Docker and the unchanged guard checker in WSL. All ten Hook WASM SHA-256 values matched the testnet manifest and passed the checker. The source SHA-256 values for `issuance` and `authorization` differed from the manifest despite matching WASM. Resolve the source provenance discrepancy when preparing the mainnet manifest. The issuance callback measured 63,466 instructions against the 65,535 limit.

The production-only standalone baseline on NetworkID 65535 passed 18 checks and 16 signed transactions validated as `tesSUCCESS`. It covered Hook installation, purchase, mint and offer, claim, record writes, transfer, burn and repeated reconciliation. Local receipts are in `hook/build/current/mainnet-audit-baseline-2026-12-01/`. Expiry and out-of-order callbacks remain open.

**Refund and expiry controls on 2026-12-01.** The standalone production artifacts passed 20 checks with the refund cases enabled. Validated receipts and balance deltas show one successful refund after mint rejection. A refund rejected by the native destination-tag rule retained pending state and correlation. Removing the recipient flag did not trigger another payment. Independent receipt reads matched the parent hashes and confirmed that both mint/refund pairs landed inside their emission ledger windows.

A separately signed ordinary Payment submitted at ledger 88 with `LastLedgerSequence=86` returned `tefMAX_LEDGER`. It did not enter the closed ledger or change the sender's validated balance or sequence. The `tx` RPC can return an unvalidated result for a rejected submission, so the control checks validation and closed ledger contents. Local evidence is in `hook/build/current/mainnet-audit-refund-2026-12-01/`. These controls leave emitted transaction expiry, native `EmitFailure` handling for that expiry, and obsolete callback ordering open.

### Ownership and treasury authority

The production standalone baseline now checks a verified primary name before transfer, clears the old owner's primary and profile on acceptance, verifies the new owner's profile and primary writes, and confirms that burn clears the new owner's primary. The run passed 20 checks. Local receipts are in `hook/build/current/mainnet-audit-ownership-2026-12-01/`.

The [authorization handler](../../hook/src/handlers/authorization.c) checks both root ownership and native custody for ordinary owner mutations. Treasury reset is an explicit exception. The [control handler](../../hook/src/handlers/control.c) allows the treasury to clear records and the primary selection. Owner-only burn depends on retaining the installed Hook chain for these burnable tokens. Review both treasury powers in the mainnet signing and upgrade policy. See [owner-only burn verification](OWNER-ONLY-BURN.md).

**Treasury pause exercise on 2026-12-01.** With `STANDALONE_PAUSE=1`, the production standalone run validated treasury pause and resume. A new purchase was rejected with hook code 52 and left the name available. An existing offer could be claimed during the pause. A new purchase after resume reached `awaitingClaim`. The run passed 22 checks. Local receipts are in `hook/build/current/mainnet-audit-treasury-pause-2026-12-01/`.

The [testnet deployment runner](../../hook/deploy/testnet.cjs) checks installed hashes, simulates SetHook, journals the intended transaction before submission, waits for validation and compares namespace state after submission. Its single testnet seed signing path is specific to testnet. Mainnet needs a separately reviewed signing flow with an explicit quorum, key custody and recovery.

**Multisign and SetHook rehearsal on 2026-12-01.** The standalone run with `STANDALONE_QUORUM=1` used a disposable 2-of-3 list and verified the disabled master-key flag. Two signers paused issuance and updated a test parameter on the admin Hook slot with SetHook. All ten Hook hashes, 17 namespace entries and verified ownership were preserved. A different pair resumed issuance. The combined run passed 23 checks with 28 validated signed transactions, including the expected pause rejection. Local evidence is in `hook/build/current/mainnet-quorum-verified-2026-12-01/`.

**Open mainnet gate.** Two separate negative controls on this standalone build, `2026.10.16-dev+4158`, produced validated `tesSUCCESS` with one unit-weight signature against a validated quorum of two. The signer list and disabled master-key flag were independently verified. The result is scoped to this local environment. Escalate the discrepancy for node review and require a passing negative control in an environment representative of the proposed mainnet node and amendments before relying on quorum. The positive SetHook exercise changed a parameter on unchanged WASM. Repeat preflight, state comparison and recovery rehearsal with the actual mainnet candidate, fixed manifest and intended signers.

**Client and indexer rehearsal on 2026-12-01.** The indexer replayed 18 validated ledgers from the ownership run. Its owner agreed with the SDK's pinned-ledger read at claim, transfer and burn. A SQLite restart at the transfer checkpoint preserved ownership and allowed replay to continue. In the SetHook run the indexer stopped at the deployment change even though the WASM hashes were unchanged. After checking all ten slots, a fresh projection bootstrapped at the validated SetHook ledger and replayed the following six ledgers through burn. A fresh projection starts at its new snapshot, so archive the earlier store and account for event cursor handover before a production upgrade.

**Initial install verification.** The [mainnet preflight commands](../NETWORKS.md#offline-mainnet-candidate-check) validate the candidate offline, read initial-install treasury state and verify an initial SetHook receipt. The read checks were exercised on standalone NetworkID 65535 with a fresh funded treasury and one disposable signing key. Empty slots passed before installation, the validated receipt matched the unsigned draft and all ten installed hashes, and repeating initial-install preflight rejected the occupied slots. The verifier also rejected an altered draft and a conflicting network identity. Live mainnet checks require a nominated treasury and reviewed candidate.

### Mainnet work plan status

| Work package | Current evidence | Required to close |
| --- | --- | --- |
| Payment lifecycle | Production baseline, refund outcomes and ordinary Payment expiry have standalone evidence | Native emitted expiry, callback ordering and an operator path for unresolved obligations |
| Treasury signing | Single-owner install and pause rehearsed. The local quorum discrepancy is documented above. | Confirm the intended treasury policy and validate it in a representative environment |
| Release candidate | Candidate generation derives all ten slots, source hashes and WASM hashes from the checked commit and verification evidence | Nominate the public treasury and namespace, independently reproduce the artifacts, review the manifest and record the provenance differences from testnet |
| SDK, app and indexer | The existing testnet DApp is the release baseline. Quotes include the issuance pause flag. Initial-install verification exports the DApp config, and the mainnet app requires all ten Hook hashes in validated slot order. Pinned SDK ownership reads agreed with native indexer replay. | Validate the production configuration, wallet flow and indexer handover against the reviewed candidate |
| Controlled rollout | Manual prepare, simulate, offline sign and receipt verification are documented | Approve deployment and run the mainnet smoke test before opening registration |

### Revenue forwarding

The candidate adds an optional treasury-controlled receiver. With no receiver configured, purchases continue to settle into treasury. The current operation only changes configuration and cannot transfer XAH. All ten candidate artifacts passed the guard checker and 285 Hook checks. The standalone run with `STANDALONE_REVENUE_CONFIG=1` passed 21 checks and 22 validated signed transactions, including empty default state, set, replacement, removal and the regular domain lifecycle. The candidate has not been installed on a public network.

On 2026-12-02, the nominated mainnet treasury's Collect flag was enabled and independently verified on NetworkID 21337. All Hook slots were empty. An unsigned SetHook rehearsal for the ten checked artifacts succeeded against that treasury using the standard XahauName namespace and returned a fee of 35.397010 XAH. Recheck the finalized manifest, slot state, fee and ledger window immediately before manual signing. This rehearsal did not install Hooks.

Automatic forwarding needs distinct accounting for paid purchases and administrative registrations, which currently share the pending amount field. Release revenue only once after the initial native claim and lifecycle reconciliation succeed. Purchases with an unresolved refund or recovery journal remain liabilities. Establish a conservative treasury balance floor covering open liabilities, the native reserve and operating fees before any payout is queued. Legacy pending purchases without reliable accounting need an explicit starting-balance review before forwarding is enabled.

Queue only a bounded amount of released revenue in a strong transaction, recording the amount, selected destination and emitted transaction identity. Changing or clearing the receiver affects new payouts. Keep unknown outcomes reserved until independently settled and require a validated failure before considering another attempt. Prove that recipient rejection, expiry, stale callbacks, repeated settlement and treasury rotation cannot result in a duplicate payout or reduce backing for an outstanding refund.

## F-02 / P1 / FIXED in working tree: missing validation flag could pass a receipt

transactionResult rejected only validated:false, allowing an omitted flag to pass if acknowledgement metadata looked successful. It now requires validated:true. The new regression removes the flag and requires NOT_VALIDATED. Native offer submission already required true.

## F-03 / P2 / FIXED for public facade: owner/profile reads were not verified by default

Public client.getOwner/describe (and the deprecated owner resolve alias) formerly delegated to state-only defaults despite documentation describing verified identity. They now default verifyOwner:true and reject native/root mismatch. An explicit verifyOwner:false and low-level resolver default remain available for advanced state inspection and are documented as unverified. The mismatch regression covers public owner/profile methods.

## F-04 / P2 / IMPROVED: technical error strings and incomplete attribution

The UI exposed raw RC/engine messages. explainError now gives English messages, stage, action/recovery guidance, transaction hash and the actual failing handler from installed hashes. The requested handler is retained separately. Underpayment50 is distinguished from native insufficient-balance/fee/reserve failures. Weak failure with validated tesSUCCESS explicitly says the native operation is confirmed and needs recovery.

Raw technical text and hook executions stay in Activity. Unknown submission outcome never gets automatic retry guidance. Read-only native simulations verify insufficient payment, native owner reserve and low-fee rejection; the low-fee result now has a dedicated SDK explanation. These are bounded [P2 simulation cases](P2-TESTNET-2026-10-25.md), not exhaustive fee/reserve or consensus/fault coverage. Neither unit messages nor simulation establishes weak recovery.

## F-05 / policy / DOCUMENTED: successful overpayment has no change refund

The hook rejects underpayment but accepts a larger payment. The SDK sends the quoted price exactly. A raw caller paying more does not receive an automatic difference refund on success. Existing failure-refund logic is a separate path. Keep this policy explicit; decide separately whether a future version should require exact payment.

## F-06 / architecture / INITIAL IMPLEMENTATION: developer indexer and event API

The [indexer package](../../packages/indexer/README.md) provides a v1 metadata decoder, ordered full-ledger replay, SQLite projection/checkpoint/outbox, HTTP/SSE example and an optional SDK HTTP reader. The [P2 native run](P2-TESTNET-2026-10-25.md) verifies 19 owners at a pinned snapshot, 51-ledger/225-transaction replay, 71 persisted events and real subscription/reconnect, ending with an independent 88-entry state match. Shared network profiles cover testnet/mainnet transport while requiring a separate mainnet deployment. Production scalability, PostgreSQL, multi-version migration and complete native failure/recovery proof remain open. Public-RPC full-ledger bootstrap remains expensive. See [implementation evidence](INDEXER.md) and the earlier [events/indexing design](EVENTS-AND-INDEXING.md).
