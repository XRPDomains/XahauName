const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const {decodeAccountID,encodeAccountID} = require('xahau');
const {candidateModules} = require('./auction-f03.cjs');
const {setup} = require('./runtime.cjs');
const archived = require('./fixtures/burnproof-transfer.json');
const fs = require('node:fs');
const path = require('node:path');

function verifyR04(report,dir) {
    const fixture = report.installHash === archived.install ? archived : JSON.parse(fs.readFileSync(path.resolve(dir,'../burnproof-transfer-snapshot.json'),'utf8'));
    assert.equal(fixture.states.length,2);
    assert(fixture.states[0].ledger >= report.installLedger);
    assert.equal(fixture.states[0].ledger+1,fixture.states[1].ledger);
    assert.equal(fixture.states[0].token.id,fixture.states[1].token.id);
    assert.equal(report.installHash,fixture.install);
    assert.equal(report.account,fixture.registry);
    const modules=candidateModules(report,dir);
    const params=new Map(fixture.params.map(({HookParameter:p})=>[
        Buffer.from(p.HookParameterName,'hex').toString(),Buffer.from(p.HookParameterValue,'hex')
    ]));
    assert.equal(params.get('op').toString('hex'),'06');
    const rootKey=crypto.createHash('sha512').update(fixture.name+':root').digest('hex').slice(0,64);
    const observations=fixture.states.map((snapshot,i)=>{
        const values=new Map(snapshot.rows.map(([k,v])=>[k,Buffer.from(v,'hex')]));
        const rootOwner=encodeAccountID(values.get(rootKey).subarray(0,20));
        assert.equal(rootOwner,fixture.oldOwner);
        assert.equal(snapshot.token.issuer,report.account);
        assert.equal(snapshot.token.owner===rootOwner,i===0);
        const id=snapshot.token.id.toLowerCase();
        const token={owner:Buffer.from(decodeAccountID(snapshot.token.owner)),issuer:Buffer.from(decodeAccountID(report.account))};
        const namespaceHash=()=>crypto.createHash('sha256').update(JSON.stringify([...values].map(([k,v])=>[k,v.toString('hex')]).sort())).digest('hex');
        const before=namespaceHash();
        const host=setup({module:modules.authorization,values,params,txType:99,enforceGuards:true,
            fields:new Map([[524289,Buffer.from(decodeAccountID(rootOwner))]]),
            hookAccount:token.issuer,pinnedTokens:new Map([[id,token]])});
        const result=host.invoke('hook',0);
        assert(host.calls.some(x=>x.api==='native-token-read'&&x.id===id));
        assert.equal(result.kind,i===0?'accept':'rollback');
        assert.equal(result.text,i===0?'authorized':'native owner mismatch');
        assert.equal(host.emitted.length,0);
        const after=namespaceHash();assert.equal(before,after);
        return {ledger:snapshot.ledger,ledgerHash:snapshot.hash,rootOwner,nativeOwner:snapshot.token.owner,
            token:id,result:result.text,before,after};
    });
    return {installHash:report.installHash,installLedger:report.installLedger,hookHashes:report.hookHashes,
        transfer:fixture.transfer,originalWrite:fixture.write,observations};
}
module.exports={verifyR04};
