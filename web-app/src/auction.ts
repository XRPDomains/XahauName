import type {AuctionPolicy} from '@xahauname/sdk';
import {routeHash} from './navigation';
import {escapeHTML as esc} from './views';

/** Xahau ledger time counts seconds from 2000-01-01T00:00:00Z. */
export const XAHAU_EPOCH=946684800;
const DROPS=1000000n;

export const auctionMarkup=`
<section id="auction" class="view" hidden aria-label="Name auctions">
 <section id="auction-directory" class="auction-directory" aria-labelledby="live-heading" hidden>
  <div class="directory-head"><div><h2 id="live-heading">Live auctions <span id="live-count" class="count" hidden></span></h2><p class="muted">Ending soonest first. A bid in the final minutes extends the round.</p></div><div class="directory-tools"><span id="live-swipe" class="swipe-hint hint" hidden>Swipe for more</span><span id="directory-status" class="hint" role="status"></span><button id="directory-more" type="button" class="subtle">Refresh</button></div></div>
  <div id="live-rounds" class="live-grid" aria-live="polite"></div>
  <div id="recent-round-summary" class="ended-block" hidden><h3>Recently ended</h3><div id="recent-rounds" class="ended-grid"></div></div>
 </section>
 <div class="auction-body">
  <div class="auction-main">
   <div class="workspace auction-lookup">
    <form id="auction-lookup" novalidate aria-label="Look up an auction">
     <label for="auction-name">Look up a name</label>
     <div class="search-row"><input id="auction-name" name="name" placeholder="abc" required autocomplete="off" aria-describedby="auction-input-error"><button class="primary" type="submit">Check name</button></div>
     <p id="auction-input-error" class="field-error" role="alert" hidden></p>
    </form>
    <div id="auction-card" class="auction-card" aria-live="polite" hidden></div>
   </div>
   <section id="auction-history" class="workspace auction-history" aria-labelledby="auction-history-heading" hidden>
    <div class="section-heading"><div><h2 id="auction-history-heading">Bid history <span id="round-bid-count" class="count" hidden></span></h2><p class="muted">Every accepted bid in this round, newest first.</p></div><button type="button" id="copy-auction-link" class="subtle">Copy link</button></div>
    <div id="round-bids"></div>
   </section>
  </div>
  <div class="auction-side">
   <section id="auction-terms" class="workspace auction-terms" aria-labelledby="auction-terms-heading" hidden></section>
   <section id="auction-refund" class="workspace auction-refund" aria-labelledby="auction-refund-heading" hidden>
    <div class="section-heading"><div><h2 id="auction-refund-heading">Refund credit</h2><p class="muted">When someone outbids you, your bid is credited here. Withdraw it any time.</p></div></div>
    <div class="refund-row"><strong id="auction-refund-balance" class="refund-balance">—</strong><div class="button-row"><button id="auction-refund-check" type="button" class="subtle">Check balance</button><button id="auction-refund-withdraw" type="button" class="primary" disabled>Withdraw</button></div></div>
   </section>
  </div>
 </div>
 <dialog id="bid-dialog" class="review-dialog bid-dialog" aria-labelledby="bid-dialog-title"></dialog>
</section>`;

export function auctionDomain(raw:string):string|null {
  const input=raw.trim().toLowerCase();
  const label=input.endsWith('.xah')?input.slice(0,-4):input;
  return /^[a-z0-9](?:[a-z0-9-]{0,55}[a-z0-9])?$/.test(label)?label+'.xah':null;
}
export const labelLength=(domain:string)=>domain.indexOf('.');

