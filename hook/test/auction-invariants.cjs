const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const {decodeAccountID} = require('xahau');
const {setup} = require('./runtime.cjs');
const {candidateModules} = require('./auction-f03.cjs');

const issuer = Buffer.alloc(20, 0x11);
const alice = Buffer.alloc(20, 0x22);
const bob = Buffer.alloc(20, 0x33);
const round = Buffer.alloc(32, 0x44);
const other = Buffer.alloc(32, 0x55);
const label = 'unit';
const digest = data => crypto.createHash('sha512').update(data).digest('hex').slice(0,64);
const key = (kind, data=[]) => digest(Buffer.concat([Buffer.from('xnauc'),Buffer.from([kind]),Buffer.from(data)]));
const native = drops => { const b=Buffer.alloc(8); b.writeBigUInt64BE((1n<<62n)+BigInt(drops)); return b; };
const fields = account => new Map([[524289,account]]);
const params = (op,name=label,id=round) => new Map([['xn_auction',Buffer.from([op])],['label',Buffer.from(name)],['round',id]]);
const copy = values => new Map([...values].map(([k,v])=>[k,Buffer.from(v)]));
function call(module,values,options,entry='hook',arg=0) {
    const host=setup({module,values,txType:99,enforceGuards:true,...options});
    return {result:host.invoke(entry,arg),emitted:host.emitted};
}
function denied(module,values,options,reason) {
    const before=copy(values), {result,emitted}=call(module,values,options);
    assert.equal(result.kind,'rollback'); assert.equal(result.text,reason);
    assert.equal(emitted.length,0); assert.deepEqual(values,before);
    return result.text;
}
function fixture(){
    const policy=Buffer.alloc(68); policy[0]=2; policy[1]=8;
    policy.writeBigUInt64BE(123456780n,2); policy.writeBigUInt64BE(123457000n,10);
    for(let i=0;i<4;i++) policy.writeBigUInt64BE(5n,18+i*8);
    policy.writeBigUInt64BE(1n,50); policy.writeUInt32BE(40,60);
    return new Map([[digest('_auction_config_v1'),policy],[digest('_uri_base_v1'),Buffer.from('https://example.test/')]]);
}
function bidOptions(drops) {
    const p=params(2);p.delete('round');
    return {txType:0,txid:round,params:p,fields:new Map([[524289,alice],[524291,issuer],[393217,native(drops)]])};
}
function opened(modules) {
    const v=fixture();assert.equal(call(modules.auction,v,bidOptions(5)).result.text,'auction bid accepted');
    return v;
}
function closed(modules) {
    const v=opened(modules);
    assert.equal(call(modules.auction,v,{params:params(3),fields:fields(alice),ledgerTime:123456900}).result.text,'auction winner fixed');
    return v;
}
function issuanceChecks(m) {
    const awaiting=closed(m), pendingPayment=fixture(), tentative=copy(pendingPayment);
    assert.equal(call(m.auction,tentative,bidOptions(5)).result.text,'auction bid accepted');
    assert(tentative.has(key(1,label)));assert(!pendingPayment.has(key(1,label)));
    const short=fixture();denied(m.auction,short,bidOptions(4),'auction unavailable or bid below opening');
    const scenarios=[
        ['before close',opened(m)],['no result',fixture()],['uncommitted payment',pendingPayment],
        ['other wallet',awaiting,bob],['other name',awaiting,alice,'else'],
        ['other round',awaiting,alice,label,other],['under minimum',short]
    ];
    return scenarios.map(([branch,v,who=alice,name=label,id=round])=>({
        branch,reason:denied(m.issuance,v,{params:params(4,name,id),fields:fields(who)},'invalid auction award'),
        emissions:0,stateUnchanged:true
    }));
}

