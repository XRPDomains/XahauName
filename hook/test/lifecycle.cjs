const fs=require('fs'),assert=require('node:assert/strict'),crypto=require('crypto');
const root=process.env.HOOK_TEST_ARTIFACT_DIR || require('node:path').resolve(__dirname,'../build/current'),active=JSON.parse(fs.readFileSync(require('node:path').resolve(__dirname,'../config/handlers.json')));
const codec=require('xahau'),addr=require('xahau');
const metadataBase='https://xrpdomains.xyz/api/nftdomains/metadata/',baseKey=sha=>sha('_uri_base_v1').toString('hex');
const owner=Buffer.alloc(20,0x11),buyer=Buffer.alloc(20,0x22),sha=b=>crypto.createHash('sha512').update(b).digest().subarray(0,32),id=sha(Buffer.concat([Buffer.from([0,85]),owner,Buffer.from(metadataBase+'alice.xah')])),pkey=Buffer.concat([Buffer.from('pending:'),id.subarray(0,24)]).toString('hex'),rootkey=sha('alice.xah:root').toString('hex');
const results=[];function test(name,f){try{f();results.push({name,pass:true});}catch(e){results.push({name,pass:false,error:e.stack||String(e)});}}
function setup(k,o){return require(root+'/'+k+'/runtime.cjs').setup({...o,enforceGuards:true});}
function params(op,data={}){const p=new Map([['xn_v',Buffer.from([2])],['op',Buffer.from([op])],['label',Buffer.from('alice')],['tld',Buffer.from('xah')]]);for(const [k,v]of Object.entries(data))p.set(k,Buffer.isBuffer(v)?v:Buffer.from(v));return p;}
function chain(op,data={},options={}){const values=options.values||new Map(),before=new Map([...values].map(([k,v])=>[k,Buffer.from(v)])),all=[];const amount=Buffer.alloc(8);amount.writeBigUInt64BE(0x4000000000000000n+BigInt(options.drops??12));const fields=options.fields||new Map([[524289,options.sender||owner],[393217,amount]]);for(const k of active){const t=setup(k,{...options,values,fields,params:options.params||params(op,data)}),r=t.invoke('hook',0);all.push({k,t,r});if(r.kind==='rollback'||r.kind==='guard'){values.clear();for(const [key,value]of before)values.set(key,value);return {values,all,r,failed:k};}}return {values,all,r:all.at(-1).r};}
function fields(json){const f=new Map([[65538,Buffer.from([0,({URITokenMint:45,URITokenCreateSellOffer:48,Payment:0})[json.TransactionType]])],[524289,Buffer.from(addr.decodeAccountID(json.Account))]]);if(json.URI)f.set(458757,Buffer.concat([Buffer.from([json.URI.length/2]),Buffer.from(json.URI,'hex')]));if(json.URITokenID)f.set(327716,Buffer.from(json.URITokenID,'hex'));if(json.InvoiceID)f.set(327697,Buffer.from(json.InvoiceID,'hex'));return f;}
function cb(s,e,o={}){const t=setup('issuance',{values:s.values,fields:fields(e.json),txid:e.hash,...o});return{t,r:t.invoke('cbak',o.reason||0)};}
function start(){const s=chain(1,{recipient:buyer.toString('hex')},{values:new Map([[sha('_uri_base_v1').toString('hex'),Buffer.from(metadataBase)]])});assert(!s.failed,JSON.stringify(s.all.map(x=>[x.k,x.r])));const mint=s.all[0].t.emitted[0];assert(mint);return{values:s.values,mint};}
function claimed(){const s=start(),m=cb(s,s.mint),offer=m.t.emitted[0];assert.equal(m.r.text,'offer queued');assert.equal(cb(s,offer).r.text,'awaiting claim');const f=new Map([[327716,id],[524289,buyer]]),t=setup('claim',{values:s.values,fields:f,result:0,txType:47}),r=t.invoke('hook',2);assert.equal(r.text,'claimed',JSON.stringify(r));return s;}
function ok(r){assert(!r.failed,JSON.stringify(r.all.map(x=>[x.k,x.r])));}
test('native pricing parameters write exact 81-byte table',()=>{const p=Buffer.alloc(80);for(let i=0;i<10;i++)p.writeBigUInt64BE(1000n,i*8);const s=chain(10,{prices:p},{txType:99});ok(s);const v=s.values.get(sha('_pricing_v1').toString('hex'));assert.equal(v.length,81);assert(v.subarray(1).equals(p));});
test('register -> mint -> offer -> claim finalizes only after claim',()=>{const s=claimed();assert(s.values.get(rootkey).subarray(0,20).equals(buyer));assert(!s.values.has(pkey));});
test('strong claim schedules weak pass without early root',()=>{const s=start(),f=new Map([[327716,id],[524289,buyer]]),t=setup('claim',{values:s.values,fields:f,txType:47,noMeta:true}),r=t.invoke('hook',0);assert.equal(r.text,'await result');assert.equal(t.calls.filter(c=>c.api==='hook_again').length,1);assert(!s.values.has(rootkey));});
test('failed URITokenBuy cannot create root',()=>{const s=start(),f=new Map([[327716,id],[524289,buyer]]),t=setup('claim',{values:s.values,fields:f,txType:47,result:101});assert.equal(t.invoke('hook',2).text,'not successful');assert(!s.values.has(rootkey));});
test('mint failure -> refund confirmation clears pending',()=>{const s=start(),failed=cb(s,s.mint,{result:101});assert.equal(failed.r.text,'refund queued');assert(s.values.has(pkey));assert.equal(cb(s,failed.t.emitted[0]).r.text,'refunded');assert(!s.values.has(pkey));});
test('unauthorized pricing rejected',()=>{const r=chain(10,{prices:Buffer.alloc(80)},{sender:buyer,txType:99});assert.equal(r.r.kind,'rollback');assert.equal(r.r.code,40);});
test('unknown opcode rejected',()=>{const r=chain(15);assert.equal(r.r.kind,'rollback');assert.equal(r.r.code,4);});
test('bare Payment has no protocol side effects',()=>{const r=chain(0,{},{params:new Map()});ok(r);assert.equal(r.values.size,0);assert(r.all.every(x=>x.t.emitted.length===0));});
test('128-byte addr survives native parameter transport',()=>{const s=claimed(),ct=Buffer.alloc(4);ct.writeUInt32BE(144);const r=chain(4,{coinType:ct,addr:'ab'.repeat(128)},{sender:buyer,values:s.values});ok(r);assert.equal(s.values.get(sha('alice.xah:addr:144').toString('hex')).length,128);});
test('15 addresses can be inserted and first removed with guards',()=>{const s=claimed();for(let i=0;i<15;i++){const ct=Buffer.alloc(4);ct.writeUInt32BE(i);ok(chain(4,{coinType:ct,addr:'ab'},{sender:buyer,values:s.values}));}ok(chain(5,{coinType:Buffer.alloc(4)},{sender:buyer,values:s.values}));const idx=s.values.get(sha('alice.xah:records').toString('hex'));assert.equal(idx.readUInt16BE(1),14);});
test('clear text distinguishes same-prefix same-length standard keys',()=>{const s=claimed();for(const key of ['com.twitter','com.discord'])ok(chain(6,{key,value:'hi'},{sender:buyer,values:s.values}));ok(chain(7,{key:'com.discord'},{sender:buyer,values:s.values}));const idx=s.values.get(sha('alice.xah:records').toString('hex'));assert.equal(idx[3],1);assert.equal(idx[34],6);});
test('15 standard texts can be inserted and first removed with guards',()=>{const s=claimed();for(const key of ['avatar','description','url','email','notice','keywords','com.twitter','com.github','com.discord','com.reddit','com.linkedin','org.telegram','name','location','contenthash'])ok(chain(6,{key,value:'hi'},{sender:buyer,values:s.values}));ok(chain(7,{key:'avatar'},{sender:buyer,values:s.values}));assert.equal(s.values.get(sha('alice.xah:records').toString('hex'))[3],14);});
test('maximum indexed addr+text records are all removed by confirmed burn',()=>{const s=claimed();for(let i=0;i<15;i++){const ct=Buffer.alloc(4);ct.writeUInt32BE(i);ok(chain(4,{coinType:ct,addr:'ab'},{sender:buyer,values:s.values}));}const texts=['avatar','description','url','email','notice','keywords','com.twitter','com.github','com.discord','com.reddit','com.linkedin','org.telegram','name','location','contenthash'];for(const key of texts)ok(chain(6,{key,value:'hi'},{sender:buyer,values:s.values}));const f=new Map([[327716,id],[524289,buyer]]),t=setup('burn',{values:s.values,fields:f,txType:46,result:0});assert.equal(t.invoke('hook',2).text,'burned');assert(!s.values.has(rootkey));for(let i=0;i<15;i++)assert(!s.values.has(sha('alice.xah:addr:'+i).toString('hex')));for(const key of texts)assert(!s.values.has(sha('alice.xah:text:'+key).toString('hex')));});

