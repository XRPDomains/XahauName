import type {AuctionBid,AuctionHistoryCursor,XahauNameClient} from '@xahauname/sdk';
import {routeHash} from './navigation';
import {xah,formatCountdown,XAHAU_EPOCH} from './auction';
import {escapeHTML as esc} from './views';

type LiveRound={domain:string;leadingDrops:string;leader:string;endsMs:number;bids:number};
const shortAddress=(s:string)=>s.length>16?s.slice(0,6)+'…'+s.slice(-6):s;
const skeletonRows=(n:number)=>Array.from({length:n},()=>'<div class="live-round is-skeleton"><span class="skeleton skel-line" style="width:38%"></span><span class="skeleton skel-line" style="width:24%"></span></div>').join('');

/** Live rounds, recently bid names and per-round bid history, read from validated registry history. */
export function mountAuctionDirectory(client:XahauNameClient,ready:()=>Promise<void>,opts:{account:()=>string|null|undefined;explorer:(hash:string)=>string}){
 const node=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T;
 const section=node('auction-directory'),list=node('live-rounds'),status=node('directory-status'),more=node<HTMLButtonElement>('directory-more');
 const history=node('auction-history'),rows=node('round-bids'),count=node('round-bid-count'),copy=node<HTMLButtonElement>('copy-auction-link');
 const bids=new Map<string,AuctionBid>();
 let cursor:AuctionHistoryCursor|null=null,started=false,loading=false,selected='',roundId='',oldest=0,live:LiveRound[]=[],ticker:number|undefined;

 function shareURL(domain:string){const url=new URL(location.href);url.hash=routeHash({view:'auction',name:domain});return url.toString();}
 function tick(){for(const el of Array.from(list.querySelectorAll<HTMLElement>('[data-countdown]'))){const left=Number(el.dataset.countdown)-Date.now();el.textContent=left>0?formatCountdown(left):'Ending…';el.closest('.live-round')?.classList.toggle('is-ending',left>0&&left<15*60000);}}
 function paintLive(){
  const me=opts.account();
  if(!live.length){list.innerHTML=started?'<p class="directory-empty">No live rounds right now. Look up a short name to open one.</p>':'';}
  else list.innerHTML=live.map(r=>`<a class="live-round${r.domain===selected?' is-selected':''}" href="${routeHash({view:'auction',name:r.domain})}"${r.domain===selected?' aria-current="true"':''}>
    <span class="live-round-name">${esc(r.domain.slice(0,-4))}<span>.xah</span></span>
    <span class="live-round-bid">${esc(xah(r.leadingDrops))}${me&&r.leader===me?'<span class="you-tag">You</span>':''}</span>
    <span class="live-round-meta">${r.bids} bid${r.bids===1?'':'s'}</span>
    <span class="live-round-clock" data-countdown="${r.endsMs}"></span></a>`).join('');
  tick();
 }
 function paintRecent(){
  const recent=node('recent-rounds'),names=[...new Set(Array.from(bids.values()).sort((a,b)=>b.ledger-a.ledger).map(b=>b.domain))].filter(d=>!live.some(r=>r.domain===d)).slice(0,12);
  recent.innerHTML=names.map(d=>`<a class="chip" href="${routeHash({view:'auction',name:d})}">${esc(d)}</a>`).join('');
  node('recent-round-summary').hidden=!names.length;
 }
 function showHistory(domain:string,id?:string){
  selected=domain;roundId=id??'';history.hidden=!domain;paintLive();
  if(!domain)return;
  const me=opts.account(),found=Array.from(bids.values()).filter(b=>b.domain===domain&&b.round===roundId).sort((a,b)=>b.ledger-a.ledger||(BigInt(b.drops)>BigInt(a.drops)?1:-1));
  count.textContent=found.length?String(found.length):'';count.hidden=!found.length;
  if(!roundId){rows.innerHTML='<p class="directory-empty">No bids on this name yet.</p>';return;}
  if(!found.length){rows.innerHTML=`<p class="directory-empty">${loading||!started?'Reading bids from the ledger…':cursor?'No bids in the loaded history yet. Load older bids to look further back.':'No bids found for this round.'}</p>`;return;}
  rows.innerHTML=`<ol class="bid-list">${found.map((b,i)=>`<li class="bid-row${i===0?' is-top':''}">
   <span class="bid-amount">${esc(xah(b.drops))}</span>
   <span class="bid-who">${me&&b.bidder===me?'<span class="you-tag">You</span>':`<span class="mono">${esc(shortAddress(b.bidder))}</span>`}${i===0?'<span class="auction-badge" data-tone="live">Highest</span>':''}</span>
   <a class="bid-ledger" href="${esc(opts.explorer(b.hash))}" target="_blank" rel="noopener noreferrer" aria-label="View bid transaction in ledger ${b.ledger}">#${b.ledger.toLocaleString('en-US')} <span aria-hidden="true">↗</span></a></li>`).join('')}</ol>`;
 }
 copy.onclick=async()=>{
  if(!selected)return;const label=copy.textContent;
  try{const url=shareURL(selected);if(navigator.share&&matchMedia('(pointer:coarse)').matches){await navigator.share({title:selected+' auction',url});return;}await navigator.clipboard.writeText(url);copy.textContent='Link copied';}
  catch{copy.textContent='Copy failed';}
  window.setTimeout(()=>{copy.textContent=label;},1600);
 };
 async function load(reset=false){
  if(loading||!client.auction.supported)return;
  loading=true;more.disabled=true;status.textContent='';
  if(!started)list.innerHTML=skeletonRows(3);
  try{
   await ready();
   if(reset||!started||cursor){
    const page=await client.auction.bidHistory(reset?undefined:cursor??undefined);
    if(reset)bids.clear();
    for(const b of page.bids)bids.set(b.hash,b);
    cursor=page.next;oldest=page.minLedger;started=true;
   }
   const hash=await client.getLedgerHash(),now=await client.auction.ledgerTime(hash),skew=Date.now()-(Number(now)+XAHAU_EPOCH)*1000;
   const domains=[...new Set(Array.from(bids.values(),b=>b.domain))];
   const rounds=await Promise.all(domains.map(d=>client.auction.inspect(d,{ledgerHash:hash}).then(s=>[d,s.round] as const).catch(()=>[d,null] as const)));
   live=rounds.filter(([,r])=>r&&r.phase===0&&now<BigInt(r.endsAt)).map(([domain,r])=>({domain,leadingDrops:r!.leadingDrops,leader:r!.leader,endsMs:(Number(r!.endsAt)+XAHAU_EPOCH)*1000+skew,bids:Array.from(bids.values()).filter(b=>b.domain===domain&&b.round===r!.id).length})).sort((a,b)=>a.endsMs-b.endsMs);
   node('live-count').textContent=live.length?String(live.length):'';node('live-count').hidden=!live.length;
   paintLive();paintRecent();
   status.textContent=cursor?'Showing recent registry history.':`Checked all history since ledger ${oldest.toLocaleString('en-US')}.`;
   more.textContent=cursor?'Load older bids':'Refresh';
   showHistory(selected,roundId);
  }catch{if(!live.length)list.innerHTML='';status.textContent='Couldn’t read auction history. Try again.';more.textContent='Retry';}
  finally{loading=false;more.disabled=false;}
 }
 section.hidden=!client.auction.supported;
 more.onclick=()=>void load(started&&!cursor);
 window.clearInterval(ticker);ticker=window.setInterval(()=>{if(!section.hidden&&!document.hidden)tick();},1000);
 return {open:()=>void load(true),refresh:()=>void load(true),showHistory,repaint:()=>{paintLive();showHistory(selected,roundId);}};
}
