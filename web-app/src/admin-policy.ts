import type {AuctionPolicy,PriceTable} from '@xahauname/sdk';
import {XAHAU_EPOCH,xah,parseXah,formatDuration,ledgerDate} from './auction';
import {escapeHTML as esc} from './views';

const PRICE_TIERS=['1','2','3','4','5','6','7','8','9','10+'] as const;
const xahField=(name:string,label:string,hint='')=>`<label>${label}<span class="amount-shell"><input name="${name}" inputmode="decimal" autocomplete="off" required><span aria-hidden="true">XAH</span></span>${hint?`<small>${hint}</small>`:''}</label>`;
const minutesField=(name:string,label:string)=>`<label>${label}<span class="amount-shell"><input name="${name}" inputmode="decimal" autocomplete="off" required><span aria-hidden="true">min</span></span></label>`;
const section=(id:string,title:string,intro:string,body:string)=>`<section id="${id}" class="workspace admin-section" aria-labelledby="${id}-heading"><div class="section-heading"><div><h2 id="${id}-heading">${title}</h2><p class="muted">${intro}</p></div></div>${body}</section>`;

export const policyFields=`
<div class="policy-group">
 <h3 class="policy-group-title">1 · Lengths &amp; opening prices</h3>
 <p class="field-note">Turn a length on to allow new rounds for it, and set the price the first bid must meet. Turn it off to stop new rounds for that length. Names of 5 or more characters are never auctioned.</p>
 <div class="length-table" role="group" aria-label="Opening price by length">
  <div class="length-table-head" aria-hidden="true"><span>Length</span><span>Open for bids</span><span>Opening price</span></div>
  ${[1,2,3,4].map(n=>`<div class="length-table-row" data-length="${n}"><span class="length-table-name">${n} char${n>1?'s':''}</span><label class="length-switch"><input type="checkbox" name="length" value="${n}"><span class="switch-track" aria-hidden="true"></span><span class="switch-text">Open</span></label><span class="amount-shell"><input name="opening${n}" inputmode="decimal" autocomplete="off" required aria-label="${n}-character opening price"><span aria-hidden="true">XAH</span></span></div>`).join('')}
 </div>
</div>
<fieldset id="length-windows" class="policy-group" hidden disabled>
 <h3 class="policy-group-title">2 · Schedule each open length</h3>
 <p class="field-note">Each open length runs on its own start and end time. The end time stops new rounds; rounds already running keep their own deadline. Turn a length on above to schedule it.</p>
 <div class="length-table" role="group" aria-label="Schedule by length">
  <div class="length-table-head sched-head" aria-hidden="true"><span>Length</span><span>Opens</span><span>Closes</span></div>
  ${[1,2,3,4].map(n=>`<div class="length-table-row sched-row" data-length="${n}"><span class="length-table-name">${n} char${n>1?'s':''}</span><input type="datetime-local" name="start${n}" aria-label="${n}-character opens"><input type="datetime-local" name="end${n}" aria-label="${n}-character closes"></div>`).join('')}
 </div>
 <input type="hidden" name="scheduled" value="1">
</fieldset>
<fieldset id="shared-window" class="policy-group">
 <h3 class="policy-group-title">2 · Campaign window</h3>
 <p class="field-note">This deployment runs one shared window for every open length. Rounds already running keep the terms they opened with.</p>
 <div class="admin-grid two"><label>Opens<input name="opensAt" type="datetime-local" required></label><label>Closes<input name="closesAt" type="datetime-local" required></label></div>
</fieldset>
<div class="policy-group">
 <h3 class="policy-group-title">3 · Bidding rules</h3>
 <div class="admin-grid two">${xahField('increment','Minimum raise')}<label>Or percentage raise<span class="amount-shell"><input name="incrementPct" inputmode="decimal" autocomplete="off" required><span aria-hidden="true">%</span></span><small>Whichever is larger applies.</small></label></div>
 <div class="admin-grid three">${minutesField('duration','Round length')}${minutesField('extensionWindow','Extension window')}${minutesField('maxExtension','Maximum extension')}</div>
</div>
<p id="auction-policy-preview" class="policy-preview" aria-live="polite"></p>`;

