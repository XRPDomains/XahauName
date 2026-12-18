import './browser-buffer';
import {XahauNameClient, decodeAddress, mediaURL, normalizeDomainInput, resolveNetworkConfig} from '../src/index';

function xahName(input: string) {
    const name = normalizeDomainInput(input);
    if (!name.endsWith('.xah')) throw new Error('Use a .xah name');
    return name;
}

/** Read-only client for classic script pages. It uses the configured Xahau RPC directly. */
export function createResolver(options: Parameters<typeof resolveNetworkConfig>[0]) {
    const client = new XahauNameClient(resolveNetworkConfig(options));
    return {
        async resolve(input: string) {
            const name = xahName(input);
            const {status, tldEnabled, issuancePaused, priceDrops,auctionReserved} = await client.read.getQuote({name, bypassCache: true});
            const registered = status.stage === 'claimed';
            return {
                name,
                available: status.stage === 'available' && !auctionReserved && tldEnabled && !issuancePaused,
                registered,
                owner: registered ? status.owner ?? null : null,
                price_xah: Number(priceDrops / 1_000_000n) + Number(priceDrops % 1_000_000n) / 1_000_000,
            };
        },
        async getProfile(input: string) {
            const name = xahName(input);
            const snapshot = await client.read.getProfile({name});
            if (!snapshot) return null;
            const {owner, primary, addrs, texts} = snapshot.profile;
            return {
                name,
                owner,
                primary,
                records: Object.fromEntries(Object.entries(addrs).map(([coin, bytes]) => [coin, decodeAddress(Number(coin), bytes)])),
                avatar: mediaURL(texts.avatar),
                texts,
                tokenId: snapshot.tokenId,
                uri: snapshot.uri,
                ledgerHash: snapshot.ledgerHash,
            };
        },
        disconnect: () => client.disconnect(),
    };
}
