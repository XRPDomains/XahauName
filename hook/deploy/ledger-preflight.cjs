const assert = require('node:assert/strict');
const {isDeepStrictEqual} = require('node:util');
const {Client,encode} = require('xahau');

async function inspectInitialInstall(rpc, manifest) {
  assert.equal(rpc.networkID, manifest.networkID, 'RPC network differs from the candidate');
  const request = async fields => (await rpc.request(fields)).result;
  const ledger = await request({command:'ledger',ledger_index:'validated',transactions:false});
  const {ledger_hash:ledgerHash,ledger_index:ledgerIndex} = ledger;
  assert(ledger.validated === true && /^[0-9a-f]{64}$/i.test(ledgerHash) && Number.isSafeInteger(ledgerIndex) && ledgerIndex > 0, 'Expected a validated ledger snapshot');

  const pinned = {account:manifest.treasury,ledger_hash:ledgerHash};
  const account = await request({command:'account_info',...pinned,signer_lists:true});
  assert(account.validated === true && account.ledger_hash === ledgerHash && account.ledger_index === ledgerIndex, 'Treasury response differs from the snapshot');
  const data = account.account_data;
  const signers = account.signer_lists ?? data?.signer_lists ?? [];
  assert(data?.Account === manifest.treasury && Number.isSafeInteger(data.Sequence) && data.Sequence > 0 &&
    typeof data.Balance === 'string' && /^\d+$/.test(data.Balance) && Array.isArray(signers) && signers.length <= 1, 'Invalid treasury account response');
  const list = signers[0];
  if (list) {
    assert(Number.isSafeInteger(list.SignerQuorum) && list.SignerQuorum > 0 && Array.isArray(list.SignerEntries) && list.SignerEntries.length > 0, 'Invalid signer list response');
  }

  // Any existing Hook object makes the initial-install assumption unsafe.
  const objects = await request({command:'account_objects',...pinned,type:'hook'});
  assert(objects.validated === true && objects.ledger_hash === ledgerHash && objects.ledger_index === ledgerIndex &&
    objects.account === manifest.treasury && Array.isArray(objects.account_objects), 'Hook objects response differs from the snapshot');
  const blockers = [];
  if (objects.account_objects.length || objects.marker != null) blockers.push('TREASURY_HOOK_SLOTS_NOT_CONFIRMED_EMPTY');
  if (account.account_flags?.tshCollect !== true) blockers.push('TREASURY_COLLECT_FLAG_NOT_ENABLED');
  const masterEnabled = Number.isSafeInteger(data.Flags) ? (data.Flags & 0x00100000) === 0 : null;
  if (masterEnabled === null) blockers.push('TREASURY_SIGNING_FLAGS_UNAVAILABLE');
  else if (!masterEnabled && !data.RegularKey && !list) blockers.push('NO_SIGNING_METHOD_REPORTED');
  return {
    result:blockers.length ? 'LEDGER_PREFLIGHT_BLOCKED' : 'LEDGER_PREFLIGHT_PASS',
    networkID:rpc.networkID,
    ledgerHash,
    ledgerIndex,
    treasury:manifest.treasury,
    balanceDrops:data.Balance,
    nextSequence:data.Sequence,
    signing:{masterEnabled,hasRegularKey:!!data.RegularKey,signerQuorum:list?.SignerQuorum ?? null,signerCount:list?.SignerEntries.length ?? 0},
    blockers,
  };
}

async function readMainnetInitialInstall(manifest) {
  return withMainnet(rpc => inspectInitialInstall(rpc, manifest));
}

