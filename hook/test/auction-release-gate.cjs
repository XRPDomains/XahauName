const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Client } = require('xahau');

const TESTNET = 'wss://xahau-test.net';
const HASH = /^[A-F0-9]{64}$/;
const checklist = fs.readFileSync(path.join(__dirname, 'auction-testnet.md'), 'utf8')
    .split(/^## Điều kiện chốt bằng chứng\s*$/m, 1)[0];
const caseIds = [...checklist.matchAll(/^\| ([A-Z]\d{2}) \|/gm)].map(match => match[1]);
assert(caseIds.length > 0 && new Set(caseIds).size === caseIds.length);

function checkEvidence(report, wasmDirectory) {
    const issues = [];
    const cases = report.cases ?? {};
    for (const id of caseIds) {
        const entry = cases[id];
        if (id === 'R04' && entry?.method === 'pinned-ownership') {
            try {
                const proof = require('./ownership-snapshot.cjs').verifyR04(report, wasmDirectory);
                assert.deepEqual(entry.simulation, proof);
                for (const hash of [proof.transfer, proof.originalWrite])
                    assert(entry.transactions?.some(tx => tx.hash === hash && tx.result === 'tesSUCCESS'));
            } catch (error) {
                issues.push('R04: ownership snapshot failed: ' + error.message);
            }
        }
        if (['F03','I06','I07','F02','F04','F08'].includes(id) && entry?.method === 'candidate-wasm') {
            try {
                assert.equal(entry.status, 'PASS');
                assert(entry.observation?.trim());
                const actual = id === 'F03'
                    ? require('./auction-f03.cjs').verifyF03(report, wasmDirectory)
                    : require('./auction-invariants.cjs').verifyAuctionCase(id, report, wasmDirectory);
                assert.deepEqual(entry.simulation, actual);
                assert.deepEqual(entry.transactions, []);
            } catch (error) {
                issues.push(id + ': candidate simulation failed: ' + error.message);
            }
            continue;
        }
        if (entry?.status !== 'PASS' || !entry.observation?.trim() ||
            !Array.isArray(entry.transactions) || entry.transactions.length === 0) {
            issues.push(`${id}: missing passing ledger evidence`);
            continue;
        }
        const hashes = new Set();
        for (const { hash, result } of entry.transactions) {
            if (!HASH.test(hash) || !/^(tes|tec)[A-Za-z0-9_]+$/.test(result) || hashes.has(hash))
                issues.push(`${id}: invalid or duplicate transaction evidence`);
            hashes.add(hash);
        }
    }
    if (report.networkId !== 21338 || !report.account || !HASH.test(report.installHash))
        issues.push('Missing Testnet account and install hash');
    if (!Array.isArray(report.hookHashes) || report.hookHashes.length !== 10 ||
        report.hookHashes.some(hash => !HASH.test(hash)) || new Set(report.hookHashes).size !== 10)
        issues.push('Missing ten distinct ordered Hook hashes');
    return issues;
}

function checkReceipt(receipt, account, installLedger, expected) {
    const tx = receipt.tx_json ?? receipt;
    const touchesIssuedToken = receipt.meta?.AffectedNodes?.some(entry => {
        const node = entry.CreatedNode ?? entry.ModifiedNode ?? entry.DeletedNode;
        return node?.LedgerEntryType === 'URIToken' &&
            (node.NewFields ?? node.FinalFields)?.Issuer === account;
    });
    const relevant = tx.Account === account || tx.Destination === account ||
        receipt.meta?.HookExecutions?.some(({ HookExecution }) => HookExecution?.HookAccount === account) ||
        touchesIssuedToken;
    assert(relevant, `${expected.hash}: unrelated to test registry`);
    assert.equal(receipt.validated, true, `${expected.hash}: not validated`);
    assert(receipt.ledger_index > installLedger, `${expected.hash}: predates the candidate`);
    assert.equal(receipt.meta?.TransactionResult, expected.result, expected.hash);
}

async function main() {
    const evidencePath = process.argv[2];
    const report = evidencePath ? JSON.parse(fs.readFileSync(evidencePath, 'utf8')) : {};
    const wasmDirectory = process.env.F03_WASM_DIR ?? (evidencePath && path.join(path.dirname(evidencePath), 'candidate-wasm'));
    const issues = checkEvidence(report, wasmDirectory);
    if (issues.length) {
        console.log(JSON.stringify({ result: 'BLOCKED', requiredCases: caseIds.length, issues }, null, 2));
        process.exitCode = 1;
        return;
    }

    const client = new Client(TESTNET);
    try {
        await client.connect();
        assert.equal(client.networkID, 21338);
        async function receipt(hash) {
            return (await client.request({ command: 'tx', transaction: hash })).result;
        }
        const installed = await receipt(report.installHash);
        const installTx = installed.tx_json ?? installed;
        assert.equal(installed.validated, true);
        assert.equal(installTx.Account, report.account);
        assert.equal(installTx.TransactionType, 'SetHook');
        assert.equal(installed.meta.TransactionResult, 'tesSUCCESS');
        const installLedger = installed.ledger_index;
        assert(Number.isInteger(installLedger));
        if (Object.values(report.cases).some(entry => entry.method === "candidate-wasm")) assert.equal(installLedger, report.installLedger);
        const { result: objects } = await client.request({
            command: 'account_objects', account: report.account, type: 'hook', ledger_index: 'validated'
        });
        assert.deepEqual(objects.account_objects.flatMap(object => object.Hooks.map(item => item.Hook.HookHash)),
            report.hookHashes, 'Installed chain differs from evidence manifest');

        let marker;
        do {
            const { result } = await client.request({
                command: 'account_tx', account: report.account, ledger_index_min: installLedger,
                ledger_index_max: -1, limit: 200, ...(marker ? { marker } : {})
            });
            for (const row of result.transactions) {
                const tx = row.tx_json ?? row.tx;
                if (tx?.TransactionType === 'SetHook' && tx.Account === report.account &&
                    row.meta?.TransactionResult === 'tesSUCCESS')
                    assert.equal(tx.hash ?? row.hash, report.installHash, 'The chain was reinstalled during the run');
            }
            marker = result.marker;
        } while (marker);

        const receipts = new Map();
        for (const id of caseIds) {
            for (const expected of report.cases[id].transactions) {
                if (!receipts.has(expected.hash)) receipts.set(expected.hash, await receipt(expected.hash));
                checkReceipt(receipts.get(expected.hash), report.account, installLedger, expected);
            }
        }
        console.log(JSON.stringify({
            result: 'TESTNET_EVIDENCE_VERIFIED', checks: caseIds.length, transactions: receipts.size,
            account: report.account, installHash: report.installHash
        }, null, 2));
    } finally {
        if (client.isConnected()) await client.disconnect();
    }
}

main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
});
