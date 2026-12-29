import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {root,upstream,verifyToolchain} from './toolchain.mjs';
import {capture,deploymentConfig,validateSnapshot} from './snapshot.mjs';
import {generate,layout} from './projections.mjs';
const args=process.argv.slice(2),option=name=>{const i=args.indexOf(name);if(i<0)return undefined;if(!args[i+1]||args[i+1].startsWith('--'))throw new Error('Missing '+name);return args[i+1];};
const network=option('--network')??'testnet';if(!['testnet','mainnet'].includes(network))throw new Error('Use --network testnet or mainnet');
const tools=verifyToolchain(),{manifest,config}=deploymentConfig(network,option('--deployment'),option('--wss'));
const snapshotFile=option('--snapshot');
console.log(JSON.stringify({stage:snapshotFile?'load-snapshot':'read-only-snapshot',network}));
const snapshot=validateSnapshot(snapshotFile?JSON.parse(fs.readFileSync(snapshotFile)):await capture(network,manifest,config),network,config);
const out=path.resolve(option('--out')??path.join(root,'hook/build/current','explorer-'+network+'-'+snapshot.ledgerIndex));
fs.mkdirSync(out,{recursive:true});
fs.writeFileSync(path.join(out,'verification.json'),JSON.stringify({result:'NOT_VERIFIED',network,ledgerIndex:snapshot.ledgerIndex,ledgerHash:snapshot.ledgerHash,published:false},null,2)+'\n');
fs.writeFileSync(path.join(out,'snapshot.json'),JSON.stringify(snapshot,null,2)+'\n');
console.log(JSON.stringify({stage:'snapshot-saved',ledgerIndex:snapshot.ledgerIndex,entries:snapshot.entries.length,snapshot:path.join(out,'snapshot.json')}));
const networkCatalog=path.join(root,'explorer',`catalog.${network}.json`);
const catalog=JSON.parse(fs.readFileSync(option('--catalog')??(fs.existsSync(networkCatalog)?networkCatalog:path.join(root,'explorer/catalog.json'))));
const generated=await generate(snapshot,catalog);
const {normalise,lint}=await import(pathToFileURL(path.join(tools,'scripts/lib/manifest.js')));
const {parser}=await import(pathToFileURL(path.join(tools,'scripts/lib/io.js')));
const decoder=parser(),manifests={},warnings=[];
const operationsByHandler={
 issuance:'Handles direct registration and buys, checks length locks and processes auction winner mint requests and emitted offers.',
 'set-address':'Stores receiving-address records and processes address edits.',
 authorization:'Checks authority for profile mutations against the registered domain and native token owner.',
 'set-text':'Stores text records and descriptors. On the auction-enabled deployment the shared text handler also clears records.',
 'clear-text':'Clears text records on the legacy deployment.',
 auction:'xn_auction is a one-byte operation: 1 configures policy, 2 places a bid in native drops, 3 closes, 4 awards, 5 withdraws credit, and 6 finalizes on supported deployments. auction_config is 68 bytes. Scheduled deployments accept auction_windows as four big-endian pairs of uint32 ledger times, in length order 1 to 4. Later bids identify the round by its 32-byte ID.',
 control:'Controls primary selection and profile reset. On the length-lock deployment, a treasury Invoke with xn_reg_locks (one byte, bits 0 through 3) updates direct-registration locks.',
 admin:'Manages pricing, TLDs, registration pause, revenue destination and URI base.',
 claim:'Processes token acceptance and reconciles registration and transfer state.',
 burn:'Checks native-owner burn authorization and cleans up domain state.',
 profile:'Applies a batch of profile record changes.'
};
for(const [name,projections]of Object.entries(generated.projections)){
 const readme=`# XahauName / ${name}\n\nPart of the ten-hook native name-service chain. See the repository protocol and SDK reference for transaction authority and recovery rules.\n\n## State ABI scope\n\nThis ABI is a snapshot-bound explorer description for **${network}**, validated ledger ${snapshot.ledgerIndex}, hash ${snapshot.ledgerHash}. It is not a universal resolver or ownership proof. Exact state-key selectors do not discover future domains, new keys or changed address/descriptor lengths. Regenerate and re-check before publishing an update.\n\nThe hook uses namespace seed ${layout.namespaceSeed}. ${projections.length} projections are assigned to this logical ABI owner; other chain members may write the same record kinds. Each kind is described in only one chain manifest to avoid duplicate tables.\n\nRoot mintedAt is an eight-byte BE integer in seconds since 2000-01-01, not the four-byte ABI Timestamp. Integer drops are UInt64 BE, not serialized NativeAmount. Addresses are explicitly raw bytes; use SDK coin codecs.\n\nThe raw key is always visible. Selector prefixes are truncated hashes/IDs, never labelled as full IDs. Synthetic fixtures are recorded separately and are not ledger entries.\n\n## Operations\n\n${operationsByHandler[name]} See https://github.com/XRPDomains/XahauName/blob/main/docs/SPEC.md for protocol details.\n\nExplorer ABI tooling: ${upstream.repository}, pinned ${upstream.commit}.\n`;
 const raw={name:'XahauName / '+name,description:'Native domain service: '+name+' handler. Snapshot-bound HookState ABI.',readme,repo:'https://github.com/XRPDomains/XahauName',license:'MIT',publishers:[{name:'Redstone (XRPDomains)',type:'organization',url:'https://github.com/XRPDomains'}],namespaces:{[config.namespaceId]:layout.namespaceSeed},abi:{hookStates:projections}};
 const normalized=normalise(raw),check=lint(normalized.manifest.abi.hookStates);
 if(check.errors.length)throw new Error(name+': '+check.errors.join('; '));
 warnings.push(...check.warnings.map(w=>name+': '+w));
 manifests[name]=normalized.manifest;
}
if(warnings.length)throw new Error('Unresolved ABI warnings: '+warnings.join('; '));
const all=Object.entries(manifests).flatMap(([owner,m])=>m.abi.hookStates.map(projection=>({owner,projection})));
const used=new Set();
for(const entry of [...snapshot.entries.map(e=>({k:e.key,v:e.value})),...generated.extra]){
 const matches=all.filter(({projection})=>decoder.decodeHookState(entry.k,entry.v,projection));
 if(matches.length!==1)throw new Error(entry.k+' decoded '+matches.length+' times');
 used.add(matches[0]);
}
if(used.size!==all.length)throw new Error('Unexercised ABI projections');
const write=(name,value)=>fs.writeFileSync(path.join(out,name),JSON.stringify(value,null,2)+'\n');
write('snapshot.json',snapshot);write('state.json',snapshot.entries.map(e=>({k:e.key,v:e.value})));
for(const [name,m]of Object.entries(manifests)){write(name+'.manifest.json',m);write(name+'.abi.json',m.abi.hookStates);}
const check={account:snapshot.treasury,network,ledger:snapshot.ledgerIndex,hooks:snapshot.hooks.map(h=>({...h,manifest:h.name+'.manifest.json'})),state:{[snapshot.namespace]:'state.json'},extra:{[snapshot.namespace]:generated.extra}};
write('check.json',check);
function run(script,params,file){const result=spawnSync(process.execPath,[path.join(tools,'scripts',script),...params],{cwd:out,encoding:'utf8',maxBuffer:16*1024*1024});fs.writeFileSync(path.join(out,file),(result.stdout??'')+(result.stderr??''));if(result.error||result.status!==0)throw new Error('Upstream '+script+' failed; inspect '+path.join(out,file));}
run('check.mjs',[path.join(out,'check.json'),'--samples','1'],'coverage.log');
for(const name of Object.keys(manifests))for(const type of ['abi','manifest'])run('validate.mjs',[path.join(out,name+'.'+type+'.json')],name+'.'+type+'.validate.log');
const sha=file=>crypto.createHash('sha256').update(fs.readFileSync(path.join(root,file))).digest('hex');
const report={result:'PASS',network,ledgerIndex:snapshot.ledgerIndex,ledgerHash:snapshot.ledgerHash,treasury:snapshot.treasury,namespace:snapshot.namespace,hookHashes:snapshot.hookHashes,liveEntries:snapshot.entries.length,syntheticEntries:generated.extra.length,projections:all.length,unmatched:0,ambiguous:0,untestedProjections:0,warnings,recordKinds:generated.counts,toolchain:upstream,stateSchemaSha256:sha('protocol/state-layouts.json'),protocolSchemaSha256:sha('protocol/schema.json'),scope:'Snapshot-bound exact-key selectors. Future states and changed variable-length records require regeneration.',published:false};
write('verification.json',report);
fs.copyFileSync(path.join(tools,'LICENSE'),path.join(out,'ABI-TOOL-LICENSE.txt'));
const hookTable=snapshot.hooks.map((h,i)=>'| '+(i+1)+' | '+h.hash+' | ['+h.name+' manifest]('+h.name+'.manifest.json) | ['+h.name+' ABI]('+h.name+'.abi.json) |').join('\n');
const explorer=network==='mainnet'?'https://xahauwin.com':'https://testnet.xahauwin.com';
fs.writeFileSync(path.join(out,'PUBLISHING.md'),[
 '# Publish the XahauName Hook manifests','',
 'Network: '+network+'. Verified ledger: '+snapshot.ledgerIndex+'. See [verification.json](verification.json) and [coverage.log](coverage.log).','',
 '1. Open [the registry namespace]('+explorer+'/account/'+snapshot.treasury+'#namespaces). Select namespace '+snapshot.namespace+'.',
 '2. Select a Hook tab and match the full hash to the table below. Open the pencil on its card and sign in with your Google or Xaman account.',
 '3. Copy the name, description, README, repository, license and publisher fields from that row’s manifest. Enter namespace seed '+layout.namespaceSeed+' and confirm the namespace check.',
 '4. Open the advanced ABI JSON editor and replace its contents with the bare array from the matching ABI file. An empty array is intentional when another handler describes the shared state.',
 '5. Publish and reload. Confirm the selected version, name and decoded rows before moving to the next tab. Review all ten tabs. A previous manifest is tied to its old HookHash.','',
 '| Slot (1-based) | Installed HookHash | Metadata | Advanced ABI JSON |','| --- | --- | --- | --- |',hookTable,'',
 'Fixtures exercise layouts that were absent from the snapshot. They do not appear as live registry state. Regenerate after an upgrade or a change to hashed keys or variable-length values.','',
 '[Upstream publishing guide](https://github.com/XRPLWin/xahau-hooks-abi-skill/blob/'+upstream.commit+'/reference/publishing.md)',''
].join('\n'));
console.log(JSON.stringify({...report,output:out}));