// Primary reads/writes must use the same native v2 protocol as other handlers.
const primarykey=sha(Buffer.concat([Buffer.from('primary_of:'),buyer])).toString('hex');
const betakey=sha('beta.xah:root').toString('hex');
function primary(s,flag,data={},options={}){return chain(3,{...(flag===undefined?{}:{flag}),...data},{sender:buyer,txType:99,values:s.values,...options});}
function primarySetup(){const s=claimed();s.values.set(betakey,Buffer.from(s.values.get(rootkey)));const bid=sha('beta token');s.values.set(sha('beta.xah:token').toString('hex'),bid);s.values.set(Buffer.concat([Buffer.from('lof:'),bid.subarray(0,28)]).toString('hex'),Buffer.from('beta.xah'));return s;}
function assertPrimary(s,key){assert.equal(s.values.get(rootkey)[20]&1,key===rootkey?1:0);assert.equal(s.values.get(betakey)[20]&1,key===betakey?1:0);assert.equal(s.values.get(primarykey)?.toString('hex'),key||undefined);}
function expectRollback(r,code){assert.equal(r.r.kind,'rollback',JSON.stringify(r.r));assert.equal(r.r.code,code);}
test('primary enable writes root flag and owner reverse root key',()=>{const s=primarySetup();ok(primary(s,Buffer.from([1])));assertPrimary(s,rootkey);});
test('primary switch clears previous root and moves owner reverse key',()=>{const s=primarySetup();ok(primary(s,Buffer.from([1])));ok(primary(s,Buffer.from([1]),{label:'beta'}));assertPrimary(s,betakey);});
test('primary disable clears root flag and owner reverse key',()=>{const s=primarySetup();ok(primary(s,Buffer.from([1])));ok(primary(s,Buffer.from([0])));assertPrimary(s,null);});
test('primary clear nonprimary preserves another primary',()=>{const s=primarySetup();ok(primary(s,Buffer.from([1]),{label:'beta'}));ok(primary(s,Buffer.from([0])));assertPrimary(s,betakey);});
test('primary repeated enable is idempotent',()=>{const s=primarySetup();ok(primary(s,Buffer.from([1])));ok(primary(s,Buffer.from([1])));assertPrimary(s,rootkey);});
test('primary repeated disable is idempotent',()=>{const s=primarySetup();ok(primary(s,Buffer.from([0])));ok(primary(s,Buffer.from([0])));assertPrimary(s,null);});
for(const [name,flag] of [['missing',undefined],['empty',Buffer.alloc(0)],['two',Buffer.from([2])],['255',Buffer.from([255])],['text true',Buffer.from('true')],['text 1',Buffer.from('1')],['two bytes',Buffer.from([0,1])]])test('primary rejects '+name+' flag without state writes',()=>{const s=primarySetup();const before=JSON.stringify([...s.values].map(([k,v])=>[k,v.toString('hex')]));expectRollback(primary(s,flag),3);assert.equal(JSON.stringify([...s.values].map(([k,v])=>[k,v.toString('hex')])),before);});
test('primary rejects nonowner',()=>{const s=primarySetup();expectRollback(primary(s,Buffer.from([1]),{},{sender:owner}),12);assertPrimary(s,null);});
test('primary ignores legacy lock bits',()=>{const s=primarySetup();s.values.get(rootkey)[20]=2;ok(primary(s,Buffer.from([1])));assertPrimary(s,rootkey);});
test('primary root write failure rolls back',()=>{const s=primarySetup();expectRollback(primary(s,Buffer.from([1]),{},{failWritePredicate:(n,k)=>k===rootkey}),20);});
test('primary reverse write failure rolls back',()=>{const s=primarySetup();expectRollback(primary(s,Buffer.from([1]),{},{failWritePredicate:(n,k)=>k===primarykey}),20);});
test('primary previous root write failure rolls back',()=>{const s=primarySetup();ok(primary(s,Buffer.from([1])));expectRollback(primary(s,Buffer.from([1]),{label:'beta'},{failWritePredicate:(n,k)=>k===rootkey}),20);});
test('primary reverse deletion failure rolls back',()=>{const s=primarySetup();s.values.get(rootkey)[20]|=1;s.values.set(primarykey,Buffer.from(rootkey,'hex'));expectRollback(primary(s,Buffer.from([0]),{},{failWritePredicate:(n,k)=>n===0&&k===primarykey}),20);});


test('primary fixed-width comparison checks every byte of 32-byte keys',()=>{for(let i=0;i<32;i++){const s=primarySetup(),old=Buffer.from(rootkey,'hex');old[i]^=128;const oldKey=old.toString('hex'),v=Buffer.from(s.values.get(rootkey));v[20]=1;s.values.set(oldKey,v);s.values.set(primarykey,old);ok(primary(s,Buffer.from([1])));assert.equal(s.values.get(oldKey)[20]&1,0,'byte '+i);assertPrimary(s,rootkey);}});
test('reset clears enabled primary and owner reverse map',()=>{const s=primarySetup();ok(primary(s,Buffer.from([1])));ok(chain(9,{},{sender:buyer,txType:99,values:s.values}));assertPrimary(s,null);});
test('confirmed burn clears enabled primary and owner reverse map',()=>{const s=primarySetup();ok(primary(s,Buffer.from([1])));const f=new Map([[327716,id],[524289,buyer]]),t=setup('burn',{values:s.values,fields:f,txType:46,result:0});assert.equal(t.invoke('hook',2).text,'burned');assert(!s.values.has(rootkey));assert(!s.values.has(primarykey));});


