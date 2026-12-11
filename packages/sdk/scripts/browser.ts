import './browser-buffer';
import {XahauNameClient, normalizeDomainInput, resolveNetworkConfig} from '../src/index';

/** Read-only client for classic script pages. It uses the configured Xahau RPC directly. */
export function createResolver(options: Parameters<typeof resolveNetworkConfig>[0]) {
    const client = new XahauNameClient(resolveNetworkConfig(options));
    return {
        async resolve(input: string) {
            const name = normalizeDomainInput(input);
            if (!name.endsWith('.xah')) throw new Error('Use a .xah name');
            const {status, tldEnabled, issuancePaused, priceDrops} = await client.read.getQuote({name, bypassCache: true});
            const registered = status.stage === 'claimed';
            return {
                name,
                available: status.stage === 'available' && tldEnabled && !issuancePaused,
                registered,
                owner: registered ? status.owner ?? null : null,
                price_xah: Number(priceDrops / 1_000_000n) + Number(priceDrops % 1_000_000n) / 1_000_000,
            };
        },
        disconnect: () => client.disconnect(),
    };
}
