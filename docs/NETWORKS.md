# Network and deployment configuration

All reusable client packages share the SDK's `XAHAU_NETWORKS` and `resolveNetworkConfig`. No handler, decoder, balance resolver or signer should infer testnet from a treasury address.

| Setting | Testnet | Mainnet |
| --- | --- | --- |
| Profile name | `testnet` | `mainnet` |
| NetworkID | 21338 | 21337 |
| Public WebSocket | `wss://xahau-test.net` | `wss://xahau.network` |
| Wallet Kit ID | `xahau-testnet` | `xahau-mainnet` |
| Bundled name-service deployment | Verified XahauName Testnet | Verified XahauName Mainnet |

Transport values follow the [official Xahau node configuration](https://xahau.network/docs/infrastructure/installing-xahaud/). SLIP-0044 XAH coin type stays **21337 on both networks**; it is not the testnet NetworkID.

```ts
import {resolveNetworkConfig, XahauNameClient} from '@xahauname/sdk';
const config = resolveNetworkConfig({network: 'testnet'});
const client = new XahauNameClient(config);
```

The same `config` is accepted by `createIndexer({network: config, storage})`. To use a private/archival endpoint, provide `wss`; actual network identity is checked on connection.

## Mainnet switch

`resolveNetworkConfig({network: 'mainnet'})` selects the bundled XahauName Mainnet deployment. After a Hook upgrade, use the public `clientDeployment` from the verified installation report as an override until the preset is updated.

```ts
const config = resolveNetworkConfig({network: 'mainnet', deployment: {
  expectedNetworkId: 21337,
  treasury: mainnetManifest.treasury,
  namespaceId: mainnetManifest.namespaceId,
  hookHashes: mainnetManifest.hookHashes,
}});
```

The override replaces the complete deployment. A testnet manifest with NetworkID 21338 is rejected when Mainnet is selected. The Testnet preset remains available through `resolveNetworkConfig({network: 'testnet'})`.

For the local example indexer server:

```text
XAHAU_NETWORK=mainnet
XAHAU_DEPLOYMENT_FILE=/absolute/path/to/mainnet-client.json
XAHAU_INDEX_DB=/absolute/path/to/mainnet.sqlite
```

`mainnet-client.json` contains the deployment object above, not private signing material. Use separate databases per network/deployment; storage identity prevents accidental reuse.

For the DApp, populate `VITE_DEPLOYMENT_JSON` from the `clientDeployment` object in the verified installation report. The mainnet app requires explicit NetworkID `21337` and all ten distinct Hook hashes. On connection it checks the validated treasury's exact slot order before attaching the wallet signer.

```powershell
$report = node hook/deploy/check-mainnet.cjs $candidate --verify-install $txHash | ConvertFrom-Json
if ($LASTEXITCODE -ne 0 -or $report.result -ne 'INSTALL_RECEIPT_VERIFIED') {
  throw 'Installation verification failed'
}
$env:VITE_NETWORK = 'mainnet'
$env:VITE_DEPLOYMENT_JSON = $report.clientDeployment | ConvertTo-Json -Depth 5 -Compress
$report.clientDeployment | ConvertTo-Json -Depth 5 |
  Set-Content -Encoding utf8NoBOM $mainnetClientFile
$env:XAHAU_NETWORK = 'mainnet'
$env:XAHAU_DEPLOYMENT_FILE = $mainnetClientFile
$env:XAHAU_INDEX_DB = $mainnetDatabase
```

`VITE_WSS` optionally overrides the transport. These values are public and bundled into a production frontend. Keep seeds out of `VITE_` variables. Restart Vite after changing dev configuration and rebuild the production bundle when preparing a release. Signing network, balance requests, reader/writer deployment, explorer links, faucet visibility and page network labels follow this configuration.

## Deployment is a separate operation

Use `hook/deploy/testnet.cjs` and the live transaction tests on Testnet. The following sections cover preparing and verifying a mainnet installation. See the [audit findings](review/FINDINGS.md) for outstanding recovery and signing checks before changing the deployment.

### Offline mainnet candidate check

Build and test the Hooks from the candidate commit with `npm run hook:build` and `npm run hook:test`. Generate the unsigned candidate manifest from the checked artifacts and the nominated public treasury and namespace.

```powershell
node hook/deploy/check-mainnet.cjs --create-candidate $treasury $namespace |
  Set-Content -Encoding utf8NoBOM $candidate
```

Review these public fields before treating the file as a release candidate.

| Field | Expected value |
| --- | --- |
| `schemaVersion`, `network`, `networkID` | `1`, `xahau-mainnet`, `21337` |
| `sourceCommit` | Full Git SHA of the reviewed candidate checked out locally |
| `treasury`, `namespace` | Reviewed public treasury address and nonzero uppercase 64-hex namespace |
| `handlers` | All ten entries in the order specified by [handlers.json](../hook/config/handlers.json) |

Each handler includes `name`, zero-based `position`, `bytes`, lowercase `sha256`, lowercase `sourceSha256`, uppercase ledger Hook `hash`, `instructionCounts`, uppercase `hookOn` and `hookCanEmit`, integer `hookApiVersion`, and integer `flags`. Use candidate build proofs for the source hash, artifact checksum and instruction counts. Review the slot policies against the intended deployment.

```sh
npm run mainnet:preflight -- /absolute/path/to/candidate.json
```

`OFFLINE_PREFLIGHT_PASS` confirms local consistency with the candidate commit, built artifacts, Hook regression evidence and the current slot policy. The check operates offline and requires no private key. Signing readiness also requires representative quorum and recovery evidence, an independently reviewed candidate, and a separate ledger preflight. See [open mainnet gates](review/FINDINGS.md).

For the initial installation on a reviewed treasury with empty Hook slots, emit the unsigned draft after the same checks.

```sh
node hook/deploy/check-mainnet.cjs /absolute/path/to/candidate.json --draft-install
```

The JSON report includes `purpose: "INITIAL_INSTALL_UNSIGNED_DRAFT"` and the proposed `transaction`. For an upgrade of occupied slots, prepare and review the slot changes against the installed deployment.

Before signing, run the read-only mainnet check against the candidate treasury.

```sh
node hook/deploy/check-mainnet.cjs /absolute/path/to/candidate.json --ledger-preflight
```

The report pins treasury and Hook slot reads to one validated ledger. It reports balance, sequence and available signing methods, and exits with a nonzero status if the slots are occupied, collect is disabled or signing information is insufficient. A passing snapshot still requires a fee estimate, reserve assessment, simulation and an independently checked expiry immediately before signing.

After an independently submitted initial install, verify its receipt and installed Hook hashes at the ledger that validated it.

```sh
node hook/deploy/check-mainnet.cjs /absolute/path/to/candidate.json --verify-install TRANSACTION_HASH
```

The verifier checks all ten submitted slot payloads against the reviewed draft and all ten installed hashes against the manifest. The result describes that installation ledger. Compare the current deployment again before enabling the application.

### Estimate SetHook funding

Run `node hook/deploy/check-mainnet.cjs $candidate --quote-install` to quote the unsigned ten-slot payload on mainnet. It reports the Hook-specific fee and account reserve values, requires no signing key and does not submit a transaction.

The treasury budget consists of the current transaction fee, the account reserve plus its owner reserve after installation, and an operational buffer for later transactions and Hook activity. The standalone initial install occupied ten owner reserve units. Use the target network's actual reserve settings and simulate with the nominated treasury before signing. Initial creation and reuse of Hook definitions can have different fees. See [Xahau transaction fees](https://xahau.network/docs/features/transaction-signing/transaction-fees/).

### Manual single-owner initial installation

Use a candidate that has cleared the [mainnet release gates](review/FINDINGS.md). Keep the candidate, unsigned preparation and signed result in a private directory outside the checkout. The commands below target a treasury whose master key is its only configured signing method.

1. Run the ledger preflight. After reviewing the treasury balance and reserve, set a fee cap in drops and prepare immediately before signing.

   ```powershell
   node hook/deploy/check-mainnet.cjs $candidate --ledger-preflight
   node hook/deploy/check-mainnet.cjs $candidate --prepare-install $maxFeeDrops |
     Set-Content -Encoding utf8NoBOM $prepared
   ```

   Preparation fills the fee, sequence and expiry, simulates the unsigned transaction, and rechecks the treasury and sequence. Inspect the result and proceed only after `SIMULATED_UNSIGNED_INSTALL`. Run a fresh preparation if the expiry is close or the treasury state has changed.

2. In a private PowerShell 7 session, sign using a masked prompt. Review the candidate, fee cap and prepared transaction before entering the treasury seed.

   ```powershell
   $treasurySeed = Read-Host 'Treasury seed' -MaskInput
   try {
     $treasurySeed | node hook/deploy/sign-install.cjs $candidate $prepared $signed $maxFeeDrops
   } finally {
     Remove-Variable treasurySeed -ErrorAction SilentlyContinue
   }
   ```

   The signer rechecks the candidate and exact unsigned payload, verifies that the seed derives the nominated treasury, and writes the signed blob and hash to a new file outside the checkout. It runs offline. Keep the signed blob private until submission.

3. Manually submit the `tx_blob` from the signed file through a trusted Xahau mainnet RPC using the `submit` method. Keep the hash. If the result is uncertain, look up that hash before preparing a replacement. Run `--verify-install` with the hash after validation and confirm the installed configuration before opening registration.

## Short-name auctions

See [auction schedules and registration locks](site/auctions.md) for the Mainnet deployment, staged release procedure, deadline rules and SDK methods.
