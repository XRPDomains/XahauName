const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {createHash} = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const {isValidClassicAddress} = require('xahau');
const {hookMask} = require('./masks.cjs');
const {readMainnetInitialInstall,readMainnetReceipt,prepareMainnetInstall,quoteMainnetInstall} = require('./ledger-preflight.cjs');
const parts = require('../config/handlers.json');
const testnet = require('../../deployments/testnet.json');

const repo = path.resolve(__dirname, '../..');
const build = path.join(repo, 'hook/build/current');
const read = file => fs.readFileSync(file);
const json = file => JSON.parse(read(file));
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const hookHash = bytes => createHash('sha512').update(bytes).digest('hex').slice(0, 64).toUpperCase();
const git = args => execFileSync('git', args, {cwd:repo, encoding:'utf8'}).trim();
const testFiles = ['test-results.json','profile-batch/probes.json','policy-results.json','validation-results.json'];
const hookOnTypes = {issuance:[0], claim:[47,95,99], burn:[46]};

function check(manifest, draftInstall, createCandidate = false) {
  assert(manifest?.schemaVersion === 1, 'Expected candidate schemaVersion 1');
  assert(manifest.network === 'xahau-mainnet' && manifest.networkID === 21337, 'Expected Xahau mainnet (21337)');
  assert(typeof manifest.treasury === 'string' && isValidClassicAddress(manifest.treasury) && manifest.treasury !== testnet.treasury, 'Expected a mainnet candidate treasury address');
  assert(typeof manifest.namespace === 'string' && /^[0-9A-F]{64}$/.test(manifest.namespace) && /[1-9A-F]/.test(manifest.namespace), 'Expected a nonzero uppercase namespace ID');
  assert(manifest.sourceCommit === git(['rev-parse','HEAD']), 'Candidate sourceCommit differs from HEAD');
  assert.equal(git(['status','--porcelain','--','hook/src','hook/config','hook/toolchain','scripts/build-hooks.mjs','scripts/setup-guard.mjs']), '', 'Hook build inputs have uncommitted changes');
  if (!createCandidate) assert.deepEqual(manifest.handlers?.map(row => row?.name), parts, 'Expected all handlers in canonical order');

  const common = read(path.join(repo, 'hook/src/common.h'));
  const verification = json(path.join(build, 'verification.json'));
  const hooks = [];
  const handlers = [];
  assert.deepEqual(verification.artifacts?.map(row => row.name), parts, 'Missing canonical Hook verification artifacts');
  for (const file of testFiles) {
    const rows = json(path.join(build, file));
    assert(Array.isArray(rows) && rows.length && rows.every(row => row.pass === true), 'Missing or failing Hook checks for ' + file);
    assert.equal(verification.results?.find(result => result.file === file)?.passed, rows.length, 'Verification count differs for ' + file);
  }

  for (const [position, name] of parts.entries()) {
    const dir = path.join(build, name);
    const wasm = read(path.join(dir, 'xahau-name-hook.cleaned.wasm'));
    const proof = json(path.join(dir, 'proof.json'));
    const guardLog = read(path.join(dir, 'guard-check.log')).toString();
    const instructions = [...guardLog.matchAll(/execution count: (\d+)/g)].map(match => Number(match[1]));
    const sourceHash = sha256(Buffer.concat([common, read(path.join(repo, 'hook/src/handlers', name + '.c'))]));
    const wasmHash = sha256(wasm);

    assert.equal(proof.part, name, name + ' proof refers to a different handler');
    assert.equal(proof.sourceSha256, sourceHash, name + ' build source hash differs');
    assert(wasm.length < 65536 && WebAssembly.validate(wasm), name + ' invalid or oversized WASM');
    assert.equal(proof.bytes,wasm.length,name + ' WASM size differs');
    assert(proof.sha256 === wasmHash && verification.artifacts[position].sha256 === wasmHash, name + ' artifact hash differs');
    assert(proof.guardPassed === true && guardLog.includes('Hook validation successful!'), name + ' guard evidence missing');
    assert(instructions.length === (name === 'issuance' ? 2 : 1) && instructions.every(count => count > 0 && count <= 65535), name + ' invalid guard instruction counts');
    assert.deepEqual(proof.instructionCounts, instructions, name + ' proof guard counts differ');
    const row = {
      name,position,bytes:wasm.length,sha256:wasmHash,sourceSha256:sourceHash,hash:hookHash(wasm),
      instructionCounts:instructions,hookOn:hookMask(hookOnTypes[name] ?? [0,99]),
      hookCanEmit:hookMask(name === 'issuance' ? [0,45,48] : []),hookApiVersion:0,flags:name === 'burn' ? 5 : 1,
    };
    if (!createCandidate) {
      for (const [field, value] of Object.entries(row)) {
        assert.deepEqual(manifest.handlers[position][field],value,name + ' manifest ' + field + ' differs');
      }
    }
    handlers.push(row);
    if (draftInstall) hooks.push({Hook:{
      CreateCode:wasm.toString('hex').toUpperCase(),
      HookNamespace:manifest.namespace,
      HookOn:row.hookOn,
      HookCanEmit:row.hookCanEmit,
      HookApiVersion:row.hookApiVersion,
      Flags:row.flags,
    }});
  }
  if (createCandidate) return {...manifest,handlers};
  const result = {result:'OFFLINE_PREFLIGHT_PASS', networkID:manifest.networkID, sourceCommit:manifest.sourceCommit, hooks:parts.length};
  if (draftInstall) {
    const transaction = {TransactionType:'SetHook', Account:manifest.treasury, NetworkID:manifest.networkID, Hooks:hooks};
    return {...result, purpose:'INITIAL_INSTALL_UNSIGNED_DRAFT', transaction};
  }
  return result;
}

