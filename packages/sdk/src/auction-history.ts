import type {ClientContext} from './context';

export interface AuctionBid {domain:string; round:string; hash:string; bidder:string; drops:string; ledger:number}
export interface AuctionHistoryCursor {max:number; marker:unknown}
export async function auctionBidPage(ctx:ClientContext,hookHash:string|readonly string[],cursor?:AuctionHistoryCursor){
 const r=await ctx.request({command:'account_tx',account:ctx.treasury,ledger_index_min:-1,ledger_index_max:cursor?.max??-1,
  forward:false,binary:false,limit:200,...(cursor?{marker:cursor.marker}:{})});
 if(r.account!==ctx.treasury||!Array.isArray(r.transactions)||!Number.isSafeInteger(r.ledger_index_max))throw new Error('Invalid registry history');
 const bids:AuctionBid[]=[];
 for(const row of r.transactions){
  const tx=row.tx_json??row.tx,meta=row.meta,hash=row.hash??tx?.hash;
  if(row.validated!==true||tx?.TransactionType!=='Payment'||tx.Destination!==ctx.treasury||meta?.TransactionResult!=='tesSUCCESS')continue;
  const accepted=meta.HookExecutions?.some((entry:any)=>{
   const h=entry.HookExecution;
   return h?.HookAccount===ctx.treasury&&(typeof hookHash==='string'?h.HookHash===hookHash:hookHash.includes(h.HookHash))&&h.HookResult===3&&/^0+$/.test(h.HookReturnCode)&&Buffer.from(h.HookReturnString??'','hex').toString().replace(/\0+$/,'')==='auction bid accepted';
  });
  if(!accepted)continue;
  const p=new Map<string,string>((tx.HookParameters??[]).map((v:any)=>[Buffer.from(v.HookParameter.HookParameterName,'hex').toString(),v.HookParameter.HookParameterValue]));
  const label=Buffer.from(p.get('label')??'','hex').toString().toLowerCase(),round=p.get('round')??hash;
  if(p.get('xn_auction')!=='02'||!/^([a-z0-9]|[a-z0-9][a-z0-9-]{0,2}[a-z0-9])$/.test(label)||!(/^[A-F0-9]{64}$/i.test(hash)&&/^[A-F0-9]{64}$/i.test(round)))continue;
  const drops=tx.Amount??tx.DeliverMax;
  if(typeof drops!=='string'||!/^\d+$/.test(drops))continue;
  bids.push({domain:label+'.xah',round,hash,bidder:tx.Account,drops,ledger:row.ledger_index??tx.ledger_index});
 }
 return {bids,minLedger:Number(r.ledger_index_min),next:r.marker?{max:r.ledger_index_max as number,marker:r.marker}:null};
}