// Transfer and collect-call burn regressions: execute actual cleaned WASM.
const nextOwner=Buffer.alloc(20,0x33);
function transferSetup(){const s=primarySetup();ok(primary(s,Buffer.from([1])));const ct=Buffer.alloc(4);ct.writeUInt32BE(144);ok(chain(4,{coinType:ct,addr:'abcd'},{sender:buyer,values:s.values}));ok(chain(6,{key:'description',value:'preserved'},{sender:buyer,values:s.values}));return s;}
for(const ctx of [1,2])test('transfer ctx '+ctx+' updates owner and clears records, primary and lock',()=>{const s=transferSetup();s.values.get(rootkey)[20]|=2;const f=new Map([[327716,id],[524289,nextOwner]]),t=setup('claim',{values:s.values,fields:f,txType:47,result:0});assert.equal(t.invoke('hook',ctx).text,'transferred');assert(s.values.get(rootkey).subarray(0,20).equals(nextOwner));assert.equal(s.values.get(rootkey)[20],0);assert(!s.values.has(primarykey));assert(!s.values.has(sha('alice.xah:addr:144').toString('hex')));assert(!s.values.has(sha('alice.xah:text:description').toString('hex')));assert(!s.values.has(sha('alice.xah:records').toString('hex')));});
test('failed secondary buy preserves previous owner and primary',()=>{const s=transferSetup(),before=JSON.stringify([...s.values]);const t=setup('claim',{values:s.values,fields:new Map([[327716,id],[524289,nextOwner]]),txType:47,result:101});assert.equal(t.invoke('hook',2).text,'not successful');assert.equal(JSON.stringify([...s.values]),before);});
test('transfer primary deletion failure rolls back instead of acknowledging',()=>{const s=transferSetup(),t=setup('claim',{values:s.values,fields:new Map([[327716,id],[524289,nextOwner]]),txType:47,result:0,failWritePredicate:(n,k)=>n===0&&k===primarykey});const r=t.invoke('hook',2);assert.equal(r.kind,'rollback');assert.equal(r.code,20);});
test('transfer root write failure rolls back instead of acknowledging',()=>{const s=transferSetup(),t=setup('claim',{values:s.values,fields:new Map([[327716,id],[524289,nextOwner]]),txType:47,result:0,failWritePredicate:(n,k)=>k===rootkey});assert.equal(t.invoke('hook',2).kind,'rollback');});
test('collect-call burn ctx 1 cleans root, reverse maps, records and primary',()=>{const s=transferSetup(),t=setup('burn',{values:s.values,fields:new Map([[327716,id],[524289,buyer]]),txType:46,result:0});assert.equal(t.invoke('hook',1).text,'burned');for(const key of [rootkey,primarykey,sha('alice.xah:addr:144').toString('hex'),sha('alice.xah:text:description').toString('hex'),sha('alice.xah:records').toString('hex'),Buffer.concat([Buffer.from('lof:'),id.subarray(0,28)]).toString('hex'),Buffer.concat([Buffer.from('uri:'),id.subarray(0,28)]).toString('hex')])assert(!s.values.has(key),key);assert.equal(t.calls.filter(c=>c.api==='hook_again').length,0);});
for(const key of [primarykey,rootkey,sha('alice.xah:records').toString('hex'),Buffer.concat([Buffer.from('lof:'),id.subarray(0,28)]).toString('hex'),Buffer.concat([Buffer.from('uri:'),id.subarray(0,28)]).toString('hex')])test('burn deletion failure '+key+' does not acknowledge success',()=>{const s=transferSetup(),t=setup('burn',{values:s.values,fields:new Map([[327716,id],[524289,buyer]]),txType:46,result:0,failWritePredicate:(n,k)=>n===0&&k===key});assert.equal(t.invoke('hook',1).kind,'rollback');});
test('failed weak burn preserves all state',()=>{const s=transferSetup(),before=JSON.stringify([...s.values]),t=setup('burn',{values:s.values,fields:new Map([[327716,id],[524289,buyer]]),txType:46,result:101});assert.equal(t.invoke('hook',1).text,'not successful');assert.equal(JSON.stringify([...s.values]),before);});


