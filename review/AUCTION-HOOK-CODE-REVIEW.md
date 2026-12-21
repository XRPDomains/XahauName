# Auction Hook release review

Scope: release/auction-15020591 (252e3b7), Xahau Testnet installation at ledger 15020591. Reviewed the source tree, ran the xahau-hooks-dev 1.7.0 lexical checker, verified the ten archived WASM hashes in slot order, and reran the project evidence gate. No source or deployment changes were made.

## Findings

1. **Issuance pause read should fail closed** (hook/src/handlers/issuance.c, line 49). The mint path stops for the one-byte paused value. It continues when the read returns an unexpected error, length or byte. The admin writer defines two ordinary states: a missing key and a one-byte value of 1. Handle missing as enabled, 1 as paused, and other outcomes as state errors before minting. Add tests for these distinctions. No such failure was observed on the network.
2. **Check the account read before comparing authority** (hook/src/common.h, line 489). The shared owner check compares a local buffer without confirming that hook_account supplied 20 bytes. Require the full result before comparing. The fixed-size call normally succeeds; no unauthorized write was observed.
3. **Check the issuer read before deriving the token ID** (hook/src/handlers/issuance.c, line 78). Require a 20-byte account read or roll back before using the issuer in the token identity calculation. This is a defensive error-path check.

## Evidence and limits

The installed slot list matched the report. All ten archived binaries matched the report's ordered hashes. The gate returned TESTNET_EVIDENCE_VERIFIED for 27 cases and 141 distinct transactions. Twenty cases used the receipt path, six used candidate-WASM simulations, and R04 used a pinned ownership snapshot. These are historical receipts and local replays.

The skill's lintSource function returned 44 hints across 20 source files: two discarded API results and 42 loop review hints. Some flagged loops request full unrolling. Lexical hints do not establish the loop structure of compiled WASM. This review did not independently rebuild the candidate, rerun a WASM guard checker, or trace every callback and loop.

Before approving a changed candidate, regenerate the binaries, compare slot hashes and guard results, and repeat the applicable tests against the changed bytes. The existing 27-case result applies to the archived candidate.