/** Drops → "1,234.5 XAH". */
export function xah(drops:bigint|string|number,unit=true){
  const n=BigInt(drops),whole=(n/DROPS).toLocaleString('en-US'),fraction=(n%DROPS).toString().padStart(6,'0').replace(/0+$/,'');
  return whole+(fraction?'.'+fraction:'')+(unit?' XAH':'');
}
/** "1,234.5" → drops, or null when it is not a positive amount with at most six decimals. */
export function parseXah(raw:string):bigint|null {
  const value=raw.replace(/[\s,]/g,'');
  const match=/^(\d+)(?:\.(\d{1,6}))?$/.exec(value);
  if(!match)return null;
  const drops=BigInt(match[1])*DROPS+BigInt((match[2]??'').padEnd(6,'0'));
  return drops>0n?drops:null;
}
export function formatDuration(seconds:number){
  if(seconds<=0)return '0 min';
  const d=Math.floor(seconds/86400),h=Math.floor(seconds%86400/3600),m=Math.floor(seconds%3600/60),s=seconds%60;
  const parts=[d?d+' d':'',h?h+' h':'',m?m+' min':'',!d&&!h&&!m&&s?s+' s':''].filter(Boolean);
  return parts.slice(0,2).join(' ');
}
export function formatCountdown(ms:number){
  const total=Math.max(0,Math.ceil(ms/1000)),d=Math.floor(total/86400),h=Math.floor(total%86400/3600),m=Math.floor(total%3600/60),s=total%60;
  const pad=(n:number)=>String(n).padStart(2,'0');
  return d?`${d}d ${pad(h)}h ${pad(m)}m`:h?`${h}h ${pad(m)}m ${pad(s)}s`:`${m}m ${pad(s)}s`;
}
export const ledgerDate=(seconds:bigint|string|number)=>new Date((Number(seconds)+XAHAU_EPOCH)*1000);
const when=(seconds:bigint|string)=>ledgerDate(seconds).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'});
const shortAddress=(s:string)=>s.length>16?s.slice(0,6)+'…'+s.slice(-6):s;

export type AuctionRound={phase:number;endsAt:string;latestEnd:string;leadingDrops:string;minimumDrops:string|null;leader:string;id:string};
export interface AuctionFacts{
  domain:string;stage:string;owner?:string|null;
  reserved:boolean;policy:AuctionPolicy|null;round:AuctionRound|null;
  /** Ledger close time (Xahau seconds) the snapshot was read at. */
  now:bigint;account?:string|null;
}
export type AuctionState=
 |{kind:'registered';owner:string}
 |{kind:'in-progress'}
 |{kind:'not-auctioned'}
 |{kind:'no-campaign'}
 |{kind:'upcoming';opensAt:bigint;opening:string}
 |{kind:'campaign-closed'}
 |{kind:'open';opening:string}
 |{kind:'live';round:AuctionRound;ending:boolean}
 |{kind:'ended';round:AuctionRound}
 |{kind:'won';round:AuctionRound}
 |{kind:'mint-requested';round:AuctionRound}
 |{kind:'sold';round:AuctionRound}
 |{kind:'award-cancelled';round:AuctionRound};

export function auctionState(f:AuctionFacts):AuctionState{
  if(f.stage==='claimed'&&f.owner)return{kind:'registered',owner:f.owner};
  if(f.stage!=='available')return{kind:'in-progress'};
  if(!f.reserved)return{kind:'not-auctioned'};
  const round=f.round;
  if(round){
    if(round.phase===0)return f.now<BigInt(round.endsAt)?{kind:'live',round,ending:!!f.policy&&BigInt(round.endsAt)-f.now<=BigInt(f.policy.extensionWindow)}:{kind:'ended',round};
    if(round.phase===1)return{kind:'won',round};
    if(round.phase===4)return{kind:'mint-requested',round};
    return round.phase===2?{kind:'sold',round}:{kind:'award-cancelled',round};
  }
  const p=f.policy;if(!p)return{kind:'no-campaign'};
  const opening=p.openingDrops[labelLength(f.domain)-1]??'0';
  if(f.now<BigInt(p.opensAt))return{kind:'upcoming',opensAt:BigInt(p.opensAt),opening};
  if(f.now>=BigInt(p.closesAt))return{kind:'campaign-closed'};
  return{kind:'open',opening};
}

const BADGE:Record<AuctionState['kind'],[string,string]>={
  registered:['Registered','neutral'],'in-progress':['Registration in progress','neutral'],'not-auctioned':['Not in auction','neutral'],
  'no-campaign':['No campaign','neutral'],upcoming:['Opens soon','upcoming'],'campaign-closed':['Campaign closed','neutral'],
  open:['Open for bids','live'],live:['Live','live'],ended:['Bidding ended','ending'],won:['Winner decided','won'],
  'mint-requested':['Ready to claim','won'],sold:['Sold','won'],'award-cancelled':['Award cancelled','neutral']
};
const nameTitle=(domain:string)=>`<h3 class="auction-name">${esc(domain.slice(0,-4))}<span>.xah</span></h3>`;
const stat=(label:string,value:string,extra='')=>`<div${extra}><dt>${label}</dt><dd>${value}</dd></div>`;
const roundDetails=(round:AuctionRound)=>`<details class="auction-chain"><summary>On-chain details</summary><dl><dt>Round</dt><dd class="mono">Round ${esc(round.id)}</dd><dt>Leader</dt><dd class="mono">${esc(round.leader)}</dd><dt>Latest possible end</dt><dd>${esc(when(round.latestEnd))}</dd></dl></details>`;