// Complete custom text enumeration and destructive lifecycle boundaries.
const customNames=Array.from({length:15},(_,i)=>'custom.same-prefix.'+String(i).padStart(2,'0'));
function setTextRecord(s,key,value='value'){return chain(6,{key,value},{sender:buyer,txType:99,values:s.values});}
function clearTextRecord(s,key){return chain(7,{key},{sender:buyer,txType:99,values:s.values});}
function slotKey(slot){return sha(Buffer.concat([Buffer.from('txi:'),Buffer.from(rootkey,'hex'),Buffer.from([slot])])).toString('hex');}
function assertTextGone(s,keys){for(const key of keys)assert(!s.values.has(sha('alice.xah:text:'+key).toString('hex')),key);for(let i=0;i<15;i++)assert(!s.values.has(slotKey(i)),'slot '+i);}
for(const kind of ['transfer','burn','reset'])test(kind+' deletes maximum 15 custom names and their slot index state',()=>{const s=claimed();for(const name of customNames)ok(setTextRecord(s,name));assert.equal(s.values.get(sha('alice.xah:records').toString('hex'))[3],15);for(let i=0;i<15;i++)assert.equal(s.values.get(slotKey(i)).subarray(32).toString(),customNames[i]);if(kind==='reset')ok(chain(9,{},{sender:buyer,txType:99,values:s.values}));else{const t=setup(kind==='transfer'?'claim':'burn',{values:s.values,fields:new Map([[327716,id],[524289,kind==='transfer'?nextOwner:buyer]]),txType:kind==='transfer'?47:46,result:0});assert.equal(t.invoke('hook',kind==='transfer'?2:1).text,kind==='transfer'?'transferred':'burned');}assertTextGone(s,customNames);});
test('custom keys with identical prefixes and lengths remain distinct',()=>{const s=claimed();ok(setTextRecord(s,'custom.foo.a','first'));ok(setTextRecord(s,'custom.foo.b','second'));ok(clearTextRecord(s,'custom.foo.a'));assert(!s.values.has(sha('alice.xah:text:custom.foo.a').toString('hex')));assert.equal(s.values.get(sha('alice.xah:text:custom.foo.b').toString('hex')).toString(),'second');assert.equal(s.values.get(sha('alice.xah:records').toString('hex'))[3],1);});
test('updating an existing custom key at capacity does not add slots',()=>{const s=claimed();for(const name of customNames)ok(setTextRecord(s,name));ok(setTextRecord(s,customNames[14],'updated'));assert.equal(s.values.get(sha('alice.xah:records').toString('hex'))[3],15);assert.equal(s.values.get(sha('alice.xah:text:'+customNames[14]).toString('hex')).toString(),'updated');});
test('16th custom key is rejected without unindexed data',()=>{const s=claimed();for(const name of customNames)ok(setTextRecord(s,name));const r=setTextRecord(s,'custom.overflow');expectRollback(r,62);assert(!s.values.has(sha('alice.xah:text:custom.overflow').toString('hex')));});
test('full standard index rejects new custom text instead of orphaning it',()=>{const s=claimed();for(const name of ['avatar','description','url','email','notice','keywords','com.twitter','com.github','com.discord','com.reddit','com.linkedin','org.telegram','name','location','contenthash'])ok(setTextRecord(s,name));expectRollback(setTextRecord(s,'custom.overflow'),62);assert(!s.values.has(sha('alice.xah:text:custom.overflow').toString('hex')));});
test('cleared custom slots are reusable without breaking shifted descriptors',()=>{const s=claimed();for(const name of customNames)ok(setTextRecord(s,name));ok(clearTextRecord(s,customNames[0]));ok(setTextRecord(s,'custom.replacement'));assert.equal(s.values.get(sha('alice.xah:records').toString('hex'))[3],15);for(const name of customNames.slice(1))assert(s.values.has(sha('alice.xah:text:'+name).toString('hex')));ok(chain(9,{},{sender:buyer,txType:99,values:s.values}));assertTextGone(s,[...customNames,'custom.replacement']);});
test('mixed legacy standard and custom index clears exactly on reset',()=>{const s=claimed();for(const key of ['com.twitter','com.discord','custom.foo.a','custom.foo.b'])ok(setTextRecord(s,key));ok(clearTextRecord(s,'com.discord'));assert(s.values.has(sha('alice.xah:text:com.twitter').toString('hex')));ok(chain(9,{},{sender:buyer,txType:99,values:s.values}));assertTextGone(s,['com.twitter','com.discord','custom.foo.a','custom.foo.b']);});
test('same-owner successful buy leaves profile, lock and primary unchanged',()=>{const s=transferSetup();s.values.get(rootkey)[20]|=2;const before=JSON.stringify([...s.values]);const t=setup('claim',{values:s.values,fields:new Map([[327716,id],[524289,buyer]]),txType:47,result:0});assert.equal(t.invoke('hook',2).text,'transferred');assert.equal(JSON.stringify([...s.values]),before);});
for(const key of [slotKey(0),sha('alice.xah:text:custom.foo.a').toString('hex')])test('custom cleanup deletion failure rolls back '+key,()=>{const s=claimed();ok(setTextRecord(s,'custom.foo.a'));const t=setup('burn',{values:s.values,fields:new Map([[327716,id],[524289,buyer]]),txType:46,result:0,failWritePredicate:(n,k)=>n===0&&k===key});assert.equal(t.invoke('hook',1).kind,'rollback');});
test('custom index creation failure does not write record',()=>{const s=claimed(),r=chain(6,{key:'custom.foo.a',value:'value'},{sender:buyer,txType:99,values:s.values,failWritePredicate:(n,k)=>k===slotKey(0)});expectRollback(r,20);assert(!s.values.has(sha('alice.xah:text:custom.foo.a').toString('hex')));});
test('corrupt existing index is rejected rather than dropped',()=>{const s=claimed();s.values.set(sha('alice.xah:records').toString('hex'),Buffer.from([1,0]));expectRollback(setTextRecord(s,'custom.foo.a'),20);});


for(const kind of ['transfer','burn'])test(kind+' maximum 15 addresses plus 15 custom records and long domain/key',()=>{
 const label='a'.repeat(57),tld='xahau',name=label+'.'+tld,rk=sha(name+':root').toString('hex'),tid=sha(Buffer.concat([Buffer.from([0,85]),owner,Buffer.from(name)])),values=new Map(),rv=Buffer.alloc(32);buyer.copy(rv);values.set(rk,rv);values.set(Buffer.concat([Buffer.from('lof:'),tid.subarray(0,28)]).toString('hex'),Buffer.from(name));values.set(Buffer.concat([Buffer.from('uri:'),tid.subarray(0,28)]).toString('hex'),Buffer.from(name));
 const keys=Array.from({length:15},(_,i)=>'x'.repeat(37)+String(i).padStart(2,'0'));
 for(let i=0;i<15;i++){const ct=Buffer.alloc(4);ct.writeUInt32BE(i*1000);ok(chain(4,{label,tld,coinType:ct,addr:'ab'.repeat(128)},{sender:buyer,txType:99,values}));ok(chain(6,{label,tld,key:keys[i],value:'value'},{sender:buyer,txType:99,values}));}
 const t=setup(kind==='transfer'?'claim':'burn',{values,fields:new Map([[327716,tid],[524289,kind==='transfer'?nextOwner:buyer]]),txType:kind==='transfer'?47:46,result:0});assert.equal(t.invoke('hook',kind==='transfer'?2:1).text,kind==='transfer'?'transferred':'burned');for(let i=0;i<15;i++){assert(!values.has(sha(name+':addr:'+i*1000).toString('hex')));assert(!values.has(sha(name+':text:'+keys[i]).toString('hex')));}assert(!values.has(sha(name+':records').toString('hex')));assert.equal(values.size,kind==='transfer'?4:0);
});


