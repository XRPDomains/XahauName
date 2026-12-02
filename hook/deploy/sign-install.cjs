const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {Wallet} = require('xahau');
const {check} = require('./check-mainnet.cjs');
const {validatePreparedInstall} = require('./ledger-preflight.cjs');

function main() {
  const [manifestPath, preparedPath, outputPath, maxFeeDrops, ...extra] = process.argv.slice(2);
  assert(manifestPath && preparedPath && outputPath && maxFeeDrops && !extra.length,
    'Usage: node hook/deploy/sign-install.cjs <candidate.json> <prepared.json> <signed.json> <maxFeeDrops>');
  assert(!process.stdin.isTTY, 'Supply the seed through redirected stdin from a masked local prompt');
  const repo = fs.realpathSync(path.resolve(__dirname,'../..'));
  const output = path.join(fs.realpathSync(path.dirname(outputPath)),path.basename(outputPath));
  const relative = path.relative(repo, output);
  assert(relative.startsWith('..' + path.sep) || path.isAbsolute(relative), 'Store the signed result outside the repository');
  assert(!fs.existsSync(output), 'Signed output file already exists');
  const manifest = JSON.parse(fs.readFileSync(manifestPath));
  const prepared = JSON.parse(fs.readFileSync(preparedPath));
  const draft = check(manifest,true).transaction;
  assert(prepared.result === 'SIMULATED_UNSIGNED_INSTALL' && /^[0-9a-f]{64}$/i.test(prepared.ledgerHash), 'Expected a simulated unsigned install report');
  assert.equal(prepared.maxFeeDrops,maxFeeDrops,'Fee cap differs from the reviewed preparation');
  validatePreparedInstall(prepared.transaction,draft,maxFeeDrops,prepared.ledgerIndex);

  let wallet;
  try {
    wallet = Wallet.fromSeed(fs.readFileSync(0,'utf8').trim());
  } catch {
    throw new Error('Invalid treasury seed');
  }
  assert.equal(wallet.classicAddress,manifest.treasury,'Signing key does not match the candidate treasury');
  const {hash,tx_blob} = wallet.sign(prepared.transaction);
  fs.writeFileSync(output,JSON.stringify({hash,tx_blob},null,2)+'\n',{flag:'wx',mode:0o600});
  console.log(JSON.stringify({result:'SIGNED_OFFLINE',hash}));
}

try {
  main();
} catch (error) {
  console.error('Offline signing failed:', error.message);
  process.exitCode = 1;
}