async function quoteInitialInstall(rpc, draft) {
  assert.equal(rpc.networkID,draft.NetworkID,'RPC network differs from the candidate');
  const probe = encode({...draft,Fee:'0',Sequence:1,SigningPubKey:''});
  const [fee,server] = await Promise.all([
    rpc.request({command:'fee',tx_blob:probe}),
    rpc.request({command:'server_info'}),
  ]);
  const drops = fee.result.drops;
  assert(['base_fee','base_fee_no_hooks','minimum_fee','open_ledger_fee'].every(field =>
    typeof drops?.[field] === 'string' && /^[1-9]\d*$/.test(drops[field])), 'Invalid SetHook fee response');
  assert(BigInt(drops.base_fee)>BigInt(drops.base_fee_no_hooks),'RPC did not quote a Hook-specific fee');
  const ledger = server.result.info?.validated_ledger;
  assert(Number.isSafeInteger(ledger?.seq) && Number.isFinite(ledger.reserve_base_xrp) &&
    Number.isFinite(ledger.reserve_inc_xrp) && ledger.reserve_base_xrp>0 && ledger.reserve_inc_xrp>=0, 'Validated reserve settings are unavailable');
  return {
    result:'UNSIGNED_INSTALL_FEE_QUOTE',networkID:rpc.networkID,validatedLedger:ledger.seq,
    feeLedger:fee.result.ledger_current_index,baseFeeDrops:drops.base_fee,
    minimumFeeDrops:drops.minimum_fee,openLedgerFeeDrops:drops.open_ledger_fee,
    accountReserveXah:ledger.reserve_base_xrp,ownerReservePerUnitXah:ledger.reserve_inc_xrp,
  };
}

async function prepareInitialInstall(rpc, manifest, draft, maxFeeDrops) {
  assert(typeof maxFeeDrops === 'string' && /^[1-9]\d{0,19}$/.test(maxFeeDrops), 'Expected an explicit positive fee cap in drops');
  const before = await inspectInitialInstall(rpc,manifest);
  assert.equal(before.blockers.length,0,'Treasury preflight blocked: ' + before.blockers.join(', '));
  assert(before.signing.masterEnabled && !before.signing.hasRegularKey && !before.signing.signerQuorum, 'Single-owner preparation requires the enabled master key as the only signing method');
  const tx = await rpc.autofill(draft);
  validatePreparedInstall(tx,draft,maxFeeDrops,before.ledgerIndex);
  assert.equal(tx.Sequence,before.nextSequence,'Prepared sequence differs from the validated snapshot');
  assert(BigInt(tx.Fee) < BigInt(before.balanceDrops),'Prepared fee exceeds available balance');
  const simulation = (await rpc.simulate({...tx,SigningPubKey:''})).result;
  assert.equal(simulation.engine_result ?? simulation.meta?.TransactionResult,'tesSUCCESS','SetHook simulation failed');
  const after = await inspectInitialInstall(rpc,manifest);
  assert(after.blockers.length === 0 && after.nextSequence === before.nextSequence && isDeepStrictEqual(after.signing,before.signing) &&
    after.ledgerIndex >= before.ledgerIndex && tx.LastLedgerSequence > after.ledgerIndex && BigInt(tx.Fee) < BigInt(after.balanceDrops),
  'Treasury changed or transaction expired during preparation');
  return {result:'SIMULATED_UNSIGNED_INSTALL',ledgerHash:after.ledgerHash,ledgerIndex:after.ledgerIndex,maxFeeDrops,transaction:tx};
}

function validatePreparedInstall(tx, draft, maxFeeDrops, ledgerIndex) {
  const {Fee,Sequence,LastLedgerSequence,Flags,...payload} = tx;
  assert(isDeepStrictEqual(payload,draft), 'Prepared transaction differs from the unsigned draft');
  assert(Flags === undefined || Flags === 0 || Flags === 0x80000000, 'Unexpected SetHook transaction flags');
  assert(Number.isSafeInteger(ledgerIndex) && ledgerIndex > 0 && Number.isSafeInteger(Sequence) && Sequence > 0 &&
    Number.isSafeInteger(LastLedgerSequence) && LastLedgerSequence > ledgerIndex, 'Invalid sequence or ledger expiry');
  assert(typeof maxFeeDrops === 'string' && /^[1-9]\d{0,19}$/.test(maxFeeDrops) &&
    typeof Fee === 'string' && /^[1-9]\d*$/.test(Fee) && BigInt(Fee) <= BigInt(maxFeeDrops), 'Prepared fee exceeds the cap');
}