const tokenMapKey=sha('alice.xah:token').toString('hex'),uriBaseStateKey=sha('_uri_base_v1').toString('hex');
test('configured metadata URI is emitted and canonical forward/reverse identity is stored',()=>{const s=start();assert.equal(Buffer.from(s.mint.json.URI,'hex').toString(),metadataBase+'alice.xah');assert.equal(s.values.get(tokenMapKey).toString('hex'),id.toString('hex'));assert.equal(s.values.get(Buffer.concat([Buffer.from('lof:'),id.subarray(0,28)]).toString('hex')).toString(),'alice.xah');});
test('missing URIBase rejects mint before writing pending or emitting',()=>{const s=chain(1,{recipient:buyer.toString('hex')});expectRollback(s,63);assert(!s.values.has(pkey));assert(!s.values.has(tokenMapKey));assert(s.all.every(x=>x.t.emitted.length===0));});
test('URIBase is set only by owner Invoke with opcode 16',()=>{const s=chain(16,{uri_base:metadataBase},{txType:99});ok(s);assert.equal(s.values.get(uriBaseStateKey).toString(),metadataBase);expectRollback(chain(16,{uri_base:metadataBase},{sender:buyer,txType:99}),40);expectRollback(chain(16,{uri_base:metadataBase}),1);});
for(const uri_base of ['http://example.com/','https://example.com/no-slash','https://example.com/?q=1','https://example.com/#f','https://user@example.com/','https://example.com/a/../','https://example.com/a%20b/','https://example.com/'+'x'.repeat(120)+'/'])test('URIBase rejects '+uri_base,()=>expectRollback(chain(16,{uri_base},{txType:99}),41));
for(const key of ['uri','URI','customURI','URIBase','uriBase'])for(const op of [1,2])test('operation '+op+' rejects caller URI field '+key,()=>{const values=new Map([[uriBaseStateKey,Buffer.from(metadataBase)]]),prices=Buffer.alloc(81);prices[0]=1;values.set(sha('_pricing_v1').toString('hex'),prices);const s=chain(op,{recipient:buyer.toString('hex'),[key]:'https://evil.example/a'},{values,sender:op===1?owner:buyer});expectRollback(s,64);assert(!values.has(tokenMapKey));});
test('changing base while pending cannot register same domain under a new ID',()=>{const s=start();ok(chain(16,{uri_base:'https://other.example/metadata/'},{values:s.values,txType:99}));expectRollback(chain(1,{recipient:buyer.toString('hex')},{values:s.values}),55);assert.equal(s.values.get(tokenMapKey).toString('hex'),id.toString('hex'));const mint=cb(s,s.mint),offer=mint.t.emitted[0];assert.equal(mint.r.text,'offer queued');assert.equal(cb(s,offer).r.text,'awaiting claim');const t=setup('claim',{values:s.values,fields:new Map([[327716,id],[524289,buyer]]),result:0,txType:47});assert.equal(t.invoke('hook',2).text,'claimed');assert(s.values.get(rootkey).subarray(0,20).equals(buyer));});
test('confirmed domain remains unique after URIBase change',()=>{const s=claimed();ok(chain(16,{uri_base:'https://other.example/metadata/'},{values:s.values,txType:99}));expectRollback(chain(1,{recipient:buyer.toString('hex')},{values:s.values}),31);});
test('failed mint refund releases forward map and canonical reverse reservation',()=>{const s=start(),failure=cb(s,s.mint,{result:101});assert.equal(failure.r.text,'refund queued');assert.equal(cb(s,failure.t.emitted[0]).r.text,'refunded');assert(!s.values.has(tokenMapKey));assert(!s.values.has(pkey));assert(!s.values.has(Buffer.concat([Buffer.from('lof:'),id.subarray(0,28)]).toString('hex')));ok(chain(1,{recipient:buyer.toString('hex')},{values:s.values}));});
test('failed offer refund retains live treasury token reservation until burn recovery',()=>{const s=start(),m=cb(s,s.mint),offer=m.t.emitted[0],f=cb(s,offer,{result:101});assert.equal(f.r.text,'refund queued');assert.equal(cb(s,f.t.emitted[0]).r.text,'refunded');assert(!s.values.has(pkey));assert(s.values.has(tokenMapKey));expectRollback(chain(1,{recipient:buyer.toString('hex')},{values:s.values}),31);const t=setup('burn',{values:s.values,fields:new Map([[327716,id],[524289,owner]]),txType:46,result:0});assert.equal(t.invoke('hook',2).text,'burned');assert(!s.values.has(tokenMapKey));});
test('burn removes forward ID mapping; reset retains it',()=>{const s=claimed();ok(chain(9,{},{values:s.values,sender:buyer,txType:99}));assert(s.values.has(tokenMapKey));const t=setup('burn',{values:s.values,fields:new Map([[327716,id],[524289,buyer]]),txType:46,result:0});assert.equal(t.invoke('hook',1).text,'burned');assert(!s.values.has(tokenMapKey));});
test('legacy transfer backfills domain-to-ID mapping without metadata lookup',()=>{const values=new Map(),oldId=sha(Buffer.concat([Buffer.from([0,85]),owner,Buffer.from('alice.xah')])),rv=Buffer.alloc(32);buyer.copy(rv);values.set(rootkey,rv);values.set(Buffer.concat([Buffer.from('lof:'),oldId.subarray(0,28)]).toString('hex'),Buffer.from('alice.xah'));const t=setup('claim',{values,fields:new Map([[327716,oldId],[524289,nextOwner]]),txType:47,result:0});assert.equal(t.invoke('hook',2).text,'transferred');assert.equal(values.get(tokenMapKey).toString('hex'),oldId.toString('hex'));});
test('forward map write failure prevents emission and registration success',()=>{const values=new Map([[uriBaseStateKey,Buffer.from(metadataBase)]]);const s=chain(1,{recipient:buyer.toString('hex')},{values,failWritePredicate:(n,k)=>k===tokenMapKey});expectRollback(s,20);assert(s.all.every(x=>x.t.emitted.length===0));});
test('maximum URIBase and maximum canonical name stay within one-byte VL and guards',()=>{const base='https://example.com/'+'x'.repeat(99)+'/',label='a'.repeat(57),tld='xahau123';assert.equal(base.length,120);const values=new Map([[uriBaseStateKey,Buffer.from(base)],[sha('_tld:'+tld).toString('hex'),Buffer.from([1])]]);const s=chain(1,{label,tld,recipient:buyer.toString('hex')},{values});ok(s);const mint=s.all[0].t.emitted[0],uri=Buffer.from(mint.json.URI,'hex').toString();assert.equal(uri.length,186);const expectedId=sha(Buffer.concat([Buffer.from([0,85]),owner,Buffer.from(uri)]));assert.equal(values.get(sha(label+'.'+tld+':token').toString('hex')).toString('hex'),expectedId.toString('hex'));const r=cb(s,mint);assert.equal(r.r.text,'offer queued');});


test('caller Payment flags cannot forge the internal minted lifecycle flag',()=>{const values=new Map([[uriBaseStateKey,Buffer.from(metadataBase)]]),amount=Buffer.alloc(8);amount.writeBigUInt64BE(0x400000000000000Cn);const fields=new Map([[524289,owner],[393217,amount],[131074,Buffer.from('80000000','hex')]]),r=chain(1,{recipient:buyer.toString('hex')},{values,fields});ok(r);assert.equal(values.get(pkey)[28],0);const mint=r.all[0].t.emitted[0],failure=cb({values},mint,{result:101});assert.equal(cb({values},failure.t.emitted[0]).r.text,'refunded');assert(!values.has(tokenMapKey));});


// Custom key names are recoverable from ledger state, including legacy upgrades.
test('custom slot stores full state key plus exact 40-byte name',()=>{const s=claimed(),name='z'.repeat(40);ok(setTextRecord(s,name));const v=s.values.get(slotKey(0));assert.equal(v.length,72);assert(v.subarray(0,32).equals(sha('alice.xah:text:'+name)));assert.equal(v.subarray(32).toString(),name);});
test('one-byte custom name is preserved',()=>{const s=claimed();ok(setTextRecord(s,'z'));assert.equal(s.values.get(slotKey(0)).subarray(32).toString(),'z');});
test('rewriting legacy hash-only slot adds its name without extra index slots',()=>{const s=claimed(),name='custom.legacy';ok(setTextRecord(s,name));s.values.set(slotKey(0),s.values.get(slotKey(0)).subarray(0,32));ok(setTextRecord(s,name,'updated'));assert.equal(s.values.get(slotKey(0)).subarray(32).toString(),name);assert.equal(s.values.get(sha('alice.xah:records').toString('hex'))[3],1);});
for(const kind of ['transfer','burn','reset','clear'])test(kind+' handles mixed legacy and named custom slots',()=>{const s=claimed();ok(setTextRecord(s,'custom.legacy'));ok(setTextRecord(s,'custom.named'));s.values.set(slotKey(0),s.values.get(slotKey(0)).subarray(0,32));if(kind==='clear'){ok(clearTextRecord(s,'custom.legacy'));ok(clearTextRecord(s,'custom.named'));}else if(kind==='reset')ok(chain(9,{},{sender:buyer,txType:99,values:s.values}));else{const t=setup(kind==='transfer'?'claim':'burn',{values:s.values,fields:new Map([[327716,id],[524289,kind==='transfer'?nextOwner:buyer]]),txType:kind==='transfer'?47:46,result:0});assert.equal(t.invoke('hook',kind==='transfer'?2:1).text,kind==='transfer'?'transferred':'burned');}assertTextGone(s,['custom.legacy','custom.named']);});
test('legacy name backfill failure rejects before record value update',()=>{const s=claimed();ok(setTextRecord(s,'custom.legacy','original'));s.values.set(slotKey(0),s.values.get(slotKey(0)).subarray(0,32));const r=chain(6,{key:'custom.legacy',value:'changed'},{sender:buyer,txType:99,values:s.values,failWritePredicate:(n,k)=>k===slotKey(0)});expectRollback(r,20);assert.equal(s.values.get(sha('alice.xah:text:custom.legacy').toString('hex')).toString(),'original');});


