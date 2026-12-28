const test=require('node:test'),assert=require('node:assert/strict');
const {resolveNetworkConfig,XAHAU_NETWORKS,MAINNET,TESTNET}=require('../dist');
test('testnet preset retains reviewed deployment; private endpoint override changes transport only',()=>{const c=resolveNetworkConfig({network:'testnet',wss:'wss://private.example'});assert.equal(c.expectedNetworkId,21338);assert.equal(c.treasury,TESTNET.treasury);assert.equal(c.wss,'wss://private.example');assert.equal(XAHAU_NETWORKS.mainnet.walletKitId,'xahau-mainnet');});
test('mainnet uses its own ten-slot preset and accepts a reviewed JSON override',()=>{
 const preset=resolveNetworkConfig({network:'mainnet'});
 assert.deepEqual(preset,MAINNET);assert.notEqual(preset.treasury,TESTNET.treasury);
 assert.equal(Object.keys(preset.hookHashes).length,10);
 const manifest=require('../../../deployments/mainnet.json');
 assert.deepEqual(preset,{wss:MAINNET.wss,...manifest});
 assert.equal(new (require('../dist').XahauNameClient)(preset).auction.supportsFinalize,true);
 assert.throws(()=>resolveNetworkConfig({network:'mainnet',deployment:TESTNET}),/another network/);
 const deployment=JSON.parse(JSON.stringify(MAINNET));deployment.hookHashes.issuance='BB'.repeat(32);
 const updated=resolveNetworkConfig({network:'mainnet',deployment});
 assert.equal(updated.expectedNetworkId,21337);assert.equal(updated.hookHashes.issuance,'BB'.repeat(32));
 assert.notEqual(resolveNetworkConfig({network:'mainnet'}).hookHashes.issuance,updated.hookHashes.issuance);
});
test('network config rejects unknown network, invalid deployment and endpoint',()=>{for(const options of [{network:'evil'},{network:'testnet',wss:'https://example.com'},{network:'mainnet',deployment:{treasury:TESTNET.treasury,namespaceId:'bad',hookHashes:{}}},{network:'mainnet',deployment:{treasury:TESTNET.treasury,namespaceId:'AA'.repeat(32)}}])assert.throws(()=>resolveNetworkConfig(options));});
test('optional indexer reads retain lag and reject another network',async()=>{const {IndexerReadClient}=require('../dist');const status={networkId:21338,indexedThroughLedger:100,ledgerHash:'AA'.repeat(32),observedHead:102,lag:2};let seen;const client=new IndexerReadClient({url:'http://localhost:8787',networkId:21338,fetch:async url=>{seen=String(url);return new Response(JSON.stringify({status,data:{domain:'alice.xah',status:'claimed'}}));}});const result=await client.describe('alice.xah');assert.equal(result.status.lag,2);assert(seen.endsWith('/profile?domain=alice.xah'));const wrong=new IndexerReadClient({url:'http://localhost',networkId:21337,fetch:async()=>new Response(JSON.stringify({status,data:[]}))});await assert.rejects(wrong.listOwnedDomains(TESTNET.treasury),/network mismatch/);});