const lockIcons=`<span class="lock-ico lock-ico-open" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.5-1.9"/></svg></span><span class="lock-ico lock-ico-closed" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg></span>`;
export const adminMarkup=`
<section id="admin" class="view" hidden aria-label="Registry administration">
 <div id="admin-readonly" class="admin-banner" hidden><div><strong>Read-only view</strong><p class="muted">Connect the registry wallet to change settings.</p></div><button id="admin-connect" type="button" class="primary">Connect wallet</button></div>
 <section class="workspace admin-overview" aria-labelledby="admin-overview-heading">
  <div class="section-heading"><div><h2 id="admin-overview-heading">Registry</h2><p id="registry-account" class="muted mono"></p></div><div class="collection-tools"><span id="admin-ledger" class="hint" role="status"></span><button id="read-settings" type="button" class="subtle icon-btn" aria-label="Refresh settings"><span aria-hidden="true">↻</span></button></div></div>
  <div id="admin-status" class="status-grid">${Array.from({length:6},()=>'<div class="status-tile"><span class="skeleton skel-line" style="width:60%"></span><span class="skeleton skel-line" style="width:80%;height:18px"></span></div>').join('')}</div>
  <details class="raw-state"><summary>Raw state</summary><pre id="registry-settings" aria-live="polite"></pre></details>
 </section>
 <div id="admin-panel" class="admin-panel" hidden>
  <nav class="record-nav admin-nav" aria-label="Admin sections"><a href="#admin-registration">Registration</a><a href="#admin-pricing-section">Pricing</a><a href="#admin-revenue-section">Revenue</a><a href="#admin-tld-section">TLDs</a><a href="#admin-auction-section">Auctions</a><a href="#admin-tools">Tools</a></nav>
  ${section('admin-registration','Registration','Pause stops new registrations. Existing names are unaffected.',`<div class="admin-toggle"><p id="admin-registration-state" class="admin-state">—</p><button id="admin-pause" type="button" class="subtle">Pause registration</button></div><form id="registration-locks"><fieldset class="lock-picker"><legend>Direct registration by length</legend><p class="field-note">Lock a length to hold its names back from direct registration — those are sold by auction instead. Names of 5 or more characters always register normally.</p><div class="lock-grid">${[1,2,3,4].map(n=>`<label class="lock-chip"><input type="checkbox" name="length" value="${n}">${lockIcons}<span class="lock-chip-text"><span class="lock-chip-name">${n} char${n>1?'s':''}</span><span class="lock-chip-state"></span></span></label>`).join('')}</div></fieldset><div class="button-row"><button class="primary">Review registration locks</button></div><small id="lock-support"></small></form>`)}
  ${section('admin-pricing-section','Pricing','Price per name, by label length.',`<form id="admin-pricing"><div class="admin-grid price-grid">${PRICE_TIERS.map((tier,i)=>xahField('p'+i,`${tier} char${tier==='1'?'':'s'}`)).join('')}</div><div class="button-row"><button class="primary">Review pricing</button></div></form>`)}
  ${section('admin-revenue-section','Revenue & referrals','Where payments go, and what referrers earn.',`<form id="admin-revenue"><label>Revenue destination<input name="destination" placeholder="r… (leave empty to keep revenue in the treasury)" autocomplete="off" spellcheck="false"></label><div class="button-row"><button class="primary">Review destination</button></div></form>
   <form id="admin-referral" class="admin-subform"><div class="admin-grid two"><label>Referral rate<span class="amount-shell"><input name="rate" inputmode="decimal" autocomplete="off" required><span aria-hidden="true">%</span></span><small>Share of each registration price paid to the referrer.</small></label>${xahField('budget','Referral budget','Total available for referral payouts.')}</div><div class="button-row"><button class="primary">Review referrals</button></div></form>`)}
  ${section('admin-tld-section','Name endings','Endings people can register under.',`<div id="admin-tld-list" class="tld-list"></div><form id="admin-tld" class="inline-form"><label>Ending<input name="tld" placeholder="xah" required pattern="[a-z0-9-]{1,16}" autocomplete="off" spellcheck="false"></label><div class="button-row"><button name="add" class="primary">Add ending</button><button name="remove" class="subtle danger">Remove ending</button></div></form>`)}
  ${section('admin-auction-section','Auction policy','Campaign window, opening prices and bidding rules for short names.',`<form id="auction-settings">${policyFields}<div class="button-row"><button class="primary">Review auction policy</button></div></form>`)}
  <section id="admin-tools" class="workspace admin-section" aria-labelledby="admin-tools-heading"><div class="section-heading"><div><h2 id="admin-tools-heading">Tools</h2><p class="muted">One-off registry actions.</p></div></div>
   <div class="admin-tools-grid">
    <form id="register-form" class="admin-tool is-primary"><h3>Register for a wallet</h3><p class="admin-tool-note">Mint a name straight into a recipient's wallet.</p><label>Name<input name="domain" required placeholder="example.xah" autocomplete="off" spellcheck="false"></label><label>Recipient wallet<input name="recipient" required placeholder="r…" autocomplete="off" spellcheck="false"></label><div class="button-row"><button class="primary">Register for recipient</button></div></form>
    <form id="uribase-form" class="admin-tool"><h3>Metadata URI base</h3><p class="admin-tool-note">Prefix used to build the metadata URL for future mints.</p><label>Base for future mints<input name="base" value="https://xrpdomains.xyz/api/nftdomains/metadata/" required type="url"></label><div class="button-row"><button class="subtle">Update URI base</button></div></form>
    <form id="admin-reset" class="admin-tool is-danger"><h3>Reset a profile</h3><p class="admin-tool-note">Clears every record on the name. This can't be undone.</p><label>Name<input name="name" required placeholder="example.xah" autocomplete="off" spellcheck="false"></label><div class="button-row"><button class="subtle danger">Reset profile</button></div></form>
   </div>
  </section>
 </div>
 <dialog id="admin-review" class="review-dialog" aria-labelledby="admin-review-title"><div class="dialog-heading"><h2 id="admin-review-title">Review change</h2></div><p id="admin-review-account" class="muted mono"></p><div class="review-scroll"><table class="review-table"><thead><tr><th scope="col">Setting</th><th scope="col">Current</th><th scope="col">New</th></tr></thead><tbody id="admin-review-rows"></tbody></table></div><p class="hint">Your wallet will ask you to sign one transaction.</p><div class="button-row"><button type="button" class="subtle" id="admin-review-cancel">Cancel</button><button type="button" class="primary" id="admin-review-confirm">Sign and submit</button></div></dialog>
</section>`;

