process.env.VITE_NETWORK='testnet';
process.env.VITE_AUCTION_TESTNET='1';
process.env.VITE_WSS='wss://xahau-test.net';
await import('./build.mjs');