const recoverykey=Buffer.concat([Buffer.from('rcv:'),Buffer.from(rootkey,'hex').subarray(0,28)]).toString('hex');
function reconcile(s,nativeOwner=nextOwner,extra={}){const before=new Map([...s.values].map(([k,v])=>[k,Buffer.from(v)]));const r=chain(17,{token:id},{txType:99,values:s.values,nativeOwner,...extra});if(r.failed){s.values.clear();for(const [k,v]of before)s.values.set(k,v);}return r;}
function readyClaim(){const s=start(),m=cb(s,s.mint),offer=m.t.emitted[0];assert.equal(m.r.text,'offer queued');assert.equal(cb(s,offer).r.text,'awaiting claim');return s;}
function populated(){const s=transferSetup();for(const key of ['custom.one','custom.two','custom.three'])ok(setTextRecord(s,key));return s;}
for(const kind of ['claim','transfer','burn']){
 const make=kind==='claim'?readyClaim:populated;
 const target=kind==='claim'?buyer:nextOwner,part=kind==='burn'?'burn':'claim',tt=kind==='burn'?46:47;
 const sample=make(),base=setup(part,{values:sample.values,fields:new Map([[327716,id],[524289,target]]),txType:tt,result:0});assert.equal(base.invoke('hook',1).kind,'accept');
 const count=base.calls.filter(c=>c.api==='state_set').length;
 for(let at=1;at<=count;at++)test(kind+' resumes after weak state write failure '+at+'/'+count,()=>{
  const s=make(),t=setup(part,{values:s.values,fields:new Map([[327716,id],[524289,target]]),txType:tt,result:0,failWriteAt:at});
  assert.equal(t.invoke('hook',1).kind,'rollback'); // Deliberately retain partial weak writes.
  if(at>1){assert(s.values.has(recoverykey));const write=chain(6,{key:'description',value:'unsafe'},{txType:99,sender:buyer,values:s.values,nativeOwner:target});assert(write.failed);}
  const r=reconcile(s,kind==='burn'?null:target);if(r.failed)throw new Error(JSON.stringify({kind,at,map:s.values.get(tokenMapKey)?.toString('hex'),journal:s.values.get(recoverykey)?.toString('hex'),r:r.r}));ok(r);assert.equal(r.all.find(x=>x.k==='claim').r.text,'reconciled');assert(!s.values.has(recoverykey));
  assert(!s.values.has(pkey));for(const tag of ['mnt','ofr','rfd'])assert(!s.values.has(Buffer.concat([Buffer.from(tag+':'),id.subarray(0,28)]).toString('hex')));
  if(kind==='burn'){for(const k of [rootkey,tokenMapKey,primarykey,sha('alice.xah:records').toString('hex')])assert(!s.values.has(k));}
  else{assert(s.values.get(rootkey).subarray(0,20).equals(target));assert.equal(s.values.get(rootkey)[20],0);}
  if(kind!=='claim'){assertTextGone(s,['description','custom.one','custom.two','custom.three']);assert(!s.values.has(primarykey));assert(!s.values.has(sha('alice.xah:addr:144').toString('hex')));}
  const before=JSON.stringify([...s.values]);ok(reconcile(s,kind==='burn'?null:target));assert.equal(JSON.stringify([...s.values]),before);
 });
}
test('reconciliation rejects wrong domain and substituted token ID',()=>{for(const data of [{label:'other',token:id},{token:Buffer.alloc(32,0x55)}]){const s=populated(),before=JSON.stringify([...s.values]);const r=chain(17,data,{txType:99,values:s.values,nativeOwner:nextOwner});assert.equal(r.r.kind,'rollback');assert.equal(JSON.stringify([...s.values]),before);}});
test('reconciliation rejects foreign native issuer',()=>{const s=populated();expectRollback(reconcile(s,nextOwner,{nativeIssuer:Buffer.alloc(20,0x99)}),20);});
test('reconciliation cannot promote a treasury token before claim',()=>{const s=readyClaim();expectRollback(reconcile(s,owner),20);assert(!s.values.has(rootkey));assert(s.values.has(pkey));});
test('reconciliation cannot discard an unclaimed registration refund obligation',()=>{const s=readyClaim();expectRollback(reconcile(s,null),55);assert(s.values.has(pkey));});
test('failed strong recovery preserves journal and can be retried',()=>{const s=populated(),t=setup('burn',{values:s.values,fields:new Map([[327716,id],[524289,buyer]]),txType:46,result:0,failWriteAt:4});assert.equal(t.invoke('hook',1).kind,'rollback');const before=JSON.stringify([...s.values]);expectRollback(reconcile(s,null,{failWriteAt:2}),20);assert.equal(JSON.stringify([...s.values]),before);ok(reconcile(s,null));});

test('corrupt custom slot is rejected before a resumable journal can be created',()=>{const s=populated();s.values.delete(slotKey(0));const t=setup('claim',{values:s.values,fields:new Map([[327716,id],[524289,nextOwner]]),txType:47,result:0});assert.equal(t.invoke('hook',1).kind,'rollback');assert(!s.values.has(recoverykey));expectRollback(reconcile(s,nextOwner),20);});
for(const kind of ['transfer','burn'])test(kind+' maximum-length domain and 15 addresses/custom texts resumes safely',()=>{
 const label='a'.repeat(57),tld='abcdefgh',name=label+'.'+tld,rk=sha(name+':root').toString('hex'),tid=sha(Buffer.concat([Buffer.from([0,85]),owner,Buffer.from(name)])),values=new Map(),rv=Buffer.alloc(32);buyer.copy(rv);values.set(rk,rv);values.set(sha(name+':token').toString('hex'),tid);for(const tag of ['lof:','uri:'])values.set(Buffer.concat([Buffer.from(tag),tid.subarray(0,28)]).toString('hex'),Buffer.from(name));
 for(let i=0;i<15;i++){const ct=Buffer.alloc(4);ct.writeUInt32BE(i*1000);ok(chain(4,{label,tld,coinType:ct,addr:'ab'.repeat(128)},{txType:99,sender:buyer,values}));ok(chain(6,{label,tld,key:'custom.'+i,value:'v'},{txType:99,sender:buyer,values}));}
 const t=setup(kind==='burn'?'burn':'claim',{values,fields:new Map([[327716,tid],[524289,nextOwner]]),txType:kind==='burn'?46:47,result:0,failWriteAt:20});assert.equal(t.invoke('hook',1).kind,'rollback');ok(chain(17,{label,tld,token:tid},{txType:99,values,nativeOwner:kind==='burn'?null:nextOwner}));assert(!values.has(sha(name+':records').toString('hex')));for(let i=0;i<15;i++){assert(!values.has(sha(name+':addr:'+i*1000).toString('hex')));assert(!values.has(sha(name+':text:custom.'+i).toString('hex')));}
});