/* ---------- unit conversions ---------- */
const pad=(n:number)=>String(n).padStart(2,'0');
export function toLocalInput(ledgerSeconds:string|bigint){const d=ledgerDate(ledgerSeconds);return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;}
export function fromLocalInput(value:string,label:string){const ms=new Date(value).getTime();if(!value||!Number.isFinite(ms))throw new Error(`Choose a date and time for ${label}.`);return String(Math.floor(ms/1000)-XAHAU_EPOCH);}
export function requireXah(raw:string,label:string,allowZero=false){const v=raw.trim();if(allowZero&&/^0+(\.0+)?$/.test(v))return 0n;const drops=parseXah(v);if(drops===null)throw new Error(`Enter ${label} in XAH (up to 6 decimals).`);return drops;}
function requireNumber(raw:string,label:string,max=Infinity){const n=Number(raw.trim());if(!raw.trim()||!Number.isFinite(n)||n<0||n>max)throw new Error(`Enter a valid ${label}.`);return n;}
const minutes=(seconds:number)=>String(+(seconds/60).toFixed(2));

/* ---------- auction policy ---------- */
export function readDraft(data:FormData):AuctionPolicy{
  const v=(name:string)=>String(data.get(name)??'');
  const lengthMask=data.getAll('length').reduce<number>((mask,n)=>mask|(1<<(Number(n)-1)),0);
  const windows=data.has('scheduled')?[1,2,3,4].map(n=>{
    if(!(lengthMask&(1<<(n-1))))return {opensAt:'0',closesAt:'0'};
    const opensAt=fromLocalInput(v('start'+n),n+'-character opening');
    const closesAt=fromLocalInput(v('end'+n),n+'-character closing');
    if(Number(opensAt)<0||Number(closesAt)>0xffffffff||Number(closesAt)<=Number(opensAt))throw new Error('Check the window for '+n+'-character names.');
    return {opensAt,closesAt};
  }):undefined;
  const enabled=windows?.filter((_,i)=>lengthMask&(1<<i));
  return {
    lengthMask,...(windows?{windows}:{}),
    opensAt:enabled?String(enabled.length?Math.min(...enabled.map(w=>Number(w.opensAt))):0):fromLocalInput(v('opensAt'),'campaign opens'),
    closesAt:enabled?String(enabled.length?Math.max(...enabled.map(w=>Number(w.closesAt))):1):fromLocalInput(v('closesAt'),'campaign closes'),
    openingDrops:[1,2,3,4].map(n=>String(requireXah(v('opening'+n),`the ${n}-character opening price`))),
    incrementDrops:String(requireXah(v('increment'),'the minimum raise')),
    incrementBps:Math.round(requireNumber(v('incrementPct'),'percentage raise (0–100)',100)*100),
    duration:Math.round(requireNumber(v('duration'),'round length')*60),
    extensionWindow:Math.round(requireNumber(v('extensionWindow'),'extension window')*60),
    maxExtension:Math.round(requireNumber(v('maxExtension'),'maximum extension')*60),
  };
}
export function fillDraft(form:HTMLFormElement,p:AuctionPolicy){
  const set=(name:string,value:string)=>{const input=form.querySelector<HTMLInputElement>(`[name="${name}"]`);if(input)input.value=value;};
  form.querySelectorAll<HTMLInputElement>('input[name="length"]').forEach(input=>{input.checked=!!(p.lengthMask&(1<<(Number(input.value)-1)));});
  for(let n=1;n<=4;n++){
    const w=p.windows?.[n-1]??p;
    set('start'+n,w.closesAt==='0'?'':toLocalInput(w.opensAt));
    set('end'+n,w.closesAt==='0'?'':toLocalInput(w.closesAt));
  }
  set('opensAt',toLocalInput(p.opensAt));set('closesAt',toLocalInput(p.closesAt));
  p.openingDrops.forEach((d,i)=>set('opening'+(i+1),xah(d,false)));
  set('increment',xah(p.incrementDrops,false));set('incrementPct',String(p.incrementBps/100));
  set('duration',minutes(p.duration));set('extensionWindow',minutes(p.extensionWindow));set('maxExtension',minutes(p.maxExtension));
}
export function policyPreview(p:AuctionPolicy){
  const lengths=[1,2,3,4].filter(n=>p.lengthMask&(1<<(n-1)));
  if(!lengths.length)return 'No lengths selected: new rounds stop. Running rounds keep their terms.';
  if(p.windows)return lengths.map(n=>n+' characters: '+ledgerDate(p.windows![n-1].opensAt).toLocaleString()+' – '+ledgerDate(p.windows![n-1].closesAt).toLocaleString()).join(' · ');
  const opening=lengths.map(n=>`${n}-char ${xah(p.openingDrops[n-1])}`).join(', ');
  return `Opens ${ledgerDate(p.opensAt).toLocaleString()} · closes ${ledgerDate(p.closesAt).toLocaleString()}. Opening prices: ${opening}. Rounds last ${formatDuration(p.duration)}; each bid beats the leader by ${xah(p.incrementDrops)} or ${p.incrementBps/100}%, whichever is more; a bid in the final ${formatDuration(p.extensionWindow)} extends the round, up to ${formatDuration(p.maxExtension)}.`;
}
/** Readable lines for the review dialog. */
export function policyRows(p:AuctionPolicy|null):[string,string][]{
  if(!p)return [['Policy','Not configured']];
  return [
    ['Lengths',[1,2,3,4].filter(n=>p.lengthMask&(1<<(n-1))).map(n=>n+' char').join(', ')||'None'],
    ['Opens',ledgerDate(p.opensAt).toLocaleString()],['Closes',ledgerDate(p.closesAt).toLocaleString()],
    ...[1,2,3,4].map(n=>[`Opening · ${n} char`,xah(p.openingDrops[n-1])] as [string,string]),
    ...(p.windows?p.windows.map((w,i)=>['Window · '+(i+1)+' char',(p.lengthMask&(1<<i))?ledgerDate(w.opensAt).toLocaleString()+' – '+ledgerDate(w.closesAt).toLocaleString():'Closed'] as [string,string]):[]),
    ['Minimum raise',xah(p.incrementDrops)],['Percentage raise',p.incrementBps/100+'%'],
    ['Round length',formatDuration(p.duration)],['Extension window',formatDuration(p.extensionWindow)],['Maximum extension',formatDuration(p.maxExtension)],
  ];
}

