import type {AuctionBid,AuctionHistoryCursor,XahauNameClient} from '@xahauname/sdk';
import {routeHash} from './navigation';
import {xah,formatCountdown,XAHAU_EPOCH,type AuctionRound} from './auction';
import {escapeHTML as esc} from './views';

type RoundView={domain:string;round:AuctionRound;endsMs:number;bids:number;lastLedger:number;live:boolean};
const ENDING_MS=15*60000;
const FEATURED=4;
const shortAddress=(s:string)=>s.length>16?s.slice(0,6)+'…'+s.slice(-6):s;
const nameHTML=(domain:string)=>`${esc(domain.slice(0,-4))}<span>.xah</span>`;
const featuredSkeleton=()=>Array.from({length:FEATURED},()=>`<article class="live-card is-skeleton" aria-hidden="true"><span class="skeleton skel-line" style="width:40%"></span><span class="skeleton skel-line" style="width:62%;height:26px"></span><span class="skeleton skel-line" style="width:50%"></span><span class="skeleton skel-line" style="width:100%;height:34px"></span></article>`).join('');

/** Featured live auction cards, a filterable live-auction list, recently-ended rows, and per-round bid history. */
export function mountAuctionDirectory(client:XahauNameClient,ready:()=>Promise<void>,opts:{account:()=>string|null|undefined;explorer:(hash:string)=>string;onSelect:(domain:string,focusBid:boolean)=>void}){
 const node=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T;
 const section=node('auction-directory'),featured=node('featured-cards'),list=node('live-list'),status=node('directory-status');
 const more=node<HTMLButtonElement>('directory-more'),refreshBtn=node<HTMLButtonElement>('directory-refresh'),filterEl=node<HTMLInputElement>('live-filter');
 const bids=new Map<string,AuctionBid>();
 let cursor:AuctionHistoryCursor|null=null,started=false,loading=false,selected='',roundId='',rounds:RoundView[]=[],failed=false;

 const leaderTag=(leader:string)=>{const me=opts.account();return me&&leader===me?'<span class="you-tag">You lead</span>':'';};

 function tick(){
  for(const clock of Array.from(section.querySelectorAll<HTMLElement>('[data-countdown]'))){
   const left=Number(clock.dataset.countdown)-Date.now(),card=clock.closest<HTMLElement>('.live-card'),row=clock.closest<HTMLElement>('.auction-row');
   clock.textContent=left>0?formatCountdown(left):'Ending…';
   const ending=left<ENDING_MS;
   if(card&&card.classList.contains('is-ending')!==ending){card.classList.toggle('is-ending',ending);const badge=card.querySelector<HTMLElement>('.auction-badge');if(badge){badge.dataset.tone=ending?'ending':'live';badge.textContent=ending?'Ending soon':'Live';}}
   if(row)row.classList.toggle('is-ending',ending);
  }
 }
 function featuredCard(r:RoundView){
  const me=opts.account(),mine=!!me&&r.round.leader===me,ending=r.endsMs-Date.now()<ENDING_MS,href=routeHash({view:'auction',name:r.domain});
  return `<article class="live-card${ending?' is-ending':''}${mine?' is-mine':''}${r.domain===selected?' is-selected':''}">
   <div class="live-card-top"><span class="auction-badge" data-tone="${ending?'ending':'live'}">${ending?'Ending soon':'Live'}</span><strong class="live-card-clock" data-countdown="${r.endsMs}"></strong></div>
   <a class="live-card-name" href="${href}" data-select="${esc(r.domain)}">${nameHTML(r.domain)}</a>
   <div class="live-card-figs"><span class="live-card-bid">${esc(xah(r.round.leadingDrops))}</span>${leaderTag(r.round.leader)}</div>
   <div class="live-card-foot"><span class="hint">${r.bids} bid${r.bids===1?'':'s'}</span><a class="${mine?'subtle':'primary'}" href="${href}" data-select="${esc(r.domain)}" data-focus-bid>${mine?'Raise':'Bid'}</a></div>
  </article>`;
 }
 function liveRow(r:RoundView){
  const me=opts.account(),mine=!!me&&r.round.leader===me,ending=r.endsMs-Date.now()<ENDING_MS,href=routeHash({view:'auction',name:r.domain});
  return `<div class="auction-row live-row${ending?' is-ending':''}${mine?' is-mine':''}${r.domain===selected?' is-selected':''}">
   <a class="row-name" href="${href}" data-select="${esc(r.domain)}">${nameHTML(r.domain)}${mine?' <span class="you-tag">You</span>':''}</a>
   <span class="row-bid">${esc(xah(r.round.leadingDrops))}</span>
   <span class="row-clock mono" data-countdown="${r.endsMs}"></span>
   <span class="row-bids">${r.bids} bid${r.bids===1?'':'s'}</span>
   <a class="${mine?'subtle':'primary'} row-cta" href="${href}" data-select="${esc(r.domain)}" data-focus-bid>${mine?'Raise':'Bid'}</a>
  </div>`;
 }
 function outcome(r:RoundView):[string,string]{
  const p=r.round.phase,amount=xah(r.round.leadingDrops);
  if(p===0)return ['Bidding ended',`${amount} · needs closing`];
  if(p===1)return ['Winner decided',amount];
  if(p===4)return ['Minted',amount];
  if(p===2)return ['Sold',amount];
  return ['Award cancelled',`${amount} refunded`];
 }
 function endedRow(r:RoundView){
  const [label,detail]=outcome(r),me=opts.account(),mine=!!me&&r.round.leader===me;
  const tone=label==='Sold'||label==='Minted'?'won':label==='Bidding ended'?'ending':label==='Winner decided'?'live':'neutral';
  return `<a class="auction-row ended-row${r.domain===selected?' is-selected':''}" href="${routeHash({view:'auction',name:r.domain})}" data-select="${esc(r.domain)}">
   <span class="row-name">${nameHTML(r.domain)}${mine?' <span class="you-tag">You</span>':''}</span>
   <span class="auction-badge" data-tone="${tone}">${esc(label)}</span>
   <span class="row-detail">${esc(detail)}</span>
   <span class="row-bids">${r.bids} bid${r.bids===1?'':'s'}</span>
   <span class="row-chevron" aria-hidden="true">›</span></a>`;
 }
 function emptyFeatured(){
  return `<div class="live-empty"><span class="live-empty-icon" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2.5M9 2h6"/></svg></span><div><h3>${failed?'Auction history is unavailable':'No live auctions right now'}</h3><p class="muted">${failed?'We couldn’t read recent bids from the ledger. Refresh to try again.':'Open an auction to place the first bid on a short name.'}</p></div><button type="button" class="${failed?'primary':'subtle'}" data-empty-action="${failed?'retry':'open'}">${failed?'Try again':'Open an auction'}</button></div>`;
 }
 function paint(){
  const liveRounds=rounds.filter(r=>r.live&&r.endsMs>Date.now()-5000).sort((a,b)=>a.endsMs-b.endsMs);
  const feat=liveRounds.slice(0,FEATURED);
  const q=(filterEl.value||'').trim().toLowerCase();
  const filtered=q?liveRounds.filter(r=>r.domain.includes(q)):liveRounds;
  const ended=rounds.filter(r=>!liveRounds.includes(r)).sort((a,b)=>b.lastLedger-a.lastLedger).slice(0,12);
  node('live-count').textContent=feat.length?String(feat.length):'';node('live-count').hidden=!feat.length;
  node('live-total').textContent=liveRounds.length?String(liveRounds.length):'';node('live-total').hidden=!liveRounds.length;
  featured.innerHTML=feat.length?feat.map(featuredCard).join(''):(started?emptyFeatured():featuredSkeleton());
  list.innerHTML=filtered.length?filtered.map(liveRow).join(''):(started?`<p class="directory-empty">${q?'No live auction matches that name.':'No live auctions right now.'}</p>`:'');
  more.hidden=!cursor||!started;
  node('recent-rounds').innerHTML=ended.map(endedRow).join('');
  node('recent-round-summary').hidden=!ended.length;
  tick();
 }
 section.addEventListener('click',event=>{
  const target=event.target as HTMLElement;
  const empty=target.closest<HTMLButtonElement>('[data-empty-action]');
  if(empty){if(empty.dataset.emptyAction==='retry')void load(true);else document.getElementById('open-auction')?.click();return;}
  const link=target.closest<HTMLAnchorElement|HTMLElement>('[data-select]') as HTMLElement|null;
  if(!link||event.metaKey||event.ctrlKey||event.shiftKey||(event as MouseEvent).button!==0)return;
  event.preventDefault();opts.onSelect(link.dataset.select!,link.hasAttribute('data-focus-bid'));
 });
 filterEl.addEventListener('input',paint);
 function select(domain:string,id?:string){selected=domain;roundId=id??'';paint();}
 /** Bid-history HTML for one round, newest first — rendered inside the round modal. */
 function historyHtml(domain:string,id?:string){
  const rid=id??'';
  if(!rid)return '<p class="directory-empty">No bids on this name yet.</p>';
  const me=opts.account(),found=Array.from(bids.values()).filter(b=>b.domain===domain&&b.round===rid).sort((a,b)=>b.ledger-a.ledger||(BigInt(b.drops)>BigInt(a.drops)?1:-1));
  if(!found.length)return `<p class="directory-empty">${loading||!started?'Reading bids from the ledger…':cursor?'No bids in the loaded history yet.':'No bids found for this round.'}</p>`;
  return `<ol class="bid-list">${found.map((b,i)=>`<li class="bid-row${i===0?' is-top':''}">
   <span class="bid-amount">${esc(xah(b.drops))}</span>
   <span class="bid-who">${me&&b.bidder===me?'<span class="you-tag">You</span>':`<span class="mono">${esc(shortAddress(b.bidder))}</span>`}${i===0?'<span class="auction-badge" data-tone="live">Highest</span>':''}</span>
   <a class="bid-ledger" href="${esc(opts.explorer(b.hash))}" target="_blank" rel="noopener noreferrer" aria-label="View bid transaction in ledger ${b.ledger}">#${Number(b.ledger).toLocaleString('en-US')} <span aria-hidden="true">↗</span></a></li>`).join('')}</ol>`;
 }
 async function load(reset=false){
  if(loading||!client.auction.supported)return;
  loading=true;more.disabled=true;refreshBtn.disabled=true;status.textContent='Reading…';
  if(!started)featured.innerHTML=featuredSkeleton();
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
   status.textContent='Updated '+new Date().toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});
   more.textContent='Load older';
   paint();
  }catch{started=true;failed=true;rounds=[];paint();status.textContent='Couldn’t read auctions';more.textContent='Retry';}
  finally{loading=false;more.disabled=false;refreshBtn.disabled=false;}
 }
 section.hidden=!client.auction.supported;
 more.onclick=()=>void load(false);
 refreshBtn.onclick=()=>void load(true);
 window.setInterval(()=>{if(!section.hidden&&!document.hidden)tick();},1000);
 return {open:()=>void load(true),refresh:()=>void load(true),select,historyHtml,repaint:paint};
}