function refundChecks(m) {
    const v=opened(m);
    const opts=bidOptions(7);opts.fields.set(524289,bob);opts.params=params(2);
    assert.equal(call(m.auction,v,opts).result.text,'auction bid accepted');
    const original=v.get(key(3,alice)).readBigUInt64BE();assert.equal(original,5n);
    const withdraw={fields:fields(alice),params:params(5)};
    denied(m.auction,v,{...withdraw,fields:fields(bob)},'no auction refund credit');
    const {result,emitted}=call(m.auction,v,withdraw);
    assert.equal(result.text,'auction refund queued');assert.equal(emitted.length,1);
    const payment=emitted[0];assert.equal(payment.json.TransactionType,'Payment');
    assert.deepEqual(Buffer.from(decodeAccountID(payment.json.Destination)),alice);
    assert.equal(payment.json.Amount,'5');assert(!v.has(key(3,alice)));
    denied(m.auction,v,withdraw,'auction refund pending');
    const callback={txid:payment.hash,result:0,fields:new Map([[65538,Buffer.alloc(2)],[524289,issuer],[524291,alice],[393217,native(5)]])};
    const settled=call(m.auction,v,callback,'cbak');assert.equal(settled.result.text,'auction refunded');assert.equal(settled.emitted.length,0);
    denied(m.auction,v,withdraw,'no auction refund credit');
    assert.deepEqual(v.get(key(2)),Buffer.concat([Buffer.from('0000000000000007','hex'),Buffer.alloc(16)]));
    assert(!v.has(key(4,alice)));assert(!v.has(key(3,alice)));
    return {credited:5,paid:5,payments:1,recipient:alice.toString('hex'),otherAccountDenied:true,
        repeatPendingDenied:true,repeatAfterSettlementDenied:true,held:7,refundable:0,revenue:0};
}
function oneAwardChecks(m, finalize = false) {
    // Each ordering starts from a fresh closed round. Both requests are queued before
    // the first commit; the second sees the committed HookState before any callback.
    return [[1,2],[2,1]].map(order=>{
        const v=finalize ? opened(m) : closed(m), emissions=[];
        const requests=order.map(n=>({txid:Buffer.alloc(32,n),params:params(finalize ? 6 : 4),fields:fields(alice),ledgerTime:123456900}));
        const issue=call(m.issuance,v,requests[0]);
        assert.equal(issue.result.text,'minting');assert.equal(issue.emitted.length,1);
        emissions.push(...issue.emitted);
        const awarded=call(m.auction,v,requests[0]);assert.equal(awarded.result.text,'auction winner mint authorized');
        assert.equal(awarded.emitted.length,0);
        denied(m.issuance,v,requests[1],'invalid auction award');
        const mint=issue.emitted[0];assert.equal(mint.json.TransactionType,'URITokenMint');
        const uri=Buffer.from(mint.json.URI,'hex');
        const token=v.get(digest(label+'.xah:token'));
        const mintFields=new Map([[65538,Buffer.from([0,45])],[524289,issuer],[458757,Buffer.concat([Buffer.from([uri.length]),uri])]]);
        const cb=call(m.issuance,v,{txid:mint.hash,fields:mintFields,result:0},'cbak');
        assert.equal(cb.result.text,'offer queued');assert.equal(cb.emitted.length,1);emissions.push(...cb.emitted);
        const offer=cb.emitted[0];assert.equal(offer.json.TransactionType,'URITokenCreateSellOffer');
        assert.equal(offer.json.URITokenID,token.toString('hex').toUpperCase());assert.equal(offer.json.Amount,'0');
        assert.deepEqual(Buffer.from(decodeAccountID(offer.json.Destination)),alice);
        const offerFields=new Map([[65538,Buffer.from([0,48])],[524289,issuer],[327716,token]]);
        const ready=call(m.issuance,v,{txid:offer.hash,fields:offerFields,result:0},'cbak');
        assert.equal(ready.result.text,'awaiting claim');assert.equal(ready.emitted.length,0);
        const claim=call(m.claim,v,{txType:47,fields:new Map([[327716,token],[524289,alice]]),result:0},'hook',2);
        assert.equal(claim.result.text,'claimed');assert.equal(claim.emitted.length,0);
        denied(m.issuance,v,requests[0],'invalid auction award');
        const secondBid=bidOptions(5);secondBid.params.set('label',Buffer.from('next'));secondBid.txid=other;
        assert.equal(call(m.auction,v,secondBid).result.text,'auction bid accepted');
        assert.equal(call(m.auction,v,{params:params(3,'next',other),fields:fields(alice),ledgerTime:123456900}).result.text,'auction winner fixed');
        denied(m.issuance,v,{params:params(4,'next',round),fields:fields(alice)},'invalid auction award');
        assert(!v.has(digest('next.xah:token')));
        assert.deepEqual(v.get(digest(label+'.xah:root')).subarray(0,20),alice);
        assert.deepEqual(emissions.map(e=>e.json.TransactionType),['URITokenMint','URITokenCreateSellOffer']);
        return {order,committedMints:1,offers:1,payments:0,deniedWhilePending:true,deniedAfterClaim:true,crossRoundDenied:true};
    });
}
function emptyRoundChecks(m) {
    return ['no bid','below opening'].map(branch=>{
        const state=fixture();
        if(branch==='below opening') denied(m.auction,state,bidOptions(4),'auction unavailable or bid below opening');
        const before=copy(state);
        const close=denied(m.auction,state,{params:params(3),fields:fields(alice)},'auction round changed');
        const mint=denied(m.issuance,state,{params:params(4),fields:fields(alice)},'invalid auction award');
        assert.deepEqual(state,before);
        assert(!state.has(key(1,label)));assert(!state.has(digest(label+'.xah:token')));
        return {branch,close,mint,winner:null,mints:0,offers:0};
    });
}