/* ---------- pricing ---------- */
export function pricingList(table:PriceTable|null){return PRICE_TIERS.map(t=>table?.prices[t]??null);}
export function fillPricing(form:HTMLFormElement,table:PriceTable|null){pricingList(table).forEach((d,i)=>{const input=form.querySelector<HTMLInputElement>(`[name="p${i}"]`);if(input)input.value=d===null?'':xah(d,false);});}
export function readPricing(data:FormData){return PRICE_TIERS.map((t,i)=>requireXah(String(data.get('p'+i)??''),`the ${t}-character price`,true));}
export const priceTierLabels=PRICE_TIERS.map(t=>t+' char'+(t==='1'?'':'s'));

/* ---------- overview ---------- */
export interface RegistrySettings{
  lockMask?:number;ledger:string;now:bigint|null;paused:boolean;pricing:PriceTable|null;revenue:string|null;uriBase:string|null;
  referralBps:number;referralBudget:bigint;auction:AuctionPolicy|null|'Unsupported';tlds:{tld:string;enabled:boolean}[];
}
const tile=(label:string,value:string,detail='',tone='')=>`<div class="status-tile"${tone?` data-tone="${tone}"`:''}><span>${label}</span><strong>${value}</strong>${detail?`<small>${detail}</small>`:''}</div>`;
const shortAddr=(s:string)=>s.length>16?s.slice(0,6)+'…'+s.slice(-6):s;
export function statusTiles(s:RegistrySettings,treasury:string){
  const prices=pricingList(s.pricing).filter((d):d is bigint=>d!==null);
  const lo=prices.length?prices.reduce((a,b)=>a<b?a:b):null,hi=prices.length?prices.reduce((a,b)=>a>b?a:b):null;
  const a=s.auction;
  const auctionState=a==='Unsupported'?['Not deployed','','neutral']:!a?['Not configured','','neutral']:!a.lengthMask?['Stopped','No lengths open','neutral']:
    a.windows?['Scheduled','Separate windows by length','neutral']:
    s.now!==null&&s.now<BigInt(a.opensAt)?['Upcoming','Opens '+ledgerDate(a.opensAt).toLocaleDateString(),'upcoming']:
    s.now!==null&&s.now>=BigInt(a.closesAt)?['Closed','Closed '+ledgerDate(a.closesAt).toLocaleDateString(),'neutral']:
    ['Open','Until '+ledgerDate(a.closesAt).toLocaleDateString(),'live'];
  let uriHost='Not set';try{if(s.uriBase)uriHost=new URL(s.uriBase).host;}catch{uriHost=s.uriBase??'Not set';}
  return [
    tile('Registration',s.paused?'Paused':'Live','',s.paused?'warning':'live'),
    tile('Pricing',lo===null?'Not set':lo===hi?xah(lo):`${xah(lo!,false)} – ${xah(hi!)}`,s.pricing?'10 length tiers':''),
    tile('Revenue to',esc(s.revenue&&s.revenue!==treasury?shortAddr(s.revenue):'Treasury')),
    tile('Referrals',s.referralBps?`${(s.referralBps/100).toLocaleString('en-US',{maximumFractionDigits:2})}%`:'Off',s.referralBps||s.referralBudget?'Budget '+xah(s.referralBudget):''),
    tile('Auctions',auctionState[0],esc(auctionState[1]),auctionState[2]),
    tile('Endings',esc(s.tlds.filter(t=>t.enabled).map(t=>'.'+t.tld).join(' ')||'None'),'Metadata · '+esc(uriHost)),
  ].join('');
}
export function tldChips(tlds:{tld:string;enabled:boolean}[]){
  return tlds.map(t=>`<span class="tld-chip" data-enabled="${t.enabled}">.${esc(t.tld)}<small>${t.enabled?'Enabled':'Disabled'}</small></span>`).join('')||'<p class="muted">No endings found.</p>';
}

/* ---------- review dialog ---------- */
export function reviewChange(title:string,account:string,rows:[string,string,string][]):Promise<boolean>{
  const dialog=document.querySelector<HTMLDialogElement>('#admin-review')!;
  dialog.querySelector('#admin-review-title')!.textContent=title;
  dialog.querySelector('#admin-review-account')!.textContent=account;
  dialog.querySelector('#admin-review-rows')!.innerHTML=rows.map(([k,a,b])=>`<tr${a!==b?' class="is-changed"':''}><th scope="row">${esc(k)}</th><td>${esc(a)}</td><td>${esc(b)}</td></tr>`).join('');
  return new Promise(resolve=>{
    const confirm=dialog.querySelector<HTMLButtonElement>('#admin-review-confirm')!,cancel=dialog.querySelector<HTMLButtonElement>('#admin-review-cancel')!;
    const done=(ok:boolean)=>{confirm.onclick=null;cancel.onclick=null;dialog.onclose=null;if(dialog.open)dialog.close();resolve(ok);};
    confirm.onclick=()=>done(true);cancel.onclick=()=>done(false);dialog.onclose=()=>done(false);
    dialog.showModal();confirm.focus();
  });
}