/** A quick-bid amount: at least the minimum, else the leading bid raised by `pct`%, rounded up to a whole XAH. */
export function presetDrops(minimum:string,leading:string|null,pct:number){
  let drops=BigInt(minimum);
  if(pct>0&&leading){const lead=BigInt(leading),raised=lead+(lead*BigInt(pct)+99n)/100n,rounded=(raised+DROPS-1n)/DROPS*DROPS;if(rounded>drops)drops=rounded;}
  return drops;
}
export function bidButtonLabel(raw:string){const drops=parseXah(raw);return drops?'Place bid · '+xah(drops):'Place bid';}

/** Body of the bid modal. `minimum` in drops; `leading` null for the opening bid. */
export function bidDialogBody(domain:string,minimum:string,leading:string|null,account:string|null|undefined,draft:string){
  const value=draft||xah(minimum,false).replace(/,/g,'');
  const chip=(pct:number,label:string)=>{const d=presetDrops(minimum,leading,pct);return `<button type="button" class="chip" data-bid-preset="${pct}">${label} · ${esc(xah(d))}</button>`;};
  return `<form id="bid-form" novalidate>
   <div class="dialog-heading"><div><h2 id="bid-dialog-title">${leading?'Raise your bid':'Place a bid'}</h2><p class="muted">${esc(domain)}</p></div><button type="button" class="subtle icon-btn" data-bid-cancel aria-label="Close">×</button></div>
   <dl class="bid-dialog-stats">${leading?`<div><dt>Leading bid</dt><dd>${esc(xah(leading))}</dd></div>`:''}<div><dt>${leading?'Minimum next bid':'Opening price'}</dt><dd>${esc(xah(minimum))}</dd></div></dl>
   <label for="bid-amount">Your bid</label>
   <div class="amount-row"><div class="amount-shell"><input id="bid-amount" name="amount" inputmode="decimal" autocomplete="off" value="${esc(value)}" aria-describedby="bid-hint bid-error"><span aria-hidden="true">XAH</span></div></div>
   <div class="amount-chips" role="group" aria-label="Quick amounts">${chip(0,'Minimum')}${leading?chip(10,'+10%')+chip(25,'+25%'):''}</div>
   <p id="bid-error" class="field-error" role="alert" hidden></p>
   <p id="bid-hint" class="hint">Your full bid is paid into the round. If you’re outbid, it moves to your refund credit.</p>
   <div class="button-row"><button type="button" class="subtle" data-bid-cancel>Cancel</button><button id="bid-submit" class="primary" type="submit"${account?'':' data-auction-action="connect"'}>${account?esc(bidButtonLabel(value)):'Connect wallet to bid'}</button></div>
  </form>`;
}

