const assert=require('node:assert/strict');
const fs=require('node:fs');
const {setup}=require('./runtime.cjs');
const exposeMemory=require('./memory-export.cjs');
const {encodeAuctionPolicy,encodeAuctionWindows}=require('../../packages/sdk/dist');
const auction=new WebAssembly.Module(exposeMemory(fs.readFileSync(process.argv[2])));
const issuer=Buffer.alloc(20,17),alice=Buffer.alloc(20,34),bob=Buffer.alloc(20,51),round=Buffer.alloc(32,68);
const p={lengthMask:12,opensAt:'100',closesAt:'300',openingDrops:['5','5','5','5'],incrementDrops:'1',incrementBps:0,duration:100,extensionWindow:0,maxExtension:0,
 windows:[{opensAt:'0',closesAt:'0'},{opensAt:'0',closesAt:'0'},{opensAt:'220',closesAt:'300'},{opensAt:'100',closesAt:'180'}]};
function call(state,options){
 const values=new Map(state),host=setup({module:auction,values,enforceGuards:true,...options});
 const result=host.invoke('hook',0);
 if(result.kind==='accept'){state.clear();for(const [k,v] of values)state.set(k,v);}
 return result;
}
function config(state,windows,sender=issuer){
 const params=new Map([['xn_auction',Buffer.from([1])],['auction_config',encodeAuctionPolicy(p)]]);
 if(windows)params.set('auction_windows',windows);
 return call(state,{txType:99,fields:new Map([[524289,sender]]),params});
}
function bid(state,name,time,existing=false){
 const amount=Buffer.alloc(8);amount.writeBigUInt64BE((1n<<62n)+(existing?6n:5n));
 const params=new Map([['xn_auction',Buffer.from([2])],['label',Buffer.from(name)]]);
 if(existing)params.set('round',round);
 return call(state,{ledgerTime:time,txType:0,txid:round,params,fields:new Map([[524289,existing?bob:alice],[524291,issuer],[393217,amount]])});
}
const state=new Map(),windows=encodeAuctionWindows(p);
assert.equal(config(state,null).kind,'accept');
assert.equal(bid(new Map(state),'abc',150).text,'auction bid accepted');
assert.equal(config(state,windows,bob).kind,'rollback');
assert.equal(config(state,windows).text,'auction config set');
assert.equal(config(state,null).kind,'rollback');
assert.equal(config(state,Buffer.alloc(32)).kind,'rollback');
for(const [name,time,allowed] of [['a',150,false],['ab',250,false],['abcd',99,false],['abcd',100,true],['abcd',179,true],['abcd',180,false],['abc',180,false],['abc',219,false],['abc',220,true],['abc',299,true],['abc',300,false]]){
 const r=bid(new Map(state),name,time);assert.equal(r.kind,allowed?'accept':'rollback',name+' @ '+time+': '+JSON.stringify(r));
}
assert.equal(bid(state,'abcd',170).kind,'accept');
assert.equal(bid(state,'abcd',190,true).text,'auction bid accepted');
console.log('PASS: legacy policy, treasury authorization, atomic schedule update, closed lengths, opening and closing boundaries, gap, existing round bidding');