async function inspectInstalledReceipt(rpc, manifest, draft, txHash) {
  assert.equal(rpc.networkID, manifest.networkID, 'RPC network differs from the candidate');
  const request = async fields => (await rpc.request(fields)).result;
  const receipt = await request({command:'tx',transaction:txHash,binary:false});
  const tx = receipt.tx_json ?? receipt;
  const ledgerIndex = receipt.ledger_index;
  assert(receipt.validated === true && receipt.meta?.TransactionResult === 'tesSUCCESS' &&
    (receipt.hash ?? tx.hash) === txHash && Number.isSafeInteger(ledgerIndex) && ledgerIndex > 0, 'Expected the validated successful installation receipt');
  assert(tx.TransactionType === 'SetHook' && tx.Account === manifest.treasury && tx.NetworkID === manifest.networkID, 'SetHook identity differs from the draft');
  assert.equal(tx.Hooks?.length, draft.Hooks.length, 'SetHook slot count differs from the draft');
  for (const [position, expected] of draft.Hooks.entries()) {
    assert(isDeepStrictEqual(tx.Hooks[position], expected), 'SetHook slot ' + position + ' differs from the draft');
  }
  const ledger = await request({command:'ledger',ledger_index:ledgerIndex,transactions:false});
  const ledgerHash = ledger.ledger_hash;
  assert(ledger.validated === true && ledger.ledger_index === ledgerIndex && /^[0-9a-f]{64}$/i.test(ledgerHash), 'Expected the validated installation ledger');
  const objects = await request({command:'account_objects',account:manifest.treasury,ledger_hash:ledgerHash,type:'hook'});
  assert(objects.validated === true && objects.ledger_hash === ledgerHash && objects.ledger_index === ledgerIndex &&
    objects.account === manifest.treasury && !objects.marker && Array.isArray(objects.account_objects), 'Incomplete or unpinned installation ledger response');
  const installed = objects.account_objects.flatMap(row => row.Hooks ?? []).map(row => row.Hook?.HookHash);
  assert.deepEqual(installed, manifest.handlers.map(row => row.hash), 'Installed Hook hashes differ from the candidate');
  const clientDeployment = {
    expectedNetworkId:manifest.networkID,treasury:manifest.treasury,namespaceId:manifest.namespace,
    hookHashes:Object.fromEntries(manifest.handlers.map((row,position)=>[row.name,installed[position]])),
  };
  return {result:'INSTALL_RECEIPT_VERIFIED',txHash,ledgerHash,ledgerIndex,installedHooks:installed.length,clientDeployment};
}

async function withMainnet(inspect) {
  const rpc = new Client('wss://xahau.network', {connectionTimeout:6000, timeout:10000});
  try {
    await rpc.connect();
    return await inspect(rpc);
  } finally {
    if (rpc.isConnected()) await rpc.disconnect();
  }
}

const readMainnetReceipt = (manifest,draft,txHash) => withMainnet(rpc => inspectInstalledReceipt(rpc,manifest,draft,txHash));
const prepareMainnetInstall = (manifest,draft,maxFeeDrops) => withMainnet(rpc => prepareInitialInstall(rpc,manifest,draft,maxFeeDrops));
const quoteMainnetInstall = draft => withMainnet(rpc => quoteInitialInstall(rpc,draft));

module.exports = {inspectInitialInstall,inspectInstalledReceipt,prepareInitialInstall,validatePreparedInstall,quoteInitialInstall,readMainnetInitialInstall,readMainnetReceipt,prepareMainnetInstall,quoteMainnetInstall};