export function renderAuctionCard(domain:string,state:AuctionState,f:AuctionFacts,deadlineMs:number|null,draft=''){
  const [label,tone]=BADGE[state.kind],account=f.account;
  const head=(clock='')=>`<div class="auction-head"><div class="auction-title">${nameTitle(domain)}<span class="auction-badge" data-tone="${tone}">${label}</span></div>${clock}</div>`;
  const clock=(caption:string)=>deadlineMs?`<div class="auction-clock"><span>${caption}</span><strong data-countdown="${deadlineMs}">${formatCountdown(deadlineMs-Date.now())}</strong></div>`:'';
  const rules=f.policy?`<p class="auction-note">A bid in the final ${esc(formatDuration(f.policy.extensionWindow))} extends the round, by up to ${esc(formatDuration(f.policy.maxExtension))} in total.</p>`:'';
  switch(state.kind){
    case 'registered':return head()+`<p class="auction-lead">Owned by <span class="mono">${esc(shortAddress(state.owner))}</span>.</p><p class="sr-only">${esc(domain)} is registered to ${esc(state.owner)}.</p><div class="button-row"><a class="button subtle" href="${routeHash({view:'profile-section',name:domain})}">View profile</a></div>`;
    case 'in-progress':return head()+`<p class="auction-lead">This name has registration activity. Check its status in Find a name before bidding.</p><div class="button-row"><a class="button subtle" href="${routeHash({view:'discover',query:domain})}">Open in Find a name</a></div>`;
    case 'not-auctioned':return head()+`<p class="auction-lead">${labelLength(domain)>4?'Only names of one to four characters are auctioned.':'This length isn’t part of the current campaign.'} You may be able to register it directly.</p><div class="button-row"><a class="button primary" href="${routeHash({view:'discover',query:domain})}">Check in Find a name</a></div>`;
    case 'no-campaign':return head()+`<p class="auction-lead">This name is reserved for auction, but no campaign is configured yet.</p>`;
    case 'campaign-closed':return head()+`<p class="auction-lead">The auction campaign has closed and this name received no bids.</p>`;
    case 'upcoming':return head(clock('Opens in'))+`<dl class="auction-stats">${stat('Opening price',xah(state.opening))}${stat('Opens',esc(when(state.opensAt)))}</dl>`+rules;
    case 'open':return head()+`<p class="auction-lead">No bids yet. The first bid opens a round.</p><dl class="auction-stats">${stat('Opening price',xah(state.opening))}${f.policy?stat('Round length',esc(formatDuration(f.policy.duration))):''}</dl>`+`<div class="button-row"><button class="primary" type="button" data-auction-action="bid">Place opening bid</button></div>`+rules;
    case 'live':{
      const r=state.round,mine=!!account&&r.leader===account;
      return head(clock(state.ending?'Ending in':'Ends in')).replace('auction-head"','auction-head'+(state.ending?' is-ending':'')+'"')+
       `<dl class="auction-stats">${stat('Leading bid',xah(r.leadingDrops))}${stat('Leader',mine?'<span class="you-tag">You</span>':`<span class="mono">${esc(shortAddress(r.leader))}</span>`)}${stat('Next minimum',r.minimumDrops?xah(r.minimumDrops):'—')}</dl>`+
       (mine?'<p class="auction-status-line is-good">You’re the leading bidder.</p>':'')+
       (r.minimumDrops?`<div class="button-row"><button class="primary" type="button" data-auction-action="bid">${mine?'Raise bid':'Place bid'}</button></div>`:'<p class="auction-lead">Bidding has reached its maximum.</p>')+rules+roundDetails(r);
    }
    case 'ended':return head()+`<dl class="auction-stats">${stat('Winning bid',xah(state.round.leadingDrops))}${stat('Winner',account===state.round.leader?'<span class="you-tag">You</span>':`<span class="mono">${esc(shortAddress(state.round.leader))}</span>`)}</dl><p class="auction-lead">Bidding is over. Anyone can close the round to fix the winner.</p><div class="button-row"><button type="button" class="primary" data-auction-action="close">Close round</button></div>`+roundDetails(state.round);
    case 'won':{
      const mine=account===state.round.leader;
      return head()+`<dl class="auction-stats">${stat('Winning bid',xah(state.round.leadingDrops))}${stat('Winner',mine?'<span class="you-tag">You</span>':`<span class="mono">${esc(shortAddress(state.round.leader))}</span>`)}</dl>`+
       (mine?`<p class="auction-lead">You won ${esc(domain)}. Request the mint, then accept the name in My names.</p><div class="button-row"><button type="button" class="primary" data-auction-action="mint">Request mint</button></div>`:account?'<p class="auction-lead">Only the winning wallet can request the mint.</p>':'<p class="auction-lead">Connect the winning wallet to request the mint.</p><div class="button-row"><button type="button" class="subtle" data-auction-action="connect">Connect wallet</button></div>')+roundDetails(state.round);
    }
    case 'mint-requested':{
      const mine=account===state.round.leader;
      return head()+`<dl class="auction-stats">${stat('Winning bid',xah(state.round.leadingDrops))}${stat('Winner',mine?'<span class="you-tag">You</span>':`<span class="mono">${esc(shortAddress(state.round.leader))}</span>`)}</dl>`+
       (mine?`<p class="auction-lead">The name has been minted for you. Accept it to finish.</p><div class="button-row"><a class="button primary" href="${routeHash({view:'portfolio',section:'claims'})}">Accept in My names</a></div>`:'<p class="auction-lead">The winner has requested the mint.</p>')+roundDetails(state.round);
    }
    case 'sold':{
      const mine=account===state.round.leader;
      return head()+`<dl class="auction-stats">${stat('Winning bid',xah(state.round.leadingDrops))}${stat('Winner',mine?'<span class="you-tag">You</span>':`<span class="mono">${esc(shortAddress(state.round.leader))}</span>`)}</dl><p class="auction-lead">${mine?'You won this name and accepted it.':'The winner has accepted this name.'}</p>`+roundDetails(state.round);
    }
    case 'award-cancelled':{
      const mine=account===state.round.leader;
      return head()+`<dl class="auction-stats">${stat('Winning bid',xah(state.round.leadingDrops))}${stat('Winner',mine?'<span class="you-tag">You</span>':`<span class="mono">${esc(shortAddress(state.round.leader))}</span>`)}</dl><p class="auction-lead">The name couldn’t be delivered, so the winning bid was ${mine?'credited back to you. Withdraw it from Refund credit.':'credited back to the winner.'} It may open again in a later campaign.</p>`+roundDetails(state.round);
    }
  }
}

