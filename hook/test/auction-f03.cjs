const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {decodeAccountID} = require('xahau');
const {setup} = require('./runtime.cjs');
const exposeMemory = require('./memory-export.cjs');
const digest = value => crypto.createHash('sha512').update(value).digest().subarray(0,32);
const label = 'ftri', winner = Buffer.alloc(20,0x22), issuer = Buffer.alloc(20,0x11);
const round = digest('F03 isolated award');
const sessionKey = digest(Buffer.concat([Buffer.from('xnauc'),Buffer.from([1]),Buffer.from(label)])).toString('hex');
const balancesKey = digest(Buffer.concat([Buffer.from('xnauc'),Buffer.from([2])])).toString('hex');

function simulate(modules, fault) {
    const session = Buffer.alloc(90), balances = Buffer.alloc(24);
    session[0]=1; session[1]=1; session.writeBigUInt64BE(5n,18);
    session.writeBigUInt64BE(1n,26); winner.copy(session,38); round.copy(session,58); balances.writeBigUInt64BE(5n);
    const values = new Map([[sessionKey,session],[balancesKey,balances],
        [digest('_uri_base_v1').toString('hex'),Buffer.from('https://example.test/')] ]);
    const fields = new Map([[524289,winner]]);
    const phases=[], emissions=[];
    let token, owner, offer;
    function snapshot(stage) {
        const vector = values.get(balancesKey);
        phases.push({stage,held:Number(vector.readBigUInt64BE()),refundable:Number(vector.readBigUInt64BE(8)),
            revenue:Number(vector.readBigUInt64BE(16)),owner:owner?.toString('hex')??null,offer:offer?.toString('hex')??null});
    }
    function invoke(handler, entry, opts, expected, arg=0) {
        const t=setup({module:modules[handler],values,fields,txType:99,nativeOwner:owner,enforceGuards:true,...opts});
        const r=t.invoke(entry,arg);
        assert.equal(r.kind,'accept',handler+' '+JSON.stringify(r));
        assert.equal(r.text,expected,handler);
        emissions.push(...t.emitted);
        return t.emitted;
    }
    const params=(tag,op)=>new Map([[tag,Buffer.from([op])],['label',Buffer.from(label)],['round',round]]);
    function mint() {
        const opts={params:params('xn_auction',4)};
        const [e]=invoke('issuance','hook',opts,'minting');
        invoke('auction','hook',opts,'auction winner mint authorized');
        assert.equal(e.json.TransactionType,'URITokenMint');
        token=values.get(digest(label+'.xah:token').toString('hex'));
        return e;
    }
    function callback(handler,e,failed,expected) {
        const tx=e.json, isMint=tx.TransactionType==='URITokenMint';
        const f=new Map([[65538,Buffer.from([0,isMint?45:48])],[524289,Buffer.from(decodeAccountID(tx.Account))]]);
        if(isMint) {const uri=Buffer.from(tx.URI,'hex'); f.set(458757,Buffer.concat([Buffer.from([uri.length]),uri]));}
        else {assert.equal(tx.TransactionType,'URITokenCreateSellOffer');assert.deepEqual(Buffer.from(tx.URITokenID,'hex'),token);
            assert.deepEqual(Buffer.from(decodeAccountID(tx.Destination)),winner);assert.equal(tx.Amount,'0');f.set(327716,token);}
        if(!failed && isMint){assert(!owner);owner=issuer;}
        if(!failed && !isMint){assert.deepEqual(owner,issuer);assert(!offer);offer=winner;}
        return invoke(handler,'cbak',{txid:e.hash,fields:f,result:failed?101:0},expected);
    }
    snapshot('confirmed award');
    let m=mint();
    if(fault==='mint'){
        callback('issuance',m,true,'auction issuance recovery required');snapshot('mint failed');
        invoke('admin','hook',{params:params('xn_auction_recovery',1)},'auction mint ready to retry');
        assert.equal(values.get(sessionKey)[1],1);m=mint();
    }
    const [o]=callback('issuance',m,false,'offer queued');
    if(fault==='offer'){
        callback('issuance',o,true,'auction issuance recovery required');snapshot('offer failed');
        const [retry]=invoke('admin','hook',{params:params('xn_auction_recovery',1)},'auction offer retry queued');
        callback('admin',retry,false,'auction retry offer ready');
    }else callback('issuance',o,false,'awaiting claim');
    assert.deepEqual(offer,winner);assert.deepEqual(owner,issuer);snapshot('recovered offer');
    invoke('claim','hook',{txType:47,fields:new Map([[327716,token],[524289,winner]]),result:0},'claimed',2);
    owner=winner;offer=null;
    invoke('admin','hook',{params:params('xn_auction_proceeds',1)},'auction proceeds settled');
    snapshot('settled');
    assert.deepEqual(phases.map(p=>[p.held,p.refundable,p.revenue]),[[5,0,0],[5,0,0],[5,0,0],[0,0,5]]);
    const types=emissions.map(e=>e.json.TransactionType);
    assert.deepEqual(types, fault==='mint'
        ? ['URITokenMint','URITokenMint','URITokenCreateSellOffer']
        : ['URITokenMint','URITokenCreateSellOffer','URITokenCreateSellOffer']);
    assert.equal(values.get(digest(label+'.xah:root').toString('hex')).subarray(0,20).toString('hex'),winner.toString('hex'));
    return {fault,token:token.toString('hex'),phases,refundPayments:0};
}

function candidateModules(report, dir) {
    assert(dir,'Set F03_WASM_DIR to the original candidate binaries');
    const names=['issuance','set-address','authorization','set-text','auction','control','admin','claim','burn','profile'];
    assert.equal(report.hookHashes.length,names.length);
    const modules={};
    for(const [index,name] of names.entries()){
        const bytes=fs.readFileSync(path.join(dir,name+'.wasm'));
        assert.equal(digest(bytes).toString('hex').toUpperCase(),report.hookHashes[index],name+' hash');
        if(['issuance','auction','claim','admin','authorization'].includes(name))modules[name]=new WebAssembly.Module(exposeMemory(bytes));
    }
    return modules;
}

function verifyF03(report, dir) {
    const modules=candidateModules(report,dir);
    return {installHash:report.installHash,installLedger:report.installLedger,hookHashes:report.hookHashes,
        scenarios:['mint','offer'].map(fault=>simulate(modules,fault))};
}
module.exports={verifyF03,candidateModules};
