import type {AuctionBid,AuctionHistoryCursor,XahauNameClient} from '@xahauname/sdk';
import {routeHash} from './navigation';
import {xah,formatCountdown,XAHAU_EPOCH,type AuctionRound} from './auction';
import {escapeHTML as esc} from './views';

type RoundView={domain:string;round:AuctionRound;endsMs:number;bids:number;lastLedger:number;live:boolean};
const ENDING_MS=15*60000;
const shortAddress=(s:string)=>s.length>16?s.slice(0,6)+'…'+s.slice(-6):s;
const nameHTML=(domain:string)=>`${esc(domain.slice(0,-4))}<span>.xah</span>`;
const liveSkeleton=()=>Array.from({length:3},()=>`<article class="live-card is-skeleton" aria-hidden="true"><span class="skeleton skel-line" style="width:40%"></span><span class="skeleton skel-line" style="width:70%;height:30px"></span><span class="skeleton skel-line" style="width:55%;height:22px"></span><span class="skeleton skel-line" style="width:100%;height:44px"></span></article>`).join('');

/** Live rounds as cards, recently ended rounds with their outcome, and per-round bid history. */
export function mountAuctionDirectory(client:XahauNameClient,ready:()=>Promise<void>,opts:{account:()=>string|null|undefined;explorer:(hash:string)=>string;onSelect:(domain:string,focusBid:boolean)=>void}){
 const node=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T;
 const section=node('auction-directory'),grid=node('live-rounds'),status=node('directory-status'),more=node<HTMLButtonElement>('directory-more');
 const history=node('auction-history'),rows=node('round-bids'),count=node('round-bid-count'),copy=node<HTMLButtonElement>('copy-auction-link');
 const bids=new Map<string,AuctionBid>();
 let cursor:AuctionHistoryCursor|null=null,started=false,loading=false,selected='',roundId='',rounds:RoundView[]=[],failed=false;

 const shareURL=(domain:string)=>{const url=new URL(location.href);url.hash=routeHash({view:'auction',name:domain});return url.toString();};
 const leaderHTML=(leader:string)=>{const me=opts.account();return me&&leader===me?'<span class="you-tag">You</span>':`<span class="mono">${esc(shortAddress(leader))}</span>`;};

 function tick(){
  for(const clock of Array.from(grid.querySelectorAll<HTMLElement>('[data-countdown]'))){
   const left=Number(clock.dataset.countdown)-Date.now(),card=clock.closest<HTMLElement>('.live-card');
   clock.textContent=left>0?formatCountdown(left):'Ending…';
   const ending=left<ENDING_MS;if(!card||card.classList.contains('is-ending')===ending)continue;
   card.classList.toggle('is-ending',ending);
   const badge=card.querySelector<HTMLElement>('.auction-badge');if(badge){badge.dataset.tone=ending?'ending':'live';badge.textContent=ending?'Ending soon':'Live';}
  }
 }
 function liveCard(r:RoundView){
  const me=opts.account(),mine=!!me&&r.round.leader===me,ending=r.endsMs-Date.now()<ENDING_MS,href=routeHash({view:'auction',name:r.domain});
  return `<article class="live-card${ending?' is-ending':''}${mine?' is-mine':''}${r.domain===selected?' is-selected':''}">
   <div class="live-card-top"><span class="auction-badge" data-tone="${ending?'ending':'live'}">${ending?'Ending soon':'Live'}</span><span class="live-card-bids">${r.bids} bid${r.bids===1?'':'s'}</span></div>
   <h3 class="live-card-name"><a href="${href}" data-select="${esc(r.domain)}">${nameHTML(r.domain)}</a></h3>
   <div class="live-card-clock"><span>Ends in</span><strong data-countdown="${r.endsMs}"></strong></div>
   <dl class="live-card-stats"><div><dt>Highest bid</dt><dd>${esc(xah(r.round.leadingDrops))}</dd></div><div><dt>Leader</dt><dd>${leaderHTML(r.round.leader)}</dd></div></dl>
   <div class="live-card-foot"><span class="hint">${r.round.minimumDrops?'Next bid from '+esc(xah(r.round.minimumDrops)):'Maximum reached'}</span><a class="${mine?'subtle':'primary'}" href="${href}" data-select="${esc(r.domain)}" data-focus-bid>${mine?'Raise bid':'Place bid'}</a></div>
  </article>`;
 }
 function outcome(r:RoundView):[string,string]{
  const p=r.round.phase,amount=xah(r.round.leadingDrops);
  if(p===0)return ['Bidding ended',`${amount} · needs closing`];
  if(p===1)return ['Winner decided',amount];
  if(p===4)return ['Minted',amount];
  if(p===2)return ['Sold',amount];
  return ['Award cancelled',`${amount} refunded`];
 }
 function endedCard(r:RoundView){
  const [label,detail]=outcome(r),me=opts.account(),mine=!!me&&r.round.leader===me;
  const tone=label==='Sold'||label==='Minted'?'won':label==='Bidding ended'?'ending':label==='Winner decided'?'live':'neutral';
  return `<a class="ended-row${r.domain===selected?' is-selected':''}" href="${routeHash({view:'auction',name:r.domain})}" data-select="${esc(r.domain)}">
   <span class="ended-name">${nameHTML(r.domain)}${mine?' <span class="you-tag">You</span>':''}</span>
   <span class="auction-badge" data-tone="${tone}">${esc(label)}</span>
   <span class="ended-detail">${esc(detail)}</span>
   <span class="ended-bids">${r.bids} bid${r.bids===1?'':'s'}</span>
   <span class="ended-chevron" aria-hidden="true">›</span></a>`;
 }
 function paint(){
  const live=rounds.filter(r=>r.live&&r.endsMs>Date.now()-5000).sort((a,b)=>a.endsMs-b.endsMs);
  const ended=rounds.filter(r=>!live.includes(r)).sort((a,b)=>b.lastLedger-a.lastLedger).slice(0,8);
  node('live-count').textContent=live.length?String(live.length):'';node('live-count').hidden=!live.length;node('live-swipe').hidden=live.length<2;
  if(live.length)grid.innerHTML=live.map(liveCard).join('');
  else if(started)grid.innerHTML=`<div class="live-empty"><span class="live-empty-icon" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2.5M9 2h6"/></svg></span><div><h3>${failed?'Auction history is unavailable':'No live auctions right now'}</h3><p class="muted">${failed?'We couldn’t read recent bids from the ledger. Refresh to try again.':'Look up a one- to four-character name above to open the bidding.'}</p></div><button type="button" class="${failed?'primary':'subtle'}" data-empty-action="${failed?'retry':'lookup'}">${failed?'Try again':'Look up a name'}</button></div>`;
  node('recent-rounds').innerHTML=ended.map(endedCard).join('');
  node('recent-round-summary').hidden=!ended.length;
  tick();
 }
 section.addEventListener('click',event=>{
  const target=event.target as HTMLElement;
  const empty=target.closest<HTMLButtonElement>('[data-empty-action]');
  if(empty){if(empty.dataset.emptyAction==='retry')void load(true);else{const input=document.getElementById('auction-name') as HTMLInputElement|null;input?.scrollIntoView({block:'center',behavior:'smooth'});input?.focus({preventScroll:true});}return;}
  const link=target.closest<HTMLAnchorElement>('[data-select]');
  if(!link||event.metaKey||event.ctrlKey||event.shiftKey||event.button!==0)return;
  event.preventDefault();opts.onSelect(link.dataset.select!,link.hasAttribute('data-focus-bid'));
 });
 function showHistory(domain:string,id?:string){
  selected=domain;roundId=id??'';history.hidden=!domain;paint();
  if(!domain)return;
  const me=opts.account(),found=Array.from(bids.values()).filter(b=>b.domain===domain&&b.round===roundId).sort((a,b)=>b.ledger-a.ledger||(BigInt(b.drops)>BigInt(a.drops)?1:-1));
  count.textContent=found.length?String(found.length):'';count.hidden=!found.length;
  if(!roundId){rows.innerHTML='<p class="directory-empty">No bids on this name yet.</p>';return;}
  if(!found.length){rows.innerHTML=`<p class="directory-empty">${loading||!started?'Reading bids from the ledger…':cursor?'No bids in the loaded history yet.':'No bids found for this round.'}</p>`;return;}
  rows.innerHTML=`<ol class="bid-list">${found.map((b,i)=>`<li class="bid-row${i===0?' is-top':''}">
   <span class="bid-amount">${esc(xah(b.drops))}</span>
   <span class="bid-who">${me&&b.bidder===me?'<span class="you-tag">You</span>':`<span class="mono">${esc(shortAddress(b.bidder))}</span>`}${i===0?'<span class="auction-badge" data-tone="live">Highest</span>':''}</span>
   <a class="bid-ledger" href="${esc(opts.explorer(b.hash))}" target="_blank" rel="noopener noreferrer" aria-label="View bid transaction in ledger ${b.ledger}">#${Number(b.ledger).toLocaleString('en-US')} <span aria-hidden="true">↗</span></a></li>`).join('')}</ol>`;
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
  if(!started)grid.innerHTML=liveSkeleton();
  try{
   await ready();
   if(reset||!started||cursor){
    const page=await client.auction.bidHistory(reset?undefined:cursor??undefined);
    if(reset)bids.clear();
    for(const b of page.bids)bids.set(b.hash,b);
    cursor=page.next;
   }
   const hash=await client.getLedgerHash(),now=await client.auction.ledgerTime(hash),skew=Date.now()-(Number(now)+XAHAU_EPOCH)*1000;
   const all=Array.from(bids.values()),domains=[...new Set(all.map(b=>b.domain))];
   const read=await Promise.all(domains.map(d=>client.auction.inspect(d,{ledgerHash:hash}).then(s=>[d,s.round] as const).catch(()=>[d,null] as const)));
   rounds=read.filter(([,r])=>!!r).map(([domain,r])=>{const mine=all.filter(b=>b.domain===domain&&b.round===r!.id);return {domain,round:r!,endsMs:(Number(r!.endsAt)+XAHAU_EPOCH)*1000+skew,bids:mine.length,lastLedger:Math.max(0,...mine.map(b=>Number(b.ledger)||0)),live:r!.phase===0&&now<BigInt(r!.endsAt)};});
   started=true;failed=false;
   status.textContent=cursor?'Recent history':'Updated '+new Date().toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});
   more.textContent=cursor?'Load older':'Refresh';
   showHistory(selected,roundId);
  }catch{started=true;failed=true;rounds=[];paint();status.textContent='';more.textContent='Retry';}
  finally{loading=false;more.disabled=false;}
 }
 section.hidden=!client.auction.supported;
 more.onclick=()=>void load(!cursor);
 window.setInterval(()=>{if(!section.hidden&&!document.hidden)tick();},1000);
 return {open:()=>void load(true),refresh:()=>void load(true),showHistory,repaint:()=>showHistory(selected,roundId)};
}
