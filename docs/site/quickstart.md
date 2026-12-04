# SDK quickstart

Install the published SDK for an application integration. Use the repository workspace to run the name manager or work with changes newer than the published package.

## Find a name in the domain manager

Use `/xahauname-mainnet/` for Mainnet or `/xahauname/` for Testnet. Check the network label before connecting your wallet. A link such as `/xahauname-mainnet/#/find?q=satoshi` fills in `satoshi.xah` and checks availability. Pass a URL-encoded label or full `.xah` name. Buying a name requires your approval in the wallet.

## Set up

Node.js 20+ is required. In your application:

```sh
npm install @xahauname/sdk
```

To run the repository app from its source:

```sh
npm ci
npm run sdk:build
npm run app:dev
```

## Read without a wallet

```ts
import {XahauNameClient, resolveNetworkConfig} from '@xahauname/sdk';

const config = resolveNetworkConfig({network: 'testnet'});
const client = new XahauNameClient(config);
try {
  const owner = await client.read.getOwner({name: 'alice.xah'});
  console.log(owner); // wallet address, or null
} finally {
  await client.disconnect();
}
```

Reads connect on demand. Missing records return `null`; network failures and invalid ownership reject the promise.

## Add a wallet signer

After Wallet Kit connects a wallet to the selected network:

```ts
import {createWalletKitSigner, XAHAU_NETWORKS} from '@xahauname/sdk';

const network = XAHAU_NETWORKS.testnet;
await client.connect(); // reconnect if the read-only example has disconnected
const signer = createWalletKitSigner(manager, client.rawClient, {
  network: network.walletKitId,
  networkId: network.networkId,
  maxFeeDrops: '1000000',
});
const writer = new XahauNameClient({...config, signer});
await writer.connect();
// Use writer.registrar or writer.resolver, then disconnect when done.
// await writer.disconnect(); await client.disconnect();
```

`manager` is your connected Wallet Kit session manager. Keep client configuration in scope and disconnect only after your application's read/write session ends. The fee limit above is an application cap, not a quoted transaction fee. Browser applications must not collect wallet seeds.

Next: [read functions](read.md), [write functions](write.md), or [wallet integration](wallet.md).

## Cookbook: buy, claim, publish

With the [wallet signer](wallet.md) connected, use this resumable flow. Let the user choose an available name; `alice.xah` is an example, not an availability guarantee.

```ts
const name = 'alice.xah';
const quote = await writer.read.getQuote({name, bypassCache: true});
const status = quote.status;
if (status.stage === 'available') {
  // Show quote.priceDrops to the user before requesting payment.
  const purchase = await writer.registrar.buy({
    label: 'alice', tld: 'xah', expectedPriceDrops: quote.priceDrops,
  });
  console.log('Persist purchase hash before waiting:', purchase.txHash);
  await writer.registrar.waitForOffer(name);
  await writer.registrar.claim(name); // separate wallet approval
} else if (status.stage === 'awaitingClaim') {
  await writer.registrar.claim(name); // verifies the intended recipient
} else if (status.stage !== 'claimed') {
  throw new Error('Check registration status before any new payment');
}

await writer.resolver.setProfile({
  label: 'alice', tld: 'xah',
  set: {display: 'Alice Smith', description: 'Building on Xahau'},
}); // owner-only; one approval, other records retained
const saved = await writer.read.getProfile({name, bypassCache: true});
console.log(saved?.profile.texts);
```

On any rejection or timeout, stop this flow and inspect status. If purchase succeeded but claim was declined, the next run uses the claim branch rather than paying again. A claimed name can be edited only by its current verified owner. See [errors and reliability](errors.md).