function postBurnSettlementChecks(m,report,dir) {
    const archived=require('./fixtures/vnws-before-settlement.json');
    const snap=report.installHash===archived.installHash?archived:JSON.parse(require('node:fs').readFileSync(require('node:path').resolve(dir,'../vnws-before-settlement.json'),'utf8'));
    assert(snap.ledger>=report.installLedger);
    assert.equal(report.installHash,snap.installHash);
    assert.equal(report.account,snap.account);
    const state=new Map(snap.rows.map(([k,v])=>[k,Buffer.from(v,'hex')]));
    const balances=()=>[0,8,16].map(offset=>Number(state.get(key(2)).readBigUInt64BE(offset)));
    const id=Buffer.from(snap.round,'hex');
    const session=state.get(key(1,snap.name));
    assert.deepEqual(session.subarray(58),id);
    const args={params:new Map([['xn_auction_proceeds',Buffer.from([1])],['label',Buffer.from(snap.name)],['round',id]]),
        fields:fields(session.subarray(38,58)),nativeOwner:null};
    const beforeFirst=balances();
    const first=call(m.admin,state,args);
    assert.equal(first.result.kind,'accept');assert.equal(first.result.text,'auction proceeds settled');assert.equal(first.emitted.length,0);
    const beforeSecond=balances();
    const second=denied(m.admin,state,args,'auction has no outstanding award');
    const afterSecond=balances();
    const review = snap === archived ? null : JSON.parse(require('node:fs').readFileSync(
        require('node:path').resolve(dir, '../vnws-settlement-review.json'), 'utf8'));
    if (review) {
        assert.equal(review.installHash, report.installHash);
        assert.equal(review.firstSettlement, snap.ledger + 1);
        assert.equal(review.round, snap.round);
        assert(review.requests.some(tx => tx.hash === snap.settlement && tx.result === 'tesSUCCESS' && tx.ledger === review.firstSettlement));
        assert.deepEqual(beforeFirst.map(String), review.beforeFirst);
        assert.deepEqual(beforeSecond.map(String), review.afterFirst);
    } else {
        assert.deepEqual(beforeFirst, [8, 0, 12]);
    }
    assert.deepEqual(beforeSecond, [beforeFirst[0] - 2, beforeFirst[1], beforeFirst[2] + 2]);
    assert.deepEqual(afterSecond, beforeSecond);
    return {snapshotLedger:snap.ledger,snapshotHash:snap.ledgerHash,round:snap.round,tokenAbsent:snap.tokenAbsent,
        validatedFirstSettlement:snap.settlement,beforeFirst,beforeSecond,afterSecond,second,emissionsOnRepeat:0};
}
function verifyAuctionCase(id,report,dir) {
    const m=candidateModules(report,dir);
    const tests={I06:issuanceChecks,I07:oneAwardChecks,F02:refundChecks,F04:emptyRoundChecks,F08:postBurnSettlementChecks};
    return {installHash:report.installHash,installLedger:report.installLedger,hookHashes:report.hookHashes,result:tests[id](m,report,dir)};
}
function verifyFinalize(m) {
    const v = opened(m);
    const end = Number(v.get(key(1,label)).readBigUInt64BE(2));
    const request = {params:params(6),fields:fields(alice),ledgerTime:end};
    for (const changes of [{ledgerTime:end-1},{fields:fields(bob)},{params:params(6,label,other)}]) {
        denied(m.issuance,v,{...request,...changes},'invalid auction award');
    }
    for (const state of [v,closed(m)]) {
        assert.equal(call(m.issuance,state,request).result.text,'minting');
        assert.equal(call(m.auction,state,request).result.text,'auction winner mint authorized');
        assert.equal(state.get(key(1,label))[1],4);
        denied(m.issuance,state,request,'invalid auction award');
    }
    return {finalize:oneAwardChecks(m,true),legacy:oneAwardChecks(m)};
}

module.exports={verifyAuctionCase,verifyFinalize};
