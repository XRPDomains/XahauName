import {readFileSync} from 'node:fs';
process.env.VITE_NETWORK='testnet';
process.env.VITE_AUCTION_TESTNET='0';
process.env.VITE_DEPLOYMENT_JSON=readFileSync(new URL('../../deployments/finalize-testnet.json',import.meta.url),'utf8');
process.env.VITE_WSS='wss://xahau-test.net';
await import('./build.mjs');