test('treasury recipient cannot manufacture a claim before native custody changes',()=>{const s=readyClaim();owner.copy(s.values.get(pkey),0);expectRollback(reconcile(s,owner),20);assert(!s.values.has(rootkey));});
test('journal write failure can recover the latest native owner after another transfer',()=>{const s=readyClaim(),t=setup('claim',{values:s.values,fields:new Map([[327716,id],[524289,buyer]]),txType:47,result:0,failWriteAt:1});assert.equal(t.invoke('hook',1).kind,'rollback');assert(!s.values.has(recoverykey));ok(reconcile(s,nextOwner));assert(s.values.get(rootkey).subarray(0,20).equals(nextOwner));assert(!s.values.has(pkey));});
test('claimed token burned during interrupted initial finalization can settle without a false refund',()=>{const s=readyClaim(),t=setup('claim',{values:s.values,fields:new Map([[327716,id],[524289,buyer]]),txType:47,result:0,failWriteAt:2});assert.equal(t.invoke('hook',1).kind,'rollback');assert(s.values.has(recoverykey));assert(s.values.has(pkey));ok(reconcile(s,null));assert(!s.values.has(rootkey));assert(!s.values.has(pkey));assert(!s.values.has(recoverykey));});

test('native slot error cannot be mistaken for token absence',()=>{const s=populated(),before=JSON.stringify([...s.values]);expectRollback(reconcile(s,nextOwner,{nativeReadError:-9}),20);assert.equal(JSON.stringify([...s.values]),before);});
test('recovery leaves the old owners newer primary domain intact',()=>{const s=populated(),t=setup('claim',{values:s.values,fields:new Map([[327716,id],[524289,nextOwner]]),txType:47,result:0,failWriteAt:2});assert.equal(t.invoke('hook',1).kind,'rollback');ok(primary(s,Buffer.from([1]),{label:'beta'}));ok(reconcile(s,nextOwner));assertPrimary(s,betakey);});
test('recovery uses current native owner after a second transfer during partial cleanup',()=>{const s=populated(),t=setup('claim',{values:s.values,fields:new Map([[327716,id],[524289,nextOwner]]),txType:47,result:0,failWriteAt:4});assert.equal(t.invoke('hook',1).kind,'rollback');const latest=Buffer.alloc(20,0x44);ok(reconcile(s,latest));assert(s.values.get(rootkey).subarray(0,20).equals(latest));});
test('corrupt recovery journal fails closed',()=>{const s=populated(),t=setup('burn',{values:s.values,fields:new Map([[327716,id],[524289,buyer]]),txType:46,result:0,failWriteAt:2});assert.equal(t.invoke('hook',1).kind,'rollback');s.values.get(recoverykey)[1]=2;const before=JSON.stringify([...s.values]);expectRollback(reconcile(s,null),20);assert.equal(JSON.stringify([...s.values]),before);});
// Burn authorization must execute before native application, not in weak cleanup.
function strongBurn(s,sender,nativeOwner,extra={}){
 const before=JSON.stringify([...s.values]),t=setup('burn',{values:s.values,fields:new Map([[327716,id],[524289,sender]]),txType:46,nativeOwner,...extra});
 const r=t.invoke('hook',0);
 assert.equal(JSON.stringify([...s.values]),before,'strong burn must not change protocol state');
 return {t,r};
}
test('issuer cannot burn a token held by a domain owner',()=>{
 const s=claimed(),{t,r}=strongBurn(s,owner,buyer);
 assert.equal(r.kind,'rollback');assert.equal(r.code,12);assert.equal(r.text,'only token owner may burn');
 assert(!t.calls.some(c=>c.api==='hook_again'));
});
test('issuer cannot use stale root ownership to burn a transferred native token',()=>{
 const s=claimed();owner.copy(s.values.get(rootkey));
 assert.equal(strongBurn(s,owner,nextOwner).r.code,12);
});
test('third party cannot burn a domain even when root names that third party',()=>{
 const s=claimed();nextOwner.copy(s.values.get(rootkey));
 assert.equal(strongBurn(s,nextOwner,buyer).r.code,12);
});
test('native owner may burn even while root is awaiting transfer reconciliation',()=>{
 const s=claimed(),{t,r}=strongBurn(s,nextOwner,nextOwner);
 assert.equal(r.kind,'accept');assert.equal(r.text,'await result');
 assert.equal(t.calls.filter(c=>c.api==='hook_again').length,1);
});
test('treasury may burn its own unclaimed token for registration recovery',()=>{
 const s=start(),{r}=strongBurn(s,owner,owner);
 assert.equal(r.kind,'accept');assert.equal(r.text,'await result');
});
test('issuer cannot burn a claimed native token even if root is missing',()=>{
 const s=claimed();s.values.delete(rootkey);
 assert.equal(strongBurn(s,owner,buyer).r.code,12);
});
for(const nativeReadError of [-5,-9])test('strong burn fails closed on native slot error '+nativeReadError,()=>{
 const {t,r}=strongBurn(claimed(),owner,buyer,{nativeReadError});
 assert.equal(r.kind,'rollback');assert.equal(r.code,20);assert(!t.calls.some(c=>c.api==='hook_again'));
});
for(const missing of [327716,524289])test('strong burn rejects missing native transaction field '+missing,()=>{
 const fields=new Map([[327716,id],[524289,owner]]);fields.delete(missing);
 const {r}=strongBurn(claimed(),owner,buyer,{fields});assert.equal(r.kind,'rollback');assert.equal(r.code,3);
});
test('weak owner burn cleanup does not require an already deleted token slot',()=>{
 const s=claimed(),t=setup('burn',{values:s.values,fields:new Map([[327716,id],[524289,buyer]]),txType:46,nativeReadError:-5,result:0});
 assert.equal(t.invoke('hook',1).text,'burned');assert(!s.values.has(rootkey));
});

test('an offer failure queues only one refund across repeated callback delivery',()=>{
    const s=start(),mint=cb(s,s.mint),offer=mint.t.emitted[0];
    const failed=cb(s,offer,{result:101});
    assert.equal(failed.r.text,'refund queued');
    assert.equal(failed.t.emitted.length,1);
    assert.equal(failed.t.emitted[0].json.TransactionType,'Payment');
    const before=new Map(s.values);
    const repeat=cb(s,offer,{result:101});
    assert.equal(repeat.r.text,'refund pending');
    assert.equal(repeat.t.emitted.length,0);
    assert.deepEqual(s.values,before);
    assert.equal(cb(s,failed.t.emitted[0]).r.text,'refunded');
    const after=cb(s,offer,{result:101});
    assert.equal(after.t.emitted.length,0);
    assert(!s.values.has(pkey));
});

