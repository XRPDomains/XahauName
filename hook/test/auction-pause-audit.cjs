// Run against the rebuilt candidate directory, without signing or ledger writes.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {setup}=require('./runtime.cjs'),exposeMemory=require('./memory-export.cjs');
const dir=process.argv[2];assert(dir,'Pass the rebuilt WASM directory');
const moduleFor=name=>new WebAssembly.Module(exposeMemory(fs.readFileSync(path.join(dir,name+'.wasm'))));
const admin=moduleFor('admin'),issuance=moduleFor('issuance');
const digest=b=>crypto.createHash('sha512').update(b).digest('hex').slice(0,64);
const paused=digest('_paused'),account=Buffer.alloc(20,0x11),winner=Buffer.alloc(20,0x22);
const round=Buffer.alloc(32,0x44),award=Buffer.alloc(90);award[0]=1;award[1]=1;winner.copy(award,38);round.copy(award,58);
const session=digest(Buffer.concat([Buffer.from('xnauc'),Buffer.from([1]),Buffer.from('unit')]));
const values=()=>new Map([[session,award],[digest('_uri_base_v1'),Buffer.from('https://example.test/')]]);
const mint={module:issuance,fields:new Map([[524289,winner]]),params:new Map([['xn_auction',Buffer.from([4])],['label',Buffer.from('unit')],['round',round]])};
function control(op,sender=account){return {module:admin,fields:new Map([[524289,sender]]),params:new Map([['xn_v',Buffer.from([2])],['op',Buffer.from([op])]])};}
function check(opts,state,kind,text){
 const before=new Map(state);
 const host=setup({...opts,txType:99,values:state,enforceGuards:true});
 const result=host.invoke('hook',0);
 assert.equal(result.kind,kind,JSON.stringify(result));assert.equal(result.text,text);
 if(kind==='rollback'){assert.deepEqual(state,before);assert.equal(host.emitted.length,0);}
 return host;
}
const state=values();
check(control(13),state,'accept','pause toggled');assert.deepEqual(state.get(paused),Buffer.from([1]));
check(mint,state,'rollback','paused');
check(control(14),state,'accept','pause toggled');assert(!state.has(paused));
for(const bad of [Buffer.alloc(0),Buffer.from([0]),Buffer.from([2]),Buffer.from([1,1])]){
 const invalid=values();invalid.set(paused,bad);check(mint,invalid,'rollback','pause state');
}
check({...mint,failStateReadKey:paused},values(),'rollback','pause state');
for(const hookAccountResult of [-3,19]){
 check({...control(13),hookAccountResult},values(),'rollback','hook account read');
 check({...mint,hookAccountResult},values(),'rollback','issuer read');
}
check(control(13,winner),values(),'rollback','not admin');
const accepted=check(mint,state,'accept','minting');assert.equal(accepted.emitted.length,1);
console.log('PASS: admin pause/resume, malformed and unreadable pause state, owner and issuer reads, winner mint after resume');
