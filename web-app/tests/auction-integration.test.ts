import test from 'node:test';
import assert from 'node:assert/strict';
import {AuctionModule,physicalOrder,encodeAuctionPolicy,decodeAuctionPolicy} from '../../packages/sdk/src/auction';
import {TESTNET} from '../../packages/sdk/src/deployments';
import {AUCTION_TESTNET} from '../../packages/sdk/src/auction-testnet';
import {parseRoute,routeHash} from '../src/navigation';
import type {ClientContext} from '../../packages/sdk/src/context';

const draft={lengthMask:5,opensAt:'100',closesAt:'300',openingDrops:['1','2','3','4'],incrementDrops:'10',incrementBps:200,duration:30,extensionWindow:3,maxExtension:9};
test('both deployment layouts select the physical fifth slot',()=>{
 assert.equal(physicalOrder(TESTNET.hookHashes)?.[4],'clear-text');
 assert.equal(physicalOrder(AUCTION_TESTNET.hookHashes)?.[4],'auction');
 assert.throws(()=>physicalOrder({...AUCTION_TESTNET.hookHashes,auction:TESTNET.hookHashes!.issuance,issuance:TESTNET.hookHashes!.issuance}));
 assert.deepEqual(parseRoute(routeHash({view:'admin'})),{view:'admin'});
});
test('policy codec preserves exact drops, decodes v1 and rejects malformed settings',()=>{
 const policy={...draft,openingDrops:['9007199254740993','2','3','4']};
 const raw=encodeAuctionPolicy(policy);assert.equal(raw.length,68);
 assert.deepEqual(decodeAuctionPolicy(raw),policy);
 raw[0]=1;raw[1]=1;assert.equal(decodeAuctionPolicy(raw).lengthMask,15);
 assert.throws(()=>encodeAuctionPolicy({...draft,extensionWindow:61}));
 assert.throws(()=>encodeAuctionPolicy({...draft,incrementDrops:'0'}));
});
test('auction writes use the auction marker and distinguish first bids from subsequent bids',async()=>{
 const sent:any[]=[];
 const ctx={treasury:TESTNET.treasury,signerAddress:()=>AUCTION_TESTNET.treasury,submit:async(tx:unknown,receipt:unknown)=>sent.push({tx,receipt})} as unknown as ClientContext;
 const a=new AuctionModule(ctx,true);
 await a.bid('abc.xah',5n);await a.bid('abc.xah',6n,'AB'.repeat(32));
 assert.equal(sent[0].tx.Amount,'5');assert.equal(sent[0].tx.Destination,TESTNET.treasury);
 const params=(i:number)=>Object.fromEntries(sent[i].tx.HookParameters.map(({HookParameter:h}:any)=>[Buffer.from(h.HookParameterName,'hex').toString(),h.HookParameterValue]));
 assert.deepEqual(params(0),{xn_auction:'02',label:'616263'});assert.equal(params(1).round,'AB'.repeat(32));
 assert.equal(sent[0].receipt.handler,'auction');assert.throws(()=>a.configure(draft));assert.throws(()=>new AuctionModule(ctx,false).bid('abc.xah',5n));
});
import {XahauNameClient} from '../../packages/sdk/src/index';
test('clearText requires the correct physical acknowledgement on each installation',async()=>{
 for(const [cfg,handler] of [[TESTNET,'clear-text'],[AUCTION_TESTNET,'set-text']] as const){
  let hash=cfg.hookHashes![handler]!;
  const client=new XahauNameClient({...cfg,signer:{address:TESTNET.treasury,signAndSubmit:async()=>({
   txHash:'BC'.repeat(32),engineResult:'tesSUCCESS',validated:true,meta:{HookExecutions:[{HookExecution:{
    HookAccount:cfg.treasury,HookHash:hash,HookResult:3,HookReturnCode:'0',HookReturnString:Buffer.from('text cleared').toString('hex')
   }}]}
  })}});
  client.rawClient.isConnected=()=>true;client.rawClient.networkID=21338;
  const clear=()=>client.resolver.clearText({label:'old',tld:'xah',key:'url'});
  assert.equal((await clear()).hookReturnString,'text cleared');hash=cfg.hookHashes!.profile!;
  await assert.rejects(clear,/acknowledgement missing/);
 }
});
