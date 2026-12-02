const assert = require('node:assert/strict');
const test = require('node:test');
const {decode,encode} = require('xahau');
const {inspectInitialInstall,inspectInstalledReceipt,validatePreparedInstall,quoteInitialInstall} = require('../../hook/deploy/ledger-preflight.cjs');

const manifest = {networkID:21337,treasury:'candidate',namespace:'12'.repeat(32),handlers:[{name:'issuance',hash:'AB'.repeat(32)}]};
const snapshot = {ledger_hash:'CD'.repeat(32),ledger_index:200,validated:true};
const requestAccount = {account:manifest.treasury,ledger_hash:snapshot.ledger_hash};
const draft = {Hooks:[{Hook:{Flags:1}}]};
const txHash = 'EF'.repeat(32);

const account = {
  ...snapshot,
  account_data:{Account:manifest.treasury,Sequence:10,Balance:'20000000',Flags:0},
  account_flags:{tshCollect:true},
};
const empty = {...snapshot,account:manifest.treasury,account_objects:[]};
const installed = {...empty,account_objects:[{Hooks:[{Hook:{HookHash:manifest.handlers[0].hash}}]}]};
const receipt = {
  ...snapshot,hash:txHash,meta:{TransactionResult:'tesSUCCESS'},
  tx_json:{TransactionType:'SetHook',Account:manifest.treasury,NetworkID:manifest.networkID,Hooks:draft.Hooks},
};

function rpc(expected) {
  const steps = [...expected];
  return {
    networkID:21337,
    async request(fields) {
      assert(steps.length,'Unexpected RPC request');
      const [wanted,result] = steps.shift();
      assert.deepEqual(fields,wanted);
      return {result};
    },
    done() { assert.equal(steps.length,0); },
  };
}

const latest = {command:'ledger',ledger_index:'validated',transactions:false};
const readAccount = {command:'account_info',...requestAccount,signer_lists:true};
const readHooks = {command:'account_objects',...requestAccount,type:'hook'};
const readReceipt = {command:'tx',transaction:txHash,binary:false};
const installLedger = {command:'ledger',ledger_index:snapshot.ledger_index,transactions:false};

test('initial-install preflight pins both account reads and reports signing methods',async()=>{
  const client = rpc([[latest,snapshot],[readAccount,account],[readHooks,empty]]);
  const result = await inspectInitialInstall(client,manifest);
  assert.equal(result.result,'LEDGER_PREFLIGHT_PASS');
  assert.deepEqual(result.signing,{masterEnabled:true,hasRegularKey:false,signerQuorum:null,signerCount:0});
  assert.equal(result.nextSequence,10);
  client.done();
});

test('incomplete slot inventory or a different ledger cannot pass initial-install preflight',async()=>{
  const client = rpc([[latest,snapshot],[readAccount,account],[readHooks,{...empty,marker:'next'}]]);
  assert.deepEqual((await inspectInitialInstall(client,manifest)).blockers,['TREASURY_HOOK_SLOTS_NOT_CONFIRMED_EMPTY']);
  client.done();
  const unpinned = rpc([[latest,snapshot],[readAccount,{...account,ledger_index:201}]]);
  await assert.rejects(inspectInitialInstall(unpinned,manifest),/differs from the snapshot/);
  unpinned.done();
});

test('receipt verification checks the exact draft and installed hashes on the receipt ledger',async()=>{
  const client = rpc([[readReceipt,receipt],[installLedger,snapshot],[readHooks,installed]]);
  const result = await inspectInstalledReceipt(client,manifest,draft,txHash);
  assert.equal(result.result,'INSTALL_RECEIPT_VERIFIED');
  assert.equal(result.installedHooks,1);
  assert.deepEqual(result.clientDeployment,{
    expectedNetworkId:21337,treasury:manifest.treasury,namespaceId:manifest.namespace,hookHashes:{issuance:manifest.handlers[0].hash},
  });
  client.done();
  const wrongSlots = rpc([[readReceipt,receipt],[installLedger,snapshot],[readHooks,empty]]);
  await assert.rejects(inspectInstalledReceipt(wrongSlots,manifest,draft,txHash),/Installed Hook hashes differ/);
  wrongSlots.done();
  const unsignedMismatch = rpc([[readReceipt,receipt]]);
  await assert.rejects(inspectInstalledReceipt(unsignedMismatch,manifest,{Hooks:[{Hook:{Flags:5}}]},txHash),/slot 0 differs/);
  unsignedMismatch.done();
});

test('prepared install binds payload, fee cap and expiry and rejects extra transaction fields',()=>{
  const prepared = {...draft,Fee:'30',Sequence:10,LastLedgerSequence:210};
  assert.doesNotThrow(()=>validatePreparedInstall(prepared,draft,'30',200));
  assert.throws(()=>validatePreparedInstall(prepared,draft,'29',200),/fee exceeds the cap/);
  assert.throws(()=>validatePreparedInstall(prepared,draft,'30',210),/ledger expiry/);
  assert.throws(()=>validatePreparedInstall({...prepared,SigningPubKey:''},draft,'30',200),/differs from the unsigned draft/);
  assert.throws(()=>validatePreparedInstall({...prepared,Flags:1},draft,'30',200),/Unexpected SetHook transaction flags/);
});

test('fee quote serializes an unsigned SetHook and rejects a generic fee response',async()=>{
  const install = {TransactionType:'SetHook',Account:'rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh',NetworkID:21337,Hooks:draft.Hooks};
  const probe = {command:'fee',tx_blob:encode({...install,Fee:'0',Sequence:1,SigningPubKey:''})};
  const decoded = decode(probe.tx_blob);
  assert.equal(decoded.SigningPubKey,'');
  assert(!decoded.TxnSignature);
  const fee = {ledger_current_index:201,drops:{base_fee:'35099010',base_fee_no_hooks:'10',minimum_fee:'35099010',open_ledger_fee:'35099010'}};
  const server = [{command:'server_info'},{info:{validated_ledger:{seq:200,reserve_base_xrp:1,reserve_inc_xrp:0.2}}}];
  const client = rpc([[probe,fee],server]);
  const quote = await quoteInitialInstall(client,install);
  assert.equal(quote.baseFeeDrops,'35099010');
  assert.equal(quote.accountReserveXah,1);
  client.done();
  const generic = rpc([[probe,{...fee,drops:{...fee.drops,base_fee:'10'}}],server]);
  await assert.rejects(quoteInitialInstall(generic,install),/did not quote a Hook-specific fee/);
  generic.done();
});
