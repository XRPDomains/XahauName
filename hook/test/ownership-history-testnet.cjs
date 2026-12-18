const assert = require('node:assert/strict');
const { Client } = require('xahau');

const tokenId = 'F1AAA078533A2AB25083401A49BC04447BC680FC7D043B841FAF03BB937B3AA2';
const history = [
    ['BA8F92D03805D2960B2ED4C55AA6F7C68B334CB1A31191595E4FB17B5BA87A29', 'URITokenCancelSellOffer', false],
    ['B971E0A869BDA1D27E82F22A0B1DD9D7381466F8702DB2088722DCCA7A0108B9', 'URITokenCreateSellOffer', false],
    ['C42BB06769845C5668DE61FFDBA9F43B8EF3827C13D0E8B951C71FF2291AC637', 'Remit', true],
    ['A854DE3F36F35FAC66EAF9B8460E92FADA338E36CDB496D046BCE68D2F17B5A7', 'Remit', true],
];

async function main() {
    const client = new Client('wss://xahau-test.net');
    await client.connect();
    try {
        assert.equal(client.networkID, 21338);
        let nextHash = history[0][0];
        let nextOwner;
        let finalOwner;
        for (const [hash, type, changesOwner] of history) {
            assert.equal(nextHash, hash, 'Token history must link to the preceding transaction');
            const { result } = await client.request({ command: 'tx', transaction: hash });
            assert.equal(result.validated, true, hash);
            assert.equal(result.meta.TransactionResult, 'tesSUCCESS', hash);
            assert.equal((result.tx_json ?? result).TransactionType, type, hash);
            const token = result.meta.AffectedNodes.map(node => node.ModifiedNode)
                .find(node => node?.LedgerEntryType === 'URIToken' && node.LedgerIndex === tokenId);
            assert(token?.FinalFields?.Owner, hash);
            const owner = token.FinalFields.Owner;
            const previousOwner = token.PreviousFields?.Owner ?? owner;
            finalOwner ??= owner;
            assert.equal(owner, nextOwner ?? owner, 'Owner must match across adjacent transactions');
            assert.equal(previousOwner !== owner, changesOwner, hash);
            nextOwner = previousOwner;
            nextHash = token.PreviousTxnID;
        }
        assert.equal(nextOwner, finalOwner, 'The two Remits must return the token to its original owner');
        console.log('PASS: two offer changes preserve ownership and two Remits change it');
    } finally {
        await client.disconnect();
    }
}

main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
});
