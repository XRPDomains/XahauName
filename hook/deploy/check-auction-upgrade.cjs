const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {execFileSync} = require('node:child_process');
const {Client,encode} = require('xahau');
const {rebuild,hookHash} = require('../toolchain/auction-release/build.cjs');

const anchor = 'D7C82ED7AD611BE5AD358074E9BBBFB86EA4EF27E52A947032573CE903908A9A';
const account = 'rBSL7ebFGUt6yEMfJjCfu51xKKgR74cnRC';
const namespace = '843FD169518D98F576681E803EFA541B60437C60B2F4EED2E5A0D17828CCE6D1';
async function namespaceSnapshot(client,ledgerHash) {
    const rows=[]; let marker;
    do {
        const {result}=await client.request({command:'account_namespace',account,namespace_id:namespace,
            ledger_hash:ledgerHash,...(marker?{marker}:{})});
        for(const row of result.namespace_entries) rows.push([row.HookStateKey,row.HookStateData]);
        marker=result.marker;
    }while(marker);
    assert(rows.length>0,'Upgrade requires an existing populated registry');
    rows.sort(([a],[b])=>a.localeCompare(b));
    return {entries:rows.length,sha256:createHash('sha256').update(JSON.stringify(rows)).digest('hex')};
}
async function checkUpgrade(evidencePath,commit,unsignedPath) {
    const repo=path.resolve(__dirname,'../..');
    const candidateDir=path.join(path.dirname(evidencePath),'candidate-wasm');
    const evidence=JSON.parse(fs.readFileSync(evidencePath));
    assert.equal(evidence.installHash,anchor);assert.equal(evidence.installLedger,15163079);
    const build=await rebuild(repo,commit,evidence.hookHashes,candidateDir);
    const testGate=JSON.parse(execFileSync(process.execPath,['hook/test/auction-release-gate.cjs',evidencePath],
        {cwd:repo,encoding:'utf8',env:{...process.env,F03_WASM_DIR:candidateDir}}));
    assert.equal(testGate.result,'TESTNET_EVIDENCE_VERIFIED');assert.equal(testGate.checks,27);assert.equal(testGate.installHash,anchor);
    const test=new Client('wss://xahau-test.net'), main=new Client('wss://xahau.network',{timeout:90000});
    try {
        await Promise.all([test.connect(),main.connect()]);assert.equal(test.networkID,21338);assert.equal(main.networkID,21337);
        const {result:installed}=await test.request({command:'tx',transaction:anchor});
        assert(installed.validated&&installed.meta.TransactionResult==='tesSUCCESS'&&installed.ledger_index===15163079);
        const tx=installed.tx_json??installed;
        assert.equal(tx.Account,evidence.account);assert.equal(tx.TransactionType,'SetHook');assert.equal(tx.Hooks.length,10);
        const hooks=[];
        for(const [i,row] of build.builds.entries()) {
            const bytes=fs.readFileSync(path.join(candidateDir,row.name+'.wasm'));
            const original=tx.Hooks[i].Hook;
            const {CreateCode,HookHash,HookNamespace,...settings}=original;
            assert.equal(CreateCode?hookHash(Buffer.from(CreateCode,'hex')):HookHash,row.hookHash);
            assert.equal(HookNamespace,evidence.namespace);
            assert.equal(settings.Flags,row.name==='burn'?5:1); // Override; never delete a namespace.
            assert(Object.keys(settings).every(k=>['HookOn','HookCanEmit','HookApiVersion','Flags'].includes(k)));
            const code=bytes.toString('hex').toUpperCase();
            const {result:guard}=await test.request({command:'hook_validate',code});
            assert.equal(guard.valid,true,row.name+' Hook validation');
            row.guard={valid:true,hook:Number(guard.instruction_count_hook),callback:Number(guard.instruction_count_cbak??0)};
            assert(Number.isInteger(row.guard.hook)&&row.guard.hook>0&&row.guard.hook<=65535);
            assert(Number.isInteger(row.guard.callback)&&row.guard.callback>=0&&row.guard.callback<=65535);
            hooks.push({Hook:{...settings,HookApiVersion:settings.HookApiVersion??0,HookNamespace:namespace,CreateCode:code}});
        }
        const {result:head}=await main.request({command:'ledger',ledger_index:'validated'});assert(head.validated);
        const at={ledger_hash:head.ledger_hash};
        const [oldHooks,acct,state]=await Promise.all([
            main.request({command:'account_objects',account,type:'hook',...at}),
            main.request({command:'account_info',account,...at}),namespaceSnapshot(main,head.ledger_hash)]);
        const old=oldHooks.result.account_objects.flatMap(o=>o.Hooks.map(z=>z.Hook.HookHash));
        assert.equal(old.length,10);assert(!oldHooks.result.marker);
        assert.equal(acct.result.account_flags?.tshCollect,true,'Registry Collect is disabled');
        const currentSlots=oldHooks.result.account_objects.flatMap(o=>o.Hooks.map(z=>z.Hook));
        for(const slot of currentSlots){
            const definition=(await main.request({command:'ledger_entry',hook_definition:slot.HookHash,...at})).result.node;
            assert.equal(slot.HookNamespace??definition.HookNamespace,namespace,'Current slot namespace differs');
        }
        const unsigned={TransactionType:'SetHook',Account:account,NetworkID:21337,Sequence:acct.result.account_data.Sequence,
            LastLedgerSequence:Number(head.ledger.ledger_index)+120,Fee:'0',SigningPubKey:'',Hooks:hooks};
        const {result:fee}=await main.request({command:'fee',tx_blob:encode(unsigned)});
        unsigned.Fee=fee.drops.base_fee;
        assert(BigInt(unsigned.Fee)>0n&&BigInt(unsigned.Fee)<BigInt(acct.result.account_data.Balance));
        const {result:sim}=await main.simulate(unsigned);
        assert.equal(sim.engine_result,'tesSUCCESS',sim.engine_result_message);assert.equal(sim.meta.TransactionResult,'tesSUCCESS');
        const nodes=sim.meta.AffectedNodes.map(n=>n.ModifiedNode??n.CreatedNode??n.DeletedNode);
        assert(!nodes.some(n=>['HookState','URIToken'].includes(n.LedgerEntryType)),'Registry data affected');
        const chain=nodes.find(n=>n.LedgerEntryType==='Hook'&&n.FinalFields?.Account===account);
        assert.deepEqual(chain.PreviousFields.Hooks.map(z=>z.Hook.HookHash),old);
        const slots=chain.FinalFields.Hooks.map(z=>z.Hook);
        const defs=nodes.filter(n=>n.LedgerEntryType==='HookDefinition').map(n=>n.NewFields??n.FinalFields);
        assert.deepEqual(slots.map(h=>h.HookHash),evidence.hookHashes);
        for(const s of slots)assert.equal(s.HookNamespace??defs.find(d=>d.HookHash===s.HookHash)?.HookNamespace,namespace);
        const burn=slots[8], burnDefinition=defs.find(d=>d.HookHash===burn.HookHash);
        assert.equal((burn.Flags??burnDefinition?.Flags??0)&4,4,'Burn Collect flag missing');
        if(unsignedPath)fs.writeFileSync(unsignedPath,JSON.stringify(unsigned,null,2)+'\n',{flag:'wx'});
        return {result:'MAINNET_UPGRADE_PREFLIGHT_PASS',networkID:21337,account,namespace,testGate,build,
            baseline:{ledger:Number(head.ledger.ledger_index),hash:head.ledger_hash,slots:old,state,collect:true,sequence:unsigned.Sequence,balanceDrops:acct.result.account_data.Balance},
            simulation:{ledger:sim.ledger_index??sim.ledger_current_index,result:sim.engine_result,slots:slots.map(s=>s.HookHash),
                lastLedgerSequence:unsigned.LastLedgerSequence,feeQuote:fee.drops,feeDrops:unsigned.Fee,hookStateChanges:0,tokenChanges:0},submitted:false};
    }finally{await Promise.all([test,main].map(c=>c.isConnected()?c.disconnect():null));}
}
module.exports={checkUpgrade};