async function main() {
  const args = process.argv.slice(2);
  if (args[0] === '--check-upgrade') {
    assert.equal(args.length,3,'Usage: --check-upgrade <verified Testnet report> <release source commit>');
    const report=await require('./check-auction-upgrade.cjs').checkUpgrade(path.resolve(args[1]),args[2]);
    console.log(JSON.stringify(report,null,2));
    return;
  }
  if (args[0] === '--create-candidate') {
    assert.equal(args.length,3,'Usage: node hook/deploy/check-mainnet.cjs --create-candidate <treasury> <namespace>');
    const [,treasury,namespace] = args;
    const candidate = {schemaVersion:1,network:'xahau-mainnet',networkID:21337,sourceCommit:git(['rev-parse','HEAD']),treasury,namespace};
    console.log(JSON.stringify(check(candidate,false,true),null,2));
    return;
  }
  const [file, mode, argument, ...extra] = args;
  const verifyReceipt = mode === '--verify-install';
  const prepareInstall = mode === '--prepare-install';
  const quoteInstall = mode === '--quote-install';
  if (verifyReceipt) assert(/^[0-9a-f]{64}$/i.test(argument), 'Expected a 64-hex SetHook transaction hash');
  if (prepareInstall) assert(/^[1-9]\d{0,19}$/.test(argument), 'Expected an explicit positive fee cap in drops');
  const simpleMode = (mode === undefined || ['--draft-install','--ledger-preflight','--quote-install'].includes(mode)) && argument === undefined;
  assert(file && !extra.length && (simpleMode || verifyReceipt || prepareInstall), 'Usage: node hook/deploy/check-mainnet.cjs <candidate.json> [--draft-install | --ledger-preflight | --quote-install | --prepare-install <maxFeeDrops> | --verify-install <txHash>]');
  const manifest = json(file);
  const offline = check(manifest, mode === '--draft-install' || verifyReceipt || prepareInstall || quoteInstall);
  if (quoteInstall) {
    console.log(JSON.stringify(await quoteMainnetInstall(offline.transaction)));
    return;
  }
  if (mode === '--ledger-preflight') {
    const ledger = await readMainnetInitialInstall(manifest);
    console.log(JSON.stringify({offline,ledger}));
    if (ledger.blockers.length) process.exitCode = 1;
    return;
  }
  if (verifyReceipt) {
    console.log(JSON.stringify(await readMainnetReceipt(manifest,offline.transaction,argument.toUpperCase())));
    return;
  }
  if (prepareInstall) {
    console.log(JSON.stringify(await prepareMainnetInstall(manifest,offline.transaction,argument)));
    return;
  }
  console.log(JSON.stringify(offline));
}

if (require.main === module) {
  main().catch(error => {
    console.error('Mainnet preflight failed:', error.message);
    process.exitCode = 1;
  });
}

module.exports = {check};
