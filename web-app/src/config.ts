import {resolveNetworkConfig, XAHAU_NETWORKS, type NetworkName, type NetworkOptions} from '../../packages/sdk/src/networks';
import {AUCTION_TESTNET} from '../../packages/sdk/src/auction-testnet';
import {TESTNET} from '../../packages/sdk/src/deployments';
import type {HookHandler} from '../../packages/sdk/src/types';
import {physicalOrder} from '../../packages/sdk/src/auction';

export function resolveAppDeployment(options:NetworkOptions){
    const config=resolveNetworkConfig(options);
    if(options.network!=='mainnet')return config;
    const hashes=config.hookHashes;
    let handlers;
    try {handlers=physicalOrder(hashes);} catch {throw new Error('Mainnet DApp requires a verified deployment with all ten distinct Hook hashes');}
    if(options.deployment?.expectedNetworkId!==XAHAU_NETWORKS.mainnet.networkId||[TESTNET.treasury,AUCTION_TESTNET.treasury].includes(config.treasury)||
        !handlers||!hashes||Object.keys(hashes).length!==handlers.length||handlers.some(handler=>!Object.hasOwn(hashes,handler))||
        new Set(Object.values(hashes)).size!==handlers.length)
        throw new Error('Mainnet DApp requires a verified deployment with all ten distinct Hook hashes');
    return {...config,expectedHookOrder:handlers as HookHandler[]};
}

const network = (import.meta.env?.VITE_NETWORK ?? 'testnet') as NetworkName;
const deployment = import.meta.env?.VITE_AUCTION_TESTNET==='1' ? AUCTION_TESTNET : import.meta.env?.VITE_DEPLOYMENT_JSON
    ? JSON.parse(import.meta.env.VITE_DEPLOYMENT_JSON) as NetworkOptions['deployment'] : undefined;
export const DEPLOYMENT = resolveAppDeployment({network, deployment, wss: import.meta.env?.VITE_WSS || undefined});
export const CHAIN = XAHAU_NETWORKS[network];
export const HOOK_EXPLORER_URL = `https://${network === 'testnet' ? 'testnet.' : ''}xahauwin.com/account/${DEPLOYMENT.treasury}`;
// Public OAuth client identifier, not a wallet seed or signing secret.
export const XAMAN_CLIENT_ID = import.meta.env?.VITE_XAMAN_CLIENT_ID?.trim()
    || '1c7dfba7-aadd-4b03-bafb-ca5c8f84bb4f';