export function renderAuctionSkeleton(domain:string){
  return `<div class="auction-head"><div class="auction-title">${nameTitle(domain)}<span class="skeleton skel-line" style="width:84px"></span></div></div><dl class="auction-stats">${[0,1,2].map(()=>'<div><dt><span class="skeleton skel-line" style="width:70px"></span></dt><dd><span class="skeleton skel-line" style="width:110px"></span></dd></div>').join('')}</dl>`;
}

export function renderAuctionTerms(policy:AuctionPolicy|null,now:bigint|null,highlight?:number){
  if(!policy)return `<div class="section-heading"><div><h2 id="auction-terms-heading">Campaign terms</h2><p class="muted">No auction campaign is configured.</p></div></div>`;
  const status=now===null?'':now<BigInt(policy.opensAt)?'<span class="auction-badge" data-tone="upcoming">Upcoming</span>':now>=BigInt(policy.closesAt)?'<span class="auction-badge" data-tone="neutral">Closed</span>':'<span class="auction-badge" data-tone="live">Open</span>';
  const rows=[1,2,3,4].map(n=>{const on=!!(policy.lengthMask&(1<<(n-1)));return `<tr${highlight===n?' class="is-current"':''}><th scope="row">${n} character${n>1?'s':''}</th><td>${on?xah(policy.openingDrops[n-1]):'<span class="muted">Not auctioned</span>'}</td></tr>`;}).join('');
  const pct=(policy.incrementBps/100).toLocaleString('en-US',{maximumFractionDigits:2}),fixed=BigInt(policy.incrementDrops);
  const raise=fixed&&policy.incrementBps?`${xah(fixed)} or ${pct}%, whichever is more`:policy.incrementBps?`${pct}%`:fixed?xah(fixed):'any amount';
  const open=ledgerDate(policy.opensAt),close=ledgerDate(policy.closesAt),sameDay=open.toDateString()===close.toDateString();
  const t=(d:Date)=>d.toLocaleTimeString(undefined,{hour:'2-digit',minute:'2-digit'});
  const range=sameDay?`${open.toLocaleDateString(undefined,{dateStyle:'medium'})} · ${t(open)}–${t(close)}`:`${when(policy.opensAt)} – ${when(policy.closesAt)}`;
  return `<div class="section-heading"><div><h2 id="auction-terms-heading">Campaign terms</h2><p class="muted">${esc(range)}</p></div>${status}</div>
   ${policy.lengthMask?`<table class="terms-table"><thead><tr><th scope="col">Length</th><th scope="col">Opening price</th></tr></thead><tbody>${rows}</tbody></table>`:'<p class="terms-empty">No name lengths are open for new rounds. Running rounds keep their terms.</p>'}
   <ul class="terms-rules"><li>Each round lasts ${esc(formatDuration(policy.duration))} from the first bid.</li><li>A new bid must beat the leader by ${esc(raise)}.</li><li>Bids in the final ${esc(formatDuration(policy.extensionWindow))} extend the round, by up to ${esc(formatDuration(policy.maxExtension))}.</li></ul>`;
}

/** Ticks every [data-countdown] inside `root`; calls `onZero` once when one reaches zero. */
export function startCountdowns(root:HTMLElement,onZero:()=>void){
  let fired=false;
  const tick=()=>{for(const node of Array.from(root.querySelectorAll<HTMLElement>('[data-countdown]'))){const left=Number(node.dataset.countdown)-Date.now();node.textContent=formatCountdown(left);if(left<=0&&!fired){fired=true;onZero();}}};
  const timer=window.setInterval(tick,1000);tick();
  return ()=>window.clearInterval(timer);
}
