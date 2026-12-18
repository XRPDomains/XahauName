const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');

assert(process.env.HOOK_TEST_ARTIFACT_DIR, 'Prepare the mint-reset Admin artifact with hook/test/prepare.cjs');
const { setup } = require(path.resolve(process.env.HOOK_TEST_ARTIFACT_DIR, 'admin/runtime.cjs'));
const hash = value => crypto.createHash('sha512').update(value).digest().subarray(0, 32).toString('hex');
const tagged = (tag, value) => Buffer.concat([Buffer.from(tag + ':'), value.subarray(0, 28)]).toString('hex');
const winner = Buffer.alloc(20, 0x22);
const round = Buffer.alloc(32, 0x33);
const token = Buffer.alloc(32, 0x44);
const label = 'mint';
const sessionKey = hash(Buffer.concat([Buffer.from('xnauc'), Buffer.from([1]), Buffer.from(label)]));
const totalsKey = hash(Buffer.concat([Buffer.from('xnauc'), Buffer.from([2])]));
const tokenKey = hash(label + '.xah:token');
const rootKey = hash(label + '.xah:root');
const pendingKey = Buffer.concat([Buffer.from('pending:'), token.subarray(0, 24)]).toString('hex');

function fixture() {
    const session = Buffer.alloc(90);
    session[0] = 1;
    session[1] = 4;
    session.writeBigUInt64BE(2n, 18);
    winner.copy(session, 38);
    round.copy(session, 58);
    const pending = Buffer.alloc(32);
    winner.copy(pending);
    const totals = Buffer.alloc(24);
    totals.writeBigUInt64BE(2n);
    return new Map([
        [sessionKey, session], [totalsKey, totals],
        [pendingKey, pending], [tokenKey, token],
        [tagged('lof', token), Buffer.from(label + '.xah')],
        [tagged('mnt', token), Buffer.alloc(32, 0x55)],
        [tagged('aof', token), Buffer.from([1])],
        [tagged('acw', token), Buffer.concat([Buffer.from([0]), round])],
        [tagged('ard', round), token]
    ]);
}

function invoke(values, options = {}) {
    return setup({
        ...options, values, txType: 99, enforceGuards: true,
        fields: new Map([[524289, options.sender ?? winner]]),
        params: new Map([
            ['xn_auction_recovery', Buffer.from([1])],
            ['label', Buffer.from(label)],
            ['round', options.round ?? round]
        ])
    }).invoke('hook', 0);
}

function rejection(name, expected, configure = () => {}, options = {}) {
    const values = fixture();
    configure(values);
    const result = invoke(values, options);
    assert.equal(result.kind, 'rollback', name);
    assert.equal(result.text, expected, name);
    assert.equal(values.get(sessionKey)[1], 4, name);
    assert.equal(values.get(totalsKey).readBigUInt64BE(), 2n, name);
}

rejection('another wallet', 'auction winner or round mismatch', undefined, { sender: Buffer.alloc(20, 9) });
rejection('wrong round', 'auction winner or round mismatch', undefined, { round: Buffer.alloc(32, 9) });
rejection('existing native token', 'auction token or registration exists', undefined, { nativeOwner: winner });
rejection('existing root', 'auction token or registration exists', values => values.set(rootKey, Buffer.alloc(32)));
rejection('existing offer', 'auction offer already prepared', values => values.set(tagged('ofr', token), token));
rejection('existing refund', 'auction mint refund already prepared', values => values.set(tagged('rfd', token), token));

const values = fixture();
assert.equal(invoke(values).text, 'auction mint ready to retry');
assert.deepEqual([...values.keys()].sort(), [sessionKey, totalsKey].sort());
assert.equal(values.get(sessionKey)[1], 1);
assert.equal(values.get(totalsKey).readBigUInt64BE(), 2n);
assert.equal(invoke(values).text, 'auction winner or round mismatch');
console.log('Auction mint reset: six rejection cases, successful reset and replay passed');