test('an unrelated offer callback cannot change the tracked purchase or emit a payment',()=>{
    const s=start(),offer=cb(s,s.mint).t.emitted[0];
    const before=new Map(s.values);
    const unrelated={...offer,hash:Buffer.alloc(32,0xee)};
    for(const result of [0,101]){
        const response=cb(s,unrelated,{result});
        assert.equal(response.r.text,'uncorrelated callback');
        assert.equal(response.t.emitted.length,0);
        assert.deepEqual(s.values,before);
    }
});

test('repeated mint and offer callbacks cannot create a second offer or payment',()=>{
    const s=start(),mint=cb(s,s.mint),offer=mint.t.emitted[0];
    assert.equal(offer.json.TransactionType,'URITokenCreateSellOffer');
    assert.equal(mint.t.emitted.length,1);
    const repeatMint=cb(s,s.mint);
    assert.equal(repeatMint.r.text,'offer already queued');
    assert.equal(repeatMint.t.emitted.length,0);
    const before=new Map(s.values);
    for(let i=0;i<2;i++){
        const response=cb(s,offer);
        assert.equal(response.r.text,'awaiting claim');
        assert.equal(response.t.emitted.length,0);
        assert.deepEqual(s.values,before);
    }
});

function referralOffer(purchaseByte, walletLock) {
    const s=start(),offer=cb(s,s.mint).t.emitted[0], purchase=Buffer.alloc(32,purchaseByte);
    const key=(tag,value)=>Buffer.concat([Buffer.from(tag+':'),value.subarray(0,28)]).toString('hex');
    const row=Buffer.alloc(71);
    row[0]=1; Buffer.alloc(20,0x33).copy(row,1); owner.copy(row,21); buyer.copy(row,41);
    row.writeUInt16BE(500,61);row.writeBigUInt64BE(1000000n,63);
    const lockKey=Buffer.concat([Buffer.from('rfw:'),buyer,Buffer.alloc(8)]).toString('hex');
    s.values.set(key('rbl',id),Buffer.concat([purchase,s.mint.hash]));
    s.values.set(key('ref',purchase),row);
    const budgetKey=sha("_referral_budget_v1").toString("hex"), budget=Buffer.alloc(8);
    budget.writeBigUInt64BE(100000n);
    s.values.set(budgetKey,budget);
    if(walletLock)s.values.set(lockKey,walletLock);
    return {s,offer,purchase,lockKey,budgetKey,payoutKey:key('rpy',purchase)};
}
test('a correlated offer pays only once even when the callback repeats or a second purchase uses the same wallet',()=>{
    const first=referralOffer(0xa1),r=cb(first.s,first.offer),[payout]=r.t.emitted;
    assert.equal(r.t.emitted.length,1);
    assert.equal(payout.json.InvoiceID,first.purchase.toString('hex').toUpperCase());
    assert.equal(payout.json.Destination,addr.encodeAccountID(Buffer.alloc(20,0x33)));
    assert.equal(payout.json.Amount,'50000');
    assert.deepEqual(first.s.values.get(first.payoutKey),payout.hash);
    assert.equal(first.s.values.get(first.budgetKey).readBigUInt64BE(),0n);
    assert.equal(cb(first.s,first.offer).t.emitted.length,0);
    const second=referralOffer(0xa2,first.s.values.get(first.lockKey));
    assert.equal(cb(second.s,second.offer).t.emitted.length,0);
    assert(!second.s.values.has(second.payoutKey));
});
test('failed offer with a referral emits a refund and no commission',()=>{
    const f=referralOffer(0xa3),r=cb(f.s,f.offer,{result:101});
    assert.equal(r.t.emitted.length,1);
    assert.equal(r.t.emitted[0].json.InvoiceID,id.toString('hex').toUpperCase());
    assert(!f.s.values.has(f.lockKey));
    assert(!f.s.values.has(f.payoutKey));
});
test('failed payout emission reserves the wallet for operator handling and never retries automatically',()=>{
    const f=referralOffer(0xa4);
    assert.equal(cb(f.s,f.offer,{failEmit:true}).t.emitted.length,0);
    assert.deepEqual(f.s.values.get(f.lockKey),f.purchase);
    assert(!f.s.values.has(f.payoutKey));
    assert.equal(cb(f.s,f.offer).t.emitted.length,0);
});

test('referral budget must cover principal and fee allowance before a payout attempt',()=>{
    const f=referralOffer(0xa5);
    f.s.values.get(f.budgetKey).writeBigUInt64BE(99999n);
    const outcome=cb(f.s,f.offer);
    assert.equal(outcome.r.text,'awaiting claim');
    assert.equal(outcome.t.emitted.length,0);
    assert.equal(f.s.values.get(f.budgetKey).readBigUInt64BE(),99999n);
    assert(!f.s.values.has(f.lockKey));
    assert(!f.s.values.has(f.payoutKey));
});

test('a high payout emission fee cannot bypass the dedicated fee cap',()=>{
    const f=referralOffer(0xa6);
    const result=cb(f.s,f.offer,{emissionFeeDrops:50001});
    assert.equal(result.r.text,'awaiting claim');
    assert.equal(result.t.emitted.length,0);
    assert.equal(f.s.values.get(f.budgetKey).readBigUInt64BE(),0n);
    assert.deepEqual(f.s.values.get(f.lockKey),f.purchase);
    assert(!f.s.values.has(f.payoutKey));
});

test('an offer failure refunds a delegated purchase to its payer and clears the payer record',()=>{
    const payer=Buffer.alloc(20,0x44),prices=Buffer.alloc(81);
    prices[0]=1;
    for(let i=0;i<10;i++)prices.writeBigUInt64BE(1000000n,1+i*8);
    const values=new Map([[baseKey(sha),Buffer.from(metadataBase)],[sha('_pricing_v1').toString('hex'),prices]]);
    const s=chain(2,{recipient:buyer.toString('hex')},{values,sender:payer,drops:1000000});
    ok(s);
    const payerKey=Buffer.concat([Buffer.from('pyr:'),id.subarray(0,28)]).toString('hex');
    assert.deepEqual(values.get(payerKey),payer);
    const mint=s.all[0].t.emitted[0],offer=cb(s,mint).t.emitted[0];
    const failed=cb(s,offer,{result:101}),[refund]=failed.t.emitted;
    assert.equal(failed.r.text,'refund queued');
    assert.equal(refund.json.Destination,addr.encodeAccountID(payer));
    assert.equal(refund.json.Amount,'1000000');
    assert.equal(cb(s,refund).r.text,'refunded');
    assert(!values.has(payerKey));
});

fs.writeFileSync(root+'/test-results.json',JSON.stringify(results,null,2)+'\n');console.log(JSON.stringify(results,null,2));if(results.some(x=>!x.pass))process.exitCode=1;
