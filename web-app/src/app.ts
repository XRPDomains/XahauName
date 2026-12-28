import {claimFinalizedAuction} from './auction-claim';
import {mountAuctionDirectory} from './auction-directory';
import {presetDrops,bidButtonLabel,renderRoundModal,auctionDomain,auctionState,renderAuctionCard,renderAuctionSkeleton,renderAuctionTerms,startCountdowns,parseXah,xah,labelLength,XAHAU_EPOCH,type AuctionFacts,type AuctionState} from './auction';
import {createRecentNames,defaultNameFilters,nameLengthRange,isNewName,selectOwnedNames,type NameFilters} from './names-collection';
import {connectedWalletView,parseRoute,routeHash,profileSections,type AppRoute,type ProfileSection} from './navigation';
import {nameCopy} from './ui-text';
import {appMarkup} from './app-markup';
import {createAiRecommend} from './ai-recommend';
import {ActivityHistory} from './activity';
import {readDraft,fillDraft,policyPreview,policyRows,fillPricing,readPricing,pricingList,priceTierLabels,statusTiles,tldChips,reviewChange,requireXah,type RegistrySettings} from './admin-policy';
import {encodeAuctionPolicy,XahauNameClient, createWalletKitRpcTransport, util, explainError as explainSdkError, normalizeDomainInput, type PortfolioSnapshot, type ProfileTextKey, type FullProfile, type RefundStatus, type RegistrationStatus, type TxResult} from '@xahauname/sdk';
import {evaluateProfileEdit} from './profile-editor';
import {resolveTransferRecipient,createTransferRecipientPreview,type TransferRecipient} from './transfer-recipient';
import {assertNetwork,createWalletSigner,MAX_FEE} from './wallet-signer';
import './styles.css';
import {XAMAN_CLIENT_ID,DEPLOYMENT,CHAIN} from './config';
import {NETWORKS,PROFILE_FIELDS,networkName,encodeAddress,decodeAddress,SOCIAL_KEYS,PROMOTED_TEXT_KEYS,CONTENTHASH_KEY,normalizeSocial,socialNetwork,validateContenthash,contenthashGateway} from './records';
import {fetchMetadata,metadataURL,mediaURL} from './metadata';
import {purchaseThenClaim} from './purchase';
import {decodeAccountID} from 'xahau';
import {applyRegistrationPrimary,type PrimaryOutcome} from './registration-primary';
import {connectThenPurchase} from './purchase-connection';
import {checkoutFromLedger,checkoutActions,canRetryDeclinedPayment,isUnstartedPurchase,isConfirmedFailure,definitiveWalletDecline,createPurchaseJournal,readRegistrationRefund,registrationFailureMessage,type CheckoutState,type PurchaseHint} from './registration-progress';
import {registrationProgress,registrationRefund,registrationSuccess} from './registration-view';
import {celebrateRegistration,clearCelebration} from './celebration';
import {domainCards,incomingDomainCards,outgoingDomainCards,addressRows,socialRows,profileFieldForms,profileReadonly,socialRowsReadonly,addressRowsReadonly,escapeHTML as esc} from './views';
import {createBalanceResolver} from './wallet-balance';
import {createIdentityResolver} from './wallet-identity';
import {enhanceDomainInputs,enhanceRegistrationInput} from './domain-input';
import {renderArtwork} from './artwork';
import {createNotifications,type NotificationTone,type NotificationAction} from './notifications';

function activityFailure(info:ReturnType<typeof explainSdkError>){
 return [...new Set([info.title,info.code,info.engineResult].filter(value=>value!==undefined))].join(' · ');
}
function explainError(error:unknown){const info=explainSdkError(error);return{...info,title:nameCopy(info.title),message:nameCopy(info.message)};}

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const short = (s: string) => s.length > 22 ? s.slice(0,10)+'…'+s.slice(-8) : s;
const amount = (drops: bigint|string) => {const n=BigInt(drops),fraction=(n%1000000n).toString().padStart(6,'0').replace(/0+$/,'');return `${n/1000000n}${fraction?'.'+fraction:''} XAH`;};
const explorer = (hash: string) => `${CHAIN.explorer}${encodeURIComponent(hash)}`;
el('app').innerHTML=appMarkup();


const reader = new XahauNameClient({...DEPLOYMENT,cacheTtlMs:0,connectionTimeoutMs:6000,connectionAttempts:2});
let readerConnection: Promise<void> | undefined;
const reconnectButton = document.createElement('button');
reconnectButton.type = 'button';reconnectButton.className = 'subtle';reconnectButton.textContent = 'Reconnect';reconnectButton.hidden = true;
el('connection-status').after(reconnectButton);
function connectionUnavailable(){el('connection-status').textContent=`${CHAIN.label} · Disconnected`;reconnectButton.hidden=false;}
reader.rawClient.on('disconnected',connectionUnavailable);
let writer: XahauNameClient | null = null, selected = '', profile: FullProfile | null = null, busy = false, checked: {name:string;status:RegistrationStatus;price:bigint;enabled:boolean;lengthLocked?:boolean;paused:boolean;refund?:RefundStatus|'unavailable'}|null = null, epoch=0,currentAction='';
const touchedProfileFields=new Set<string>();
function showTransferRecipient(recipient:TransferRecipient){const result=el('transfer-recipient-result');result.replaceChildren();const label=document.createElement('strong'),address=document.createElement('code');label.textContent=recipient.domain?'Current owner':'Recipient wallet';address.textContent=recipient.address;result.append(label,address);result.hidden=false;}
const recipientPreview=createTransferRecipientPreview(domain=>reader.read.getOwner({name:domain,bypassCache:true}),state=>{
 const result=el('transfer-recipient-result'),error=el('transfer-recipient-error'),input=el<HTMLInputElement>('transfer-recipient');
 result.classList.toggle('is-loading',state.status==='loading');result.hidden=state.status==='idle'||state.status==='error';error.hidden=state.status!=='error'||busy;
 input.setAttribute('aria-busy',String(state.status==='loading'));
 if(state.status==='loading')result.textContent='Checking recipient…';
 else if(state.status==='ready')showTransferRecipient(state.recipient);
 else if(state.status==='error'){result.replaceChildren();error.textContent=explainError(state.error).message;input.setAttribute('aria-invalid','true');}
 else result.replaceChildren();
 if(state.status!=='error')input.removeAttribute('aria-invalid');
});
function clearTransferRecipient(){recipientPreview.reset();el('transfer-submit').textContent='Create transfer offer';el('transfer-form').querySelectorAll<HTMLElement>(':scope > .field-error').forEach(error=>{error.hidden=true;error.textContent='';});}
document.querySelectorAll<HTMLAnchorElement>('.record-nav a').forEach(link=>{
 const section=Object.entries(profileSections).find(([,id])=>link.hash==='#'+id)?.[0] as ProfileSection;
 link.dataset.section=section;
 link.addEventListener('click',event=>{event.preventDefault();if(!selected||busy)return;const route:AppRoute={view:'profile-section',name:selected,section};writeRoute(route);scrollRoute(route);});
});
let ownedPortfolio:PortfolioSnapshot|null=null,portfolioRefreshPending=false;
const recentNames=(account:string)=>createRecentNames({getItem:key=>localStorage.getItem(key),setItem:(key,value)=>localStorage.setItem(key,value)},CHAIN.networkId+':'+DEPLOYMENT.treasury+':'+DEPLOYMENT.namespaceId+':'+account);
function requestPortfolioRefresh(){portfolioRefreshPending=true;if(busy||!writer||currentView!=='portfolio')return;portfolioRefreshPending=false;void run('Refresh names',refreshDomains);}
const activity=new ActivityHistory();
el('open-activity').onclick=()=>{const dialog=el<HTMLDialogElement>('activity-dialog');if(!dialog.open)dialog.showModal();};
el('close-activity').onclick=()=>el<HTMLDialogElement>('activity-dialog').close();
function log(label:string,result:string,hash?:string,details?:unknown) {activity.add({label,result,hash,details});el('activity-count').textContent=String(activity.size);el('activity-count').hidden=activity.size===0;el('activity-list').innerHTML=activity.recent().map(r=>`<article><div><strong>${esc(r.label)}</strong><span>${esc(r.result)}</span></div>${r.hash?`<a class="mono" href="${explorer(r.hash)}" target="_blank" rel="noreferrer">${esc(short(r.hash))} ↗</a>`:''}${r.details?`<details><summary>Technical details</summary><pre>${esc(JSON.stringify(r.details,(_k,v)=>typeof v==='bigint'?v.toString():v,2))}</pre></details>`:''}</article>`).join('');}
let kit!: ReturnType<typeof import('@xrpl-wallet-kit/client')['createWalletKit']>;
let walletReady: Promise<void> | undefined;
const walletHost=el('connect-wallet');
const walletFallback=document.createElement('button');
walletFallback.type='button';
walletFallback.className='subtle';
walletFallback.textContent='Connect Wallet';
walletHost.append(walletFallback);

function hasRememberedWallet(){
 // Wallet Kit 0.3.7 scopes its session by chain family and network id.
 // This is only a loading hint. Wallet Kit still verifies the restored session.
 try{return Boolean(localStorage.getItem('xrpl-wallet-kit.xahau.'+CHAIN.walletKitId+'.session'));}
 catch{return false;}
}

function ensureWallet(){
 return walletReady ??= initWallet().catch(error=>{
  walletFallback.disabled=false;
  walletFallback.textContent='Reload to reconnect';
  // A failed dynamic import can be cached until the document reloads.
  walletFallback.onclick=()=>location.reload();
  walletHost.replaceChildren(walletFallback);
  log('Load wallet','Wallet could not load',undefined,{technicalMessage:String(error)});
  throw new Error('Wallet could not load. Select Reload to reconnect.');
 });
}
walletFallback.onclick=()=>{
 walletFallback.disabled=true;
 walletFallback.textContent='Loading wallet…';
 void ensureWallet().then(()=>{if(!kit.manager.getAccount())kit.openModal();}).catch(error=>notice(error.message,'error'));
};
async function initWallet(){
 const {createWalletKit}=await import('@xrpl-wallet-kit/client');
 const xahauOptions = { feeStrategy: 'base' as const, request: createWalletKitRpcTransport(reader.rawClient, ready, CHAIN.walletKitId) };
 kit = createWalletKit({network:CHAIN.walletKitId,wallets:XAMAN_CLIENT_ID?['gemwallet','xyra','xaman']:['gemwallet','xyra'],xamanClientId:XAMAN_CLIENT_ID,autoReconnect:true,storage:'localStorage',identity:{web3Name:true,fallbackToAddress:true},preflight:{maxFeeDrops:MAX_FEE},transactionConfirmation:{enabled:false},accountStatus:{enabled:false},metadata:{name:'XahauName',description:'Manage names on '+CHAIN.label,url:location.origin},connectButton:{target:'#connect-wallet',showBalance:true,identityResolver:createIdentityResolver(reader,address=>ownedPortfolio?.address===address?ownedPortfolio.primary??undefined:undefined),balanceResolver:createBalanceResolver(reader,ready)},xahau:xahauOptions,ui:{mode:'dark',toast:false}});
 walletFallback.remove();
 wireKit();
}
const notifications=createNotifications();
const purchaseJournal=createPurchaseJournal({getItem:key=>localStorage.getItem(key),setItem:(key,value)=>localStorage.setItem(key,value)},CHAIN.networkId+':'+DEPLOYMENT.treasury+':'+DEPLOYMENT.namespaceId);
let checkout:CheckoutState|null=null,activePurchase:PurchaseHint|null=null,currentInline=false;
let activeInboxClaim:string|null=null;
let completedRegistration:{name:string;claimHash:string;primary?:PrimaryOutcome}|null=null;
let registrationSetPrimary=false,activeRegistrationPrimary:{name:string;account:string}|null=null;
const dismissedPurchases=new Set<string>();
const hintFor=(name:string)=>dismissedPurchases.has(name)?null:activePurchase?.name===name?activePurchase:purchaseJournal.get(name);
function rememberPurchase(hint:PurchaseHint){try{purchaseJournal.save(hint);}catch(error){throw Object.assign(new Error((error as Error)?.message?.includes('previous purchases')?'Check previous purchase statuses before starting another.':'Allow browser storage to keep your purchase progress, then try again.'),{code:'INVALID_ARGUMENT',cause:error});}dismissedPurchases.delete(hint.name);activePurchase=hint;}
function observePurchase(hint:PurchaseHint){dismissedPurchases.delete(hint.name);activePurchase=hint;try{purchaseJournal.save(hint);}catch{log('Purchase tracking','Keep the transaction hash',hint.claimHash??hint.paymentHash);}}
function forgetPurchase(name:string){if(activePurchase?.name===name)activePurchase=null;try{purchaseJournal.clear(name);dismissedPurchases.delete(name);}catch{if(dismissedPurchases.size>=128)dismissedPurchases.delete(dismissedPurchases.values().next().value!);dismissedPurchases.add(name);}}
function claimCheckDetails(error:unknown){
 const {code,details}=(error as {code?:string;details?:RegistrationStatus})??{};
 if(!details||!['NOT_CLAIMABLE','NOT_RECIPIENT'].includes(code??'')||!details.domain)return {};
 const {domain,stage,ledgerHash,uritokenId,recipient,tokenOwner,offerHash}=details;
 return {claimCheck:{domain,stage,ledgerHash,uritokenId,recipient,tokenOwner,offerHash}};
}
function registrationSigning(transactionType:string){
 recordSigningIntent();
 if(transactionType==='Payment'||transactionType==='URITokenBuy')log(transactionType,'Requested wallet signature');
}
function recordSigningIntent(){
 if(activeRegistrationPrimary){const c=writeClient();if(disposed||queuedRoute||c.signerAddress!==activeRegistrationPrimary.account||kit.manager.getAccount()?.address!==activeRegistrationPrimary.account)throw new Error('Primary update paused because the wallet or page changed.');assertNetwork(kit.manager,activeRegistrationPrimary.account);return;}
 if(activeInboxClaim){if(disposed||queuedRoute)throw new Error('Claim paused because the page changed. Check status before continuing.');const hint=hintFor(activeInboxClaim);if(hint)rememberPurchase({...hint,claimStarted:true});return;}
 if(!currentInline||!['Buy & claim name','Accept name','Continue registration'].includes(currentAction))return;
 if(disposed||queuedRoute||currentView!=='discover'||!checked||!checkout)throw new Error('Registration paused because the page changed. Check status before continuing.');
 const hint=hintFor(checked.name);if(!hint)throw new Error('Purchase tracking is missing. Check status before signing.');
 rememberPurchase({...hint,...(checkout.step===2?{claimStarted:true}:{paymentStarted:true})});
}
function registrationSubmitted(hash:string){
 if(activeRegistrationPrimary){log('Primary update submitted','submitted',hash);if(checkout?.step===3)setCheckout({...checkout,phase:'primary-confirming',message:'Name claimed. Confirming your primary update on the ledger…'});return;}
 if(!checked||!checkout||!/^[a-f0-9]{64}$/i.test(hash))return;const hint=hintFor(checked.name);if(!hint)return;
 const claim=checkout.step===2;observePurchase({...hint,...(claim?{claimHash:hash}:{paymentHash:hash})});
 setCheckout({...checkout,phase:claim?'claim-confirming':'payment-confirming',message:claim?'Confirming ownership on the ledger…':'Confirming your payment on the ledger…',...(claim?{claimHash:hash}:{paymentHash:hash})});
}
function notice(message:string,tone:NotificationTone='success',action?:NotificationAction){notifications.show(message,tone,action);}
let actionDomain='';
let currentView="discover",lastRouteURL='',queuedRoute:AppRoute|null=null,profileRequest=0,disposed=false;
let registrationReferral: string | undefined;
function writeRoute(route:AppRoute,mode:'push'|'replace'='push'){
 const url=new URL(location.href);url.hash=routeHash(route.view==='discover'&&!route.section&&registrationReferral?{...route,referral:registrationReferral}:route);url.searchParams.delete('domain');
 if(url.href!==location.href)history[mode==='push'?'pushState':'replaceState'](null,'',url);
 lastRouteURL=location.href;
}
function scrollRoute(route:AppRoute){
 document.querySelectorAll<HTMLAnchorElement>('.record-nav a').forEach(link=>{
  if(route.view!=='profile-section')return;
  link.href=routeHash({view:'profile-section',name:route.name,section:link.dataset.section as ProfileSection});
  if(link.dataset.section===(route.section??'addresses'))link.setAttribute('aria-current','location');else link.removeAttribute('aria-current');
 });
 if(route.view==='profile-section'){
  const pane=profileSections[route.section??'addresses'];
  document.querySelector<HTMLElement>('.profile-records')?.setAttribute('data-tab',pane);
  const advanced=el('advanced');if(advanced instanceof HTMLDetailsElement)advanced.open=pane==='advanced';
  return;
 }
 const id=route.view==='portfolio'&&route.section==='claims'?'incoming-section':null;
 if(!id)return;const target=el(id);if(target instanceof HTMLDetailsElement)target.open=true;
 requestAnimationFrame(()=>{if(disposed||!target.isConnected||queuedRoute||routeHash(parseRoute(location.hash)??{view:'discover'})!==routeHash(route))return;target.scrollIntoView({block:'start'});});
}
async function applyRoute(route:AppRoute){
 if(disposed)return;for(const id of ['activity-dialog','domain-action-dialog']){const dialog=el<HTMLDialogElement>(id);if(dialog.open)dialog.close();}
 if(busy){queuedRoute=route;if(currentAction==='Buy & claim name'&&kit?.modal?.isOpen())kit.closeModal();return;}
 if(route.view==='profile-section'){
  if(currentView==='profile-section'&&selected===route.name&&profile){scrollRoute(route);return;}
  await run('Load profile',()=>loadProfile(route.name,'none',route.section));return;
 }
 if(route.view==='discover')registrationReferral=route.referral;
 view(route.view,true,true,'none');scrollRoute(route);
 if(route.view==='auction'){if(route.name){modalOpenMode=false;showRound(route.name+'.xah',false);}else clearAuctionSelection();}
 if(route.view==='discover'&&route.query){resetDiscovery(false);prefillRegistration(route.query);}
}
function followLocation(){if(lastRouteURL===location.href)return;lastRouteURL=location.href;const route=parseRoute(location.hash);if(!route){writeRoute({view:'discover'},'replace');void applyRoute({view:'discover'});return;}void applyRoute(route);}
window.addEventListener('popstate',followLocation);window.addEventListener('hashchange',followLocation);
function view(name:string,focus=true,refresh=true,historyMode:'push'|'replace'|'none'='push'){currentView=name;el('main-content').dataset.view=name;el('page-eyebrow').hidden=false;for(const v of ['portfolio','discover','profile-section','auction','admin'])el(v).hidden=v!==name;document.querySelectorAll<HTMLElement>('.nav').forEach(n=>{const active=n.dataset.view===(name==='profile-section'?'portfolio':name);n.classList.toggle('active',active);if(active)n.setAttribute('aria-current','page');else n.removeAttribute('aria-current');});el('page-eyebrow').textContent=name==='profile-section'?'NAME PROFILE':'NAME MANAGER';el('page-heading').textContent=name==='discover'?'Find a name':name==='admin'?'Registry administration':name==='auction'?'Auctions':name==='profile-section'?selected:'My names';el('page-description').textContent=name==='discover'?'One name for your wallet, profile, and links.':name==='admin'?'Review registration settings and auction policy.':name==='auction'?'Names of one to four characters are sold by open bidding.':name==='profile-section'?'Addresses, profile, and settings.':'Manage your on-chain identity.';el('find-domain').hidden=name!=='portfolio';el('close-profile').hidden=name!=='profile-section';const route:AppRoute=name==='profile-section'?{view:'profile-section',name:selected}:name==='admin'?{view:'admin'}:name==='auction'?{view:'auction'}:name==='portfolio'?{view:'portfolio'}:{view:'discover'};if(historyMode!=='none')writeRoute(route,historyMode);if(name==='profile-section')scrollRoute(route);if(focus)el('page-heading').focus({preventScroll:true});if(name==='portfolio'){if(writer){if(!ownedPortfolio)showPortfolioLoading();if(refresh)requestPortfolioRefresh();}else listenPortfolio();}onViewShown(name);}
document.querySelectorAll<HTMLButtonElement>('button[data-view]').forEach(n=>n.addEventListener('click',()=>{const target=n.getAttribute('data-view')!;view(target);if(target==='auction')clearAuctionSelection();}));
function canonical(input:string){return normalizeDomainInput(input);}
const auctionHint=document.createElement('a');auctionHint.className='auction-search-hint';auctionHint.hidden=true;el('search-result').before(auctionHint);
let hintReq=0;let hintTimer:ReturnType<typeof setTimeout>|undefined;
function hintGo(domain:string){auctionHint.removeAttribute('href');auctionHint.classList.add('is-actionable');auctionHint.onclick=e=>{if(e.metaKey||e.ctrlKey||e.shiftKey||e.button!==0)return;e.preventDefault();selectAuction(domain,false);};}
function renderHint(v:AuctionSnapshot){
 const label=v.domain.slice(0,-4),badge=(tone:string,text:string)=>`<span class="auction-badge" data-tone="${tone}">${text}</span>`,cta=(t:string)=>`<span class="auction-search-hint-cta">${t} <span aria-hidden="true">→</span></span>`;
 auctionHint.className='auction-search-hint';
 switch(v.state.kind){
  case 'registered':
   auctionHint.href=routeHash({view:'profile-section',name:v.domain});auctionHint.onclick=null;
   auctionHint.innerHTML=badge('neutral','Taken')+`<span><strong>${esc(label)}.xah</strong> is already registered.</span>`+cta('View profile');break;
  case 'live':
   hintGo(v.domain);
   auctionHint.innerHTML=badge(v.state.ending?'ending':'live',v.state.ending?'Ending soon':'Live')+`<span><strong>${esc(label)}.xah</strong> is being auctioned · leading ${esc(xah(v.state.round.leadingDrops))}.</span>`+cta('View auction');break;
  case 'open':
   hintGo(v.domain);
   auctionHint.innerHTML=badge('live','Open for bids')+`<span><strong>${esc(label)}.xah</strong> — bidding opens from ${esc(xah(v.state.opening))}.</span>`+cta('Open auction');break;
  case 'upcoming':
   hintGo(v.domain);
   auctionHint.innerHTML=badge('upcoming','Opens soon')+`<span><strong>${esc(label)}.xah</strong> is reserved for auction.</span>`+cta('View auction');break;
  default:
   auctionHint.hidden=true;return;
 }
 auctionHint.hidden=false;
}
function updateAuctionHint(){
 const label=el<HTMLInputElement>('search-name').value.trim().toLowerCase().replace(/\.xah$/,'');
 window.clearTimeout(hintTimer);
 if(!reader.auction.supported||!/^[a-z0-9](?:[a-z0-9-]{0,2}[a-z0-9])?$/.test(label)){auctionHint.hidden=true;++hintReq;return;}
 const full=label+'.xah',req=++hintReq;
 auctionHint.hidden=false;auctionHint.className='auction-search-hint is-checking';auctionHint.removeAttribute('href');
 auctionHint.onclick=e=>{if(e.metaKey||e.ctrlKey||e.shiftKey||e.button!==0)return;e.preventDefault();selectAuction(full,false);};
 auctionHint.innerHTML=`<span class="auction-badge" data-tone="neutral">Short name</span><span>Checking <strong>${esc(label)}.xah</strong>…</span>`;
 hintTimer=setTimeout(()=>{void readAuction(full).then(v=>{if(req===hintReq&&el<HTMLInputElement>('search-name').value.trim().toLowerCase().replace(/\.xah$/,'')===label)renderHint(v);}).catch(()=>{});},450);
}
el('search-name').addEventListener('input',()=>{updateAuctionHint();checked=null;checkout=null;completedRegistration=null;registrationSetPrimary=false;el('search-result').replaceChildren();notifications.dismiss();});
const searchInput=el<HTMLInputElement>('search-name');
const registrationInput=enhanceRegistrationInput(searchInput);
const searchShell=searchInput.closest('.domain-input-shell');
const searchClear=document.createElement('button');searchClear.type='button';searchClear.className='input-clear';searchClear.setAttribute('aria-label','Clear name');searchClear.innerHTML='<span aria-hidden="true">\u00d7</span>';searchClear.hidden=!searchInput.value;
searchShell?.insertBefore(searchClear,searchShell.querySelector('.domain-input-suffix'));
searchInput.addEventListener('input',()=>{searchClear.hidden=!searchInput.value;});
searchClear.addEventListener('click',()=>clearSearch());
const aiRecommend=createAiRecommend({container:el('ai-recommend'),tld:'xah',onPick:picked=>{const base=picked.replace(/\.xah$/i,'');searchInput.value=base;searchClear.hidden=!base;const name=validatedSearchName();if(name!==null)void run('Check availability',()=>checkName(name),undefined,true);else searchInput.focus();}});
searchInput.addEventListener('input',e=>{if(e.isTrusted)aiRecommend.clear();});
const PORTFOLIO_EMPTY=el('domain-list').innerHTML;
const PORTFOLIO_LOADING=[46,54,40,50].map(w=>'<article class="domain-row owned-domain is-skeleton" aria-hidden="true"><div class="domain-open"><span class="skeleton skel-symbol"></span><span class="domain-label"><span class="skeleton skel-line" style="width:'+w+'%"></span></span></div><div class="domain-actions"><span class="skeleton skel-btn"></span></div></article>').join('');
let portfolioGrace:ReturnType<typeof setTimeout>|undefined;
function clearPortfolioGrace(){if(portfolioGrace!==undefined){clearTimeout(portfolioGrace);portfolioGrace=undefined;}}
function showPortfolioLoading(){clearPortfolioGrace();const l=el('domain-list');if(l)l.innerHTML=PORTFOLIO_LOADING;}
function listenPortfolio(){showPortfolioLoading();portfolioGrace=setTimeout(()=>{portfolioGrace=undefined;if(!writer&&currentView==='portfolio'&&!ownedPortfolio){const l=el('domain-list');if(l)l.innerHTML=PORTFOLIO_EMPTY;}},2500);}
function showSearchInputError(message=''){
 const error=el('search-input-error');
 error.textContent=message;
 error.hidden=!message;
 searchInput.setAttribute('aria-describedby',message?'search-label-help search-input-error':'search-label-help');
 if(message)searchInput.setAttribute('aria-invalid','true');
 else searchInput.removeAttribute('aria-invalid');
}
function validatedSearchName(){
 try{
  const name=registrationInput.name();
  showSearchInputError();
  return name;
 }catch(error){
  showSearchInputError(searchInput.value?explainError(error).message:'Enter a name to check availability.');
  return null;
 }
}
function prefillRegistration(candidate:string){
 try{registrationInput.setDomain(candidate);updateAuctionHint();el<HTMLFormElement>('search-form').requestSubmit();}
 catch(error){notice(explainError(error).message,'error');}
}
searchInput.addEventListener('input',()=>{
 showSearchInputError();
});
searchInput.addEventListener('blur',()=>{
 if(searchInput.value&&!busy)validatedSearchName();
});
searchInput.addEventListener('invalid',event=>{
 event.preventDefault();
 showSearchInputError('Enter a name to check availability.');
 searchInput.focus();
});
enhanceDomainInputs([el<HTMLFormElement>('register-form').querySelector<HTMLInputElement>('[name="domain"]')!]);
function writeClient(){if(!writer)throw new Error(`Connect a ${CHAIN.label} wallet to continue.`);assertNetwork(kit.manager,writer.signerAddress??undefined);return writer;}
function updateActions(){const primaryOption=el<HTMLInputElement>('registration-set-primary');if(primaryOption)primaryOption.disabled=busy;el('admin-panel').hidden=writer?.signerAddress!==DEPLOYMENT.treasury;const own=!!writer&&profile?.owner===writer.signerAddress;document.querySelectorAll<HTMLElement>('.owner-action').forEach(n=>n.hidden=!own);el<HTMLButtonElement>('refresh-domains').disabled=!writer;el<HTMLInputElement>('search-name').readOnly=busy&&['Buy & claim name','Accept name','Continue registration'].includes(currentAction);updateProfileState();}
/** T1: reuse the existing /api/domains/add2Queue endpoint (chain-aware, rate-limited) to signal a paid .xah mint; the server sends the Telegram report. Fire-and-forget. */
function notifyMint(name:string,buyer:string,priceDrops:bigint,txHash:string){try{const q=new URLSearchParams({domain:name,chain:'xah',price:amount(priceDrops),buyer,tx:txHash,network:CHAIN.label});void fetch('/api/domains/add2Queue?'+q.toString(),{method:'GET',keepalive:true,mode:'cors',credentials:'omit'}).catch(()=>{});}catch{/* never block the purchase flow */}}
let lastActionButton:HTMLButtonElement|null=null,lastActionAt=0;
document.addEventListener('click',event=>{const b=(event.target as HTMLElement)?.closest?.('button');if(b&&!b.matches('.nav,.domain-open,.ai-rec-card,.manage-domain')){lastActionButton=b as HTMLButtonElement;lastActionAt=Date.now();}},true);
function progress(message:string){notice(message,'waiting');}
// Navigation / background-read operations: no 'working…' or 'done' toast (only real errors
// surface). Transactions and form submits keep their progress + success/failure toasts.
const QUIET_RUN=new Set(['Load names','Load profile','Refresh names','Reconnect to ledger','Check refund','Check registration status','Check auction','Check name','Check refund credit','Read registry settings']);
async function run(label:string,fn:()=>Promise<unknown>,errorTarget?:HTMLElement,inline=false){
 if(busy)return;busy=true;currentAction=label;currentInline=inline;const actionBtn=(Date.now()-lastActionAt<1200)?lastActionButton:null;lastActionButton=null;if(actionBtn){actionBtn.classList.add('is-loading');actionBtn.disabled=true;}updateActions();el('notice').hidden=true;el('notice').setAttribute('aria-busy','true');if(!QUIET_RUN.has(label))progress(label+'…');
 try{const r:any=await fn();if(r?.txHash)log(label,r.engineResult,r.txHash,r.hookExecutions??r.rawMeta);if(!inline&&!QUIET_RUN.has(label))notice(r?.message??label+' completed.',r?.warning?'warning':'success');return r;}
 catch(e:any){const info=explainError(e);log(label,activityFailure(info),info.txHash,{...info,technicalMessage:e?.message,hookExecutions:e?.details?.hookExecutions,...claimCheckDetails(e)});if(errorTarget&&info.stage==='validation'){errorTarget.textContent=info.message;errorTarget.hidden=false;}else notice(info.message,info.stage==='confirmation'?'warning':'error',info.stage==='connection'?{label:'Retry connection',run:()=>reconnectButton.click()}:undefined);}
 finally{busy=false;currentAction='';currentInline=false;if(actionBtn){actionBtn.classList.remove('is-loading');actionBtn.disabled=false;}notifications.clearWaiting();if(kit?.manager.getAccount()&&reader.isConnected())void kit.refreshBalance();el('notice').removeAttribute('aria-busy');updateActions();if(inline){renderRegistration();if(completedRegistration&&['Buy & claim name','Accept name','Continue registration'].includes(label))el('registration-success-title')?.focus();}if(queuedRoute){const next=queuedRoute;queuedRoute=null;queueMicrotask(()=>void applyRoute(next));}else if(portfolioRefreshPending&&writer&&currentView==='portfolio')queueMicrotask(requestPortfolioRefresh);}
}
function form(id:string,fn:(data:FormData)=>Promise<unknown>,validate?:()=>boolean,inline=false){const f=el<HTMLFormElement>(id);const error=document.createElement('p');error.className='field-error';error.hidden=true;error.setAttribute('role','alert');const actions=f.querySelector('.transfer-actions');if(actions)actions.before(error);else f.append(error);f.addEventListener('submit',e=>{e.preventDefault();error.hidden=true;if(validate&&!validate())return;const submitter=(e as SubmitEvent).submitter as HTMLButtonElement|null;void run(submitter?.textContent??f.querySelector<HTMLButtonElement>('button[type=submit],button:not([type])')?.textContent??'Save',()=>fn(new FormData(f)),error,inline);});}
async function ready(){
 if(readerConnection)return readerConnection;
 if(reader.isConnected())return;
 reconnectButton.disabled=true;el('connection-status').textContent=`Connecting to ${CHAIN.label}…`;
 readerConnection=reader.connect().then(()=>{el('connection-status').textContent=`${CHAIN.label} · Network ${CHAIN.networkId}`;reconnectButton.hidden=true;},error=>{connectionUnavailable();throw error;});
 try{await readerConnection;}finally{readerConnection=undefined;reconnectButton.disabled=false;}
}
reconnectButton.onclick=()=>void run('Reconnect to ledger',async()=>{await ready();await ensureWallet();if(kit.manager.getAccount()&&!writer)await connectWriter();});
async function connectWriter(){
 const generation=++epoch;await ready();if(generation!==epoch)return;
 const signer=createWalletSigner(kit.manager,{request:async request=>{await ready();return reader.rawClient.request(request);}},(hash,engineResult)=>{log(engineResult==='terQUEUED'?'Queued — awaiting validation':'Submitted — awaiting validation',engineResult??'submitted',hash);if(activeInboxClaim&&!activeRegistrationPrimary){const hint=hintFor(activeInboxClaim);if(hint)observePurchase({...hint,claimStarted:true,claimHash:hash});}if(currentInline&&['Buy & claim name','Accept name','Continue registration'].includes(currentAction))registrationSubmitted(hash);else progress('Confirming transaction…');},result=>{kit.manager.addTransaction({hash:result.txHash,status:result.engineResult==='tesSUCCESS'?'confirmed':'failed',result,confirmedAt:Date.now()});},registrationSigning);
 reader.setSigner(signer);writer=reader;
 const destination=connectedWalletView(currentView,!!(checked||checkout||completedRegistration||el<HTMLInputElement>('search-name').value.trim()));
 if(destination!==currentView)view(destination,false,false);
 if(currentView==='portfolio'){portfolioRefreshPending=false;await refreshDomains();}void kit.refreshBalance();if(selected&&currentView==='profile-section'){const route=parseRoute(location.hash);await loadProfile(selected,'none',route?.view==='profile-section'&&route.name===selected?route.section:undefined);}if(currentView==='discover')renderRegistration();onWalletChangeForPages();
}
let walletSyncTimer:ReturnType<typeof setTimeout>|undefined;
function syncWallet(){if(walletSyncTimer!==undefined)return;const attempt=()=>{walletSyncTimer=undefined;if(!kit.manager.getAccount())return;if(busy){walletSyncTimer=setTimeout(attempt,200);return;}void run('Connect wallet',connectWriter,undefined,currentView==='discover');};attempt();}
function wireKit(){
kit.manager.on('connected',syncWallet);
kit.manager.on('accountChanged',syncWallet);
kit.manager.on('disconnected',()=>{if(walletSyncTimer!==undefined){clearTimeout(walletSyncTimer);walletSyncTimer=undefined;}el('incoming-section').hidden=true;el('incoming-list').replaceChildren();el('outgoing-section').hidden=true;el('outgoing-list').replaceChildren();epoch++;incomingController?.abort();writer=null;ownedPortfolio=null;el('names-toolbar').hidden=true;reader.setSigner(null);el('domain-count').textContent='—';el('wallet-caption').textContent='Connect your wallet to view your names.';el('domain-list').innerHTML='<div class="empty"><h3>Wallet disconnected.</h3><p>Reconnect to manage your names.</p></div>';if(currentView==='portfolio')view('discover',false);updateActions();});
kit.manager.on('networkChanged',()=>{try{assertNetwork(kit.manager);}catch(e:any){el('incoming-section').hidden=true;el('incoming-list').replaceChildren();el('outgoing-section').hidden=true;el('outgoing-list').replaceChildren();writer=null;ownedPortfolio=null;el('names-toolbar').hidden=true;reader.setSigner(null);epoch++;incomingController?.abort();notice(e.message,'error');updateActions();}});
kit.manager.on('error',({error}:any)=>{const info=explainError(error);if(info.stage==='connection'){connectionUnavailable();return;}notice(info.message,'error');});
kit.manager.on('disconnected',()=>{renderRegistration();onWalletChangeForPages();});
kit.manager.on('networkChanged',()=>renderRegistration());
}
if(hasRememberedWallet())void ensureWallet().catch(()=>{});
let portfolioRequest=0,incomingController:AbortController|undefined;
async function refreshDomains(){clearPortfolioGrace();
 if(!writer){await ensureWallet();kit.openModal();return;}await ready();const c=writeClient(),account=c.signerAddress!,generation=epoch,request=++portfolioRequest;incomingController?.abort();
 const portfolio=await c.getPortfolio(account,{bypassCache:true});if(generation!==epoch||request!==portfolioRequest)return;
 const previous=ownedPortfolio?.address===account?new Set(ownedPortfolio.domains.map(record=>record.domain)):null;if(previous)for(const record of portfolio.domains)if(!previous.has(record.domain))recentNames(account).mark(record.domain);
 ownedPortfolio=portfolio;const names=portfolio.domains.map(record=>record.domain),opts={ledgerHash:portfolio.ledgerHash,bypassCache:true};
 el('domain-count').textContent=String(names.length);el('wallet-caption').textContent=short(account)+(portfolio.primary?' · '+portfolio.primary:'');renderOwnedCollection(true);
 const sent=portfolio.domains.filter(record=>record.pendingTransfer);el('outgoing-section').hidden=!sent.length;el('outgoing-count').textContent=String(sent.length);el('outgoing-list').innerHTML=outgoingDomainCards(sent);

 const current=()=>generation===epoch&&request===portfolioRequest;
 const controller=new AbortController();incomingController=controller;
 void (async()=>{try{const incoming=await c.listIncomingDomains(account,{...opts,signal:controller.signal});if(!current())return;const offers=incoming.offers;el('incoming-section').hidden=!offers.length;el('incoming-count').textContent=String(offers.length);el('incoming-list').innerHTML=incomingDomainCards(offers,new Set(offers.filter(offer=>{const hint=hintFor(offer.domain);return hint?.claimStarted||hint?.claimHash;}).map(offer=>offer.domain)));const route=parseRoute(location.hash);if(route?.view==='portfolio'&&route.section==='claims'){if(offers.length)scrollRoute(route);else if(!busy)notice('No claim offers found for this wallet. Switch to the recipient wallet or refresh.','info');}let cursor=0;const enrich=async()=>{while(cursor<offers.length){const offer=offers[cursor++];if(!current())return;const target=Array.from(el('incoming-list').querySelectorAll<HTMLElement>('[data-art-domain]')).find(n=>n.dataset.artDomain===offer.domain);if(target)await hydrateArtwork(offer.domain,target,opts,offer.uri);}};void Promise.allSettled([enrich(),enrich(),enrich()]);}catch(error){if(!current())return;if(!busy)notice('Incoming offers could not be refreshed. Use Refresh to try again.','warning');log('Incoming offers','Refresh pending',undefined,{technicalMessage:String((error as Error)?.message??error)});}})();
 void (async()=>{let cursor=0;
  const enrich=async()=>{while(cursor<portfolio.domains.length){const record=portfolio.domains[cursor++];if(!current())return;const target=Array.from(el('domain-list').querySelectorAll<HTMLElement>('[data-art-domain]')).find(n=>n.dataset.artDomain===record.domain);if(target)await hydrateArtwork(record.domain,target,opts,record.uri);}};await Promise.allSettled([enrich(),enrich(),enrich()]);})().catch(()=>{});
}

function displayAddr(ct:number,b:Buffer){return decodeAddress(ct,b).value;}
function skelProfileRows(n:number){let o='';for(let i=0;i<n;i++)o+='<div class="record network-record"><span class="skeleton skel-symbol" style="width:40px;height:40px"></span><div><span class="skeleton skel-line" style="width:'+(32+i*9)+'%;height:14px"></span></div></div>';return o;}
// Profile skeleton: switch to the profile view immediately with placeholder records so the
// form keeps its shape while getProfile resolves. Only on a genuine navigation to another
// (owned/claimed) name, never on a same-name refresh (would flash on every save).
function showProfileSkeleton(name:string){
 currentView='profile-section';el('main-content').dataset.view='profile-section';
 for(const v of ['portfolio','discover','profile-section','auction','admin'])el(v).hidden=v!=='profile-section';
 el('page-eyebrow').hidden=false;el('page-eyebrow').textContent='NAME PROFILE';
 el('page-heading').textContent=name;el('page-description').textContent='Addresses, profile, and settings.';
 el('close-profile').hidden=false;el('find-domain').hidden=true;
 el('identity-name').textContent=name;el('domain-monogram').textContent=name[0]||'';el('identity-status').textContent='Loading\u2026';
 const line=(w:number)=>'<span class="skeleton skel-line" style="width:'+w+'%;height:13px"></span>';
 ([['profile-owner',70],['profile-primary',45],['profile-lock',55],['profile-owner-full',90],['profile-token',85],['profile-uri',80]] as [string,number][]).forEach(([id,w])=>{el(id).innerHTML=line(w);});
 document.querySelector('.profile-records')?.setAttribute('data-tab','wallet-records');
 el('address-list').innerHTML=skelProfileRows(3);el('social-list').innerHTML=skelProfileRows(3);el('profile-fields').innerHTML='';el('text-list').innerHTML='';
 try{window.scrollTo({top:0});}catch{}
}
async function loadProfile(name:string,historyMode:'push'|'none'='push',section?:ProfileSection){
 const request=++profileRequest,generation=epoch;if(selected!==name&&(currentView==='portfolio'||currentView==='profile-section'))showProfileSkeleton(name);await ready();
 let snapshot;
 try {
  snapshot=await reader.read.getProfile({name});
 } catch(error) {
  if(generation!==epoch||request!==profileRequest||queuedRoute)return;
  if((error as {code?:string})?.code==='OWNERSHIP_MISMATCH'){
   profile=null;
   selected='';
   el('profile-section').hidden=true;
  }
  throw error;
 }
 const p=snapshot?.profile??null;if(generation!==epoch||request!==profileRequest||queuedRoute)return;selected=name;profile=p;
 if(!p){el('profile-section').hidden=true;throw new Error('This name has not been claimed yet. Use “Check availability” to inspect its pending status or offer.');}
 view('profile-section',false,false,historyMode);if(section&&historyMode==='push')writeRoute({view:'profile-section',name,section});el('profile-name').textContent=name;el('identity-name').textContent=name;el('domain-monogram').textContent=name[0];el('identity-status').textContent=p.owner===writer?.signerAddress?'Your name':'Public profile';el('profile-owner').textContent=short(p.owner);el('profile-owner').title=p.owner;el('profile-owner-full').textContent=p.owner;el('copy-owner').textContent='Copy';el('profile-primary').textContent=p.primary?'Primary':'Not set';el('profile-lock').textContent=p.locked?'Legacy locked profile':'Editable';
 const {tokenId,uri,transferOffer,ledgerHash}=snapshot!;el('profile-token').textContent=tokenId;el('transfer-claim').hidden=!(writer&&transferOffer?.destination===writer.signerAddress&&transferOffer?.amountDrops==='0'&&p.owner!==writer.signerAddress);
 el('profile-uri').textContent=uri;void hydrateArtwork(name,el('profile-art'),{ledgerHash,bypassCache:true,profileAvatar:p.texts.avatar??null},uri);el('primary-button').textContent=p.primary?'Unset primary':'Set primary';
 renderRecords(p);updateActions();scrollRoute({view:'profile-section',name,...(section?{section}:{})});
}
async function mutate(label:string,fn:(c:XahauNameClient)=>Promise<TxResult>){return run(label,async()=>{const c=writeClient(),r=await fn(c);log(label,r.engineResult,r.txHash,r.hookExecutions);if(label==='Accept transferred name')recentNames(c.signerAddress!).mark(selected);await refreshConfirmed(selected||undefined);if(['Update primary name','Reset profile','Accept transferred name'].includes(label))void kit?.refreshIdentity()?.catch(()=>{});return{message:label+' confirmed.'};});}
async function refreshConfirmed(name?:string){
 try{if(name&&currentView!=='portfolio'){const route=parseRoute(location.hash);await loadProfile(name,'none',route?.view==='profile-section'&&route.name===name?route.section:undefined);}else if(currentView==='portfolio')await refreshDomains();return true;}
 catch(error){log('Refresh view','Pending',undefined,{message:'The transaction is confirmed; the view could not be refreshed.',technicalMessage:String((error as Error)?.message??error)});return false;}
}
function clearAttempt(name:string){
 const hint=hintFor(name);
 if(hint){
  if(hint.paymentHash)log('Previous payment','Check transaction in Activity',hint.paymentHash);
  if(hint.claimHash)log('Previous claim','Check transaction in Activity',hint.claimHash);
  if(!hint.paymentHash&&!hint.claimHash)log('Previous wallet attempt','Form state cleared',undefined,{name,account:hint.account});
 }
 forgetPurchase(name);return hint;
}
async function checkName(name:string,feedback=false){
 // Keep the current result visible until the refreshed quote is ready.
 await ready();const quote=await reader.read.getQuote({name,bypassCache:true});
 try{if(registrationInput.name()!==name)return;}catch{return;}
 if(quote.status.stage==='available'&&quote.auctionReserved){
  if(registrationInput.name()!==name)return;
  checked=null;checkout=null;renderRegistration();selectAuction(name,false);return;
 }
 const hint=hintFor(name);
 let previous:PurchaseHint|null=null;
 if(quote.status.stage==='available'&&hint&&!hint.paid&&!hint.claimStarted&&!hint.claimHash){
  if(isUnstartedPurchase(hint))previous=clearAttempt(name);
  else if(hint.paymentHash){
   const receipt=await reader.rawClient.request({command:'tx',transaction:hint.paymentHash}).then(response=>response.result,()=>null);
   if(isConfirmedFailure(receipt))previous=clearAttempt(name);
  }
 }
 try{if(registrationInput.name()!==name)return;}catch{return;}
 completedRegistration=null;
 checked={name,status:quote.status,price:quote.priceDrops,lengthLocked:quote.lengthLocked,enabled:quote.tldEnabled&&!quote.lengthLocked,paused:quote.issuancePaused};checkout=checkoutFromLedger(quote.status,hintFor(name));
 if(previous)notice('Previous attempt cleared. Check your wallet before buying again.','info');
 else if(checkout&&(feedback||['uncertain','attention'].includes(checkout.phase)))notice(checkout.message,['uncertain','attention'].includes(checkout.phase)?'warning':'info');
 renderRegistration();
}

async function checkRegistrationRefund(name:string){
 const registration=checked;
 if(registration?.name!==name||registration.status.stage!=='refundPending')return;
 const isCurrent=()=>checked===registration&&!disposed&&!queuedRoute&&currentView==='discover';
 const diagnostic=await readRegistrationRefund(async()=>{
  await ready();
  return reader.registrar.getRefundStatus(name,{bypassCache:true});
 });
 if(!isCurrent())return;
 registration.refund=diagnostic.result;
 if(diagnostic.result==='unavailable'){
  log('Check refund','Refund status unavailable',registration.status.refundTxHash,{technicalMessage:String(diagnostic.error)});
 }
}

function renderRegistration(){
 const form=el<HTMLFormElement>('search-form'),intro=el('search-heading').closest<HTMLElement>('.form-intro')!;
 form.hidden=!!completedRegistration;intro.hidden=!!completedRegistration;
 if(completedRegistration){
  const{name,claimHash}=completedRegistration;
  el('search-result').innerHTML=registrationSuccess(name,claimHash,explorer,busy,completedRegistration.primary);
  el('buy-another-name').onclick=()=>{if(!busy)resetDiscovery();};
  el('open-name').onclick=()=>void run('Load profile',async()=>{await loadProfile(name);if(currentView==='profile-section'&&selected===name)resetDiscovery(false);},undefined,true);
  return;
 }
 if(!checked)return;const{name,status,price,enabled,paused}=checked,account=writer?.signerAddress??undefined;
 const hint=hintFor(name),actions=checkoutActions(status,checkout,hint,account,enabled&&!paused),canBuy=actions.buy,canClaim=actions.claim,canContinue=actions.continue;
 const needWallet=!writer&&(status.stage==='awaitingClaim'||status.stage==='pending');
 const working=!!checkout&&['payment-approval','payment-confirming','minting','claim-approval','claim-confirming','primary-approval','primary-confirming'].includes(checkout.phase);
 const labels={available:paused?'Registration paused':checked.lengthLocked?'Direct registration locked for this length':enabled?'Available':'Registration disabled',pending:'Creating your name',awaitingClaim:'Ready to accept',claimed:account===status.owner?'Your name is ready':'Already owned',refundPending:'Refund needs checking',recoveryRequired:'Recovery required'};
 let primary=needWallet?'<button id="registration-connect" class="primary">Connect wallet</button>':canBuy?'<button id="buy-name" class="primary">Buy name</button>':canClaim?'<button id="claim-name" class="primary">Accept name</button>':canContinue?'<button id="continue-name" class="primary">Continue registration</button>':status.stage==='awaitingClaim'?'<button id="claim-in-my-names" class="primary">Open My names</button>':status.stage==='claimed'?'<button id="open-name" class="primary">Manage name</button>':'';

 el('search-result').innerHTML=`<div class="registration-summary"><div><strong>${esc(name)}</strong><span class="availability-label" data-stage="${status.stage}">${labels[status.stage]}</span></div>${status.stage==='available'&&!hint?`<b>${esc(amount(price))}</b>`:''}</div>${checkout?registrationProgress(checkout,explorer,hint?.setPrimary===true||(canBuy&&registrationSetPrimary)):canBuy?`<p class="registration-consent">${registrationSetPrimary?3:2} wallet approvals · Network fees apply</p>`:''}${status.recipient&&status.recipient!==account&&status.stage!=='claimed'?`<p class="registration-recipient">Recipient: <span class="mono">${esc(short(status.recipient))}</span>${writer?' · Switch to this wallet to accept.':''}</p>`:''}${canBuy?`<label class="registration-primary-option"><input id="registration-set-primary" type="checkbox" ${registrationSetPrimary?'checked':''} ${busy?'disabled':''}><span><strong>Set as my primary name</strong></span></label>`:''}${status.stage==='refundPending'&&checked.refund?registrationRefund(checked.refund,explorer,amount,status.refundTxHash):''}${working?'':`<div class="registration-actions">${(hint||checkout)?`<button id="refresh-name" class="subtle" ${busy?'disabled':''}>Check status</button>`:''}${status.stage==='refundPending'?`<button id="check-refund" type="button" class="primary" ${busy?'disabled':''}>Check refund</button>`:''}${primary}</div>`}`;
 if(busy)el('search-result').querySelectorAll<HTMLButtonElement>('.registration-actions button').forEach(button=>button.disabled=true);
 el('registration-connect')?.addEventListener('click',()=>{void ensureWallet().then(()=>{if(kit.manager.getAccount())void run('Connect wallet',connectWriter,undefined,true);else kit.openModal();}).catch(error=>notice(error.message,'error'));});
 el('registration-set-primary')?.addEventListener('change',event=>{registrationSetPrimary=(event.target as HTMLInputElement).checked;const consent=el('search-result').querySelector('.registration-consent');if(consent)consent.textContent=(registrationSetPrimary?'3':'2')+' wallet approvals · Network fees apply';});
 el('buy-name')?.addEventListener('click',()=>void startPurchase(name));
 el('claim-name')?.addEventListener('click',()=>void run('Accept name',()=>continueCheckedName(name,false),undefined,true));
 el('continue-name')?.addEventListener('click',()=>void run('Continue registration',()=>continueCheckedName(name,true),undefined,true));
 el('open-name')?.addEventListener('click',()=>void run('Load profile',()=>loadProfile(name),undefined,true));
 el('refresh-name')?.addEventListener('click',()=>void run('Check registration status',()=>checkName(name,true),undefined,true));
 el('check-refund')?.addEventListener('click',()=>void run('Check refund',()=>checkRegistrationRefund(name),undefined,true));
 el('claim-in-my-names')?.addEventListener('click',()=>{const route:AppRoute={view:'portfolio',section:'claims'};writeRoute(route);void applyRoute(route);});
}
function resetDiscovery(focus=true){
 completedRegistration=null;checked=null;checkout=null;registrationSetPrimary=false;clearCelebration();
 aiRecommend.clear();
 el<HTMLFormElement>('search-form').reset();registrationInput.reset();updateAuctionHint();el('search-result').replaceChildren();
 searchClear.hidden=true;
 showSearchInputError();
 notifications.dismiss();
 try{const url=new URL(location.href);if(url.searchParams.has('domain')){url.searchParams.delete('domain');history.replaceState(null,'',url);}}catch{/* URL cleanup must not change a confirmed transaction outcome. */}
 renderRegistration();if(focus)el('search-name').focus();
}
function setCheckout(next:CheckoutState){checkout=next;renderRegistration();
 const tone=next.phase==='payment-rejected'?'error':['uncertain','attention'].includes(next.phase)?'warning':next.phase==='claim-ready'?'info':'waiting';
 notice(next.message,tone);}
function ensureRegistrationWallet(c:XahauNameClient,account:string){if(disposed||queuedRoute||currentView!=='discover')throw new Error('Return to Find a name and check status to continue.');if(writer!==c||writer.signerAddress!==account||kit.manager.getAccount()?.address!==account)throw new Error('Wallet changed. Reconnect the recipient wallet to continue.');assertNetwork(kit.manager,account);}
function registrationFailed(error:unknown,name:string){
 const info=explainError(error),hint=hintFor(name);
 if(info.code==='REGISTRATION_FAILED'&&info.stage==='refund'&&checked?.name===name){
  const status=(error as {details?:RegistrationStatus}).details;
  if(status?.domain===name&&status.stage==='refundPending')checked={...checked,status};
 }
 if(info.txHash&&/^[a-f0-9]{64}$/i.test(info.txHash)&&hint){observePurchase({...hint,...(checkout?.step===2?{claimHash:info.txHash}:{paymentHash:info.txHash})});}
 const declined=definitiveWalletDecline(error);
 if(declined&&hint?.claimStarted&&!hint.claimHash&&!info.txHash)observePurchase({...hint,claimStarted:false});
 const current=hintFor(name),uncertain=!!(current?.claimHash||current?.claimStarted||(!current?.paid&&current));
 if(checkout)setCheckout({...checkout,phase:info.recovery==='operator'?'attention':uncertain?'uncertain':checkout.step===2?'claim-ready':'attention',message:!uncertain&&checkout.step===2&&declined?'Your name is ready. Accept it now or later from My names.':registrationFailureMessage(info,uncertain),...(current?{paymentHash:current.paymentHash,claimHash:current.claimHash}:{})});
 log('Registration',activityFailure(info),info.txHash,{...info,technicalMessage:String((error as Error)?.message??error),...claimCheckDetails(error)});
}
async function finishRegistrationPrimary(name:string,account:string){
 const requested=hintFor(name)?.setPrimary===true&&hintFor(name)?.account===account;
 if(!requested)return 'skipped' as const;
 if(checked?.name===name)checked.status={...checked.status,stage:'claimed',owner:account};
 activeRegistrationPrimary={name,account};
 if(currentView==='discover'&&checked?.name===name)setCheckout({...checkout!,phase:'primary-approval',completed:3,step:3,message:'Name claimed. Approve one more transaction to set it as your primary name.'});
 else progress('Name claimed. Approve the primary update in your wallet.');
 try{
  const c=writeClient(),outcome=await applyRegistrationPrimary(c,name,account,true,()=>{if(disposed||queuedRoute||writer!==c||c.signerAddress!==account||kit.manager.getAccount()?.address!==account)throw new Error('Primary update paused because the wallet or page changed.');assertNetwork(kit.manager,account);});
  if(outcome.result){log('Set primary name',outcome.result.engineResult,outcome.result.txHash,outcome.result.hookExecutions);void kit.refreshIdentity()?.catch(()=>{});}
  if(outcome.error){const info=explainError(outcome.error);log('Set primary name',info.title,info.txHash,{...info,technicalMessage:String(outcome.error)});}
  return outcome.outcome;
 }catch(error){log('Set primary name','Not updated',undefined,{technicalMessage:String(error)});return 'not-set' as const;}
 finally{activeRegistrationPrimary=null;}
}
async function finishRegistration(name:string,result:TxResult,account:string){
 log('Name accepted',result.engineResult,result.txHash,result.hookExecutions);recentNames(account).mark(name);
 const primary=await finishRegistrationPrimary(name,account);forgetPurchase(name);resetDiscovery(false);completedRegistration={name,claimHash:result.txHash,primary};renderRegistration();
 if(currentView==='discover')celebrateRegistration(result.txHash,el('search-result'));
 if(writer?.signerAddress===account&&kit.manager.getAccount()?.address===account)try{await refreshDomains();}catch(error){log('Refresh names','Refresh pending',undefined,{technicalMessage:String(error)});}
}
function beginRegistrationClaim(c:XahauNameClient,account:string,name:string,status:RegistrationStatus){
 ensureRegistrationWallet(c,account);
 const hint=hintFor(name)!;
 const mintHash=status.mintHash??hint.mintHash??status.offerHash;
 rememberPurchase({...hint,mintHash,claimStarted:false});
 if(checked?.name===name)checked.status=status;
 setCheckout({...checkout!,mintHash,phase:'claim-approval',completed:2,step:2,message:'Approve the offer to receive your name.'});
}
async function startPurchase(name:string){
 await run('Buy & claim name',async()=>{
  const origin=location.href,price=checked?.price,setPrimary=registrationSetPrimary;
  await connectThenPurchase({
   isCurrent:()=>!disposed&&!queuedRoute&&currentView==='discover'&&location.href===origin&&checked?.name===name&&checked.price===price,
   hasAccount:()=>!!kit?.manager.getAccount(),
   connect:async()=>{await ensureWallet();if(!kit.modal)throw new Error('Wallet connection is unavailable.');progress('Connect your wallet to continue…');await kit.modal.openAndWait();},
   bind:async()=>{await ensureWallet();if(!writer||writer.signerAddress!==kit.manager.getAccount()?.address){await connectWriter();if(walletSyncTimer!==undefined){clearTimeout(walletSyncTimer);walletSyncTimer=undefined;}}},
   buy:()=>buyCheckedName(name,setPrimary),
  });
 },undefined,true);
}
async function resolveRegistrationReferrer(account:string) {
 const reference=registrationReferral;
 if(!reference||!await reader.registrar.getReferralRate({bypassCache:true}))return undefined;
 if(reference.endsWith('.xah')){
  const owner=await reader.read.getOwner({name:reference,bypassCache:true});
  if(!owner)return undefined;
  const primary=await reader.read.getName({address:owner,bypassCache:true});
  return primary===reference&&owner!==account&&owner!==DEPLOYMENT.treasury?owner:undefined;
 }
 try{decodeAccountID(reference);}catch{return undefined;}
 return reference!==account&&reference!==DEPLOYMENT.treasury?reference:undefined;
}
async function buyCheckedName(name:string,setPrimary=false){
 const c=writeClient(),account=c.signerAddress!;if(checked?.name!==name||!checkoutActions(checked.status,checkout,hintFor(name),account,checked.enabled&&!checked.paused).buy)throw new Error('Check the previous purchase status before paying again.');
 const quote=await reader.read.getQuote({name,bypassCache:true});ensureRegistrationWallet(c,account);
 if(quote.status.stage==='available'&&quote.auctionReserved){await checkName(name);return;}
 if(quote.status.stage!=='available'||quote.lengthLocked||!quote.tldEnabled||quote.issuancePaused||quote.priceDrops!==checked?.price){
  checked={name,status:quote.status,price:quote.priceDrops,lengthLocked:quote.lengthLocked,enabled:quote.tldEnabled&&!quote.lengthLocked,paused:quote.issuancePaused};
  checkout=checkoutFromLedger(quote.status,hintFor(name));renderRegistration();
  notice(quote.lengthLocked?'Direct registration is locked for this name length.':quote.issuancePaused?'New registrations are temporarily paused.':!quote.tldEnabled?'Registration is disabled for this name ending.':quote.status.stage!=='available'?'This name is no longer available to buy. Check the updated status below.':'The price changed. Review the new price before approving payment.','warning');return;
 }
 try{
  const bal=await reader.getAccountBalance(account);
  const have=Number((bal as any)?.balanceXah??0),need=Number(quote.priceDrops)/1_000_000;
  if(bal&&((bal as any).activated===false||have<need)){
   setCheckout({phase:'attention',completed:0,step:0,message:(bal as any).activated===false?`This wallet is not activated on ${CHAIN.label} yet. Add XAH to activate it, then Buy name again.`:`Not enough XAH. ${name} costs ${amount(quote.priceDrops)}, plus network fees and the ledger reserve (you have ${amount(BigInt(Math.round(have*1_000_000)))}). Add XAH, then Buy name again.`});
   return;
  }
 }catch{/* if the balance can't be read, let the ledger decide */}
 const referrer=await resolveRegistrationReferrer(account);
 ensureRegistrationWallet(c,account);
 rememberPurchase({name,account,paid:false,paymentStarted:false,setPrimary});
 setCheckout({phase:'payment-approval',completed:0,step:0,message:'Approve the payment in your wallet.'});
 try{
  const result=await purchaseThenClaim(c.registrar,{...util.splitDomain(name),expectedPriceDrops:quote.priceDrops,...(referrer?{referrer}:{})},{
   purchased:r=>{observePurchase({...hintFor(name)!,paid:true,paymentHash:r.txHash});if(checked?.name===name)checked.status={...checked.status,stage:'pending',recipient:account};log('Payment confirmed',r.engineResult,r.txHash,r.hookExecutions);notifyMint(name,account,quote.priceDrops,r.txHash);setCheckout({phase:'minting',completed:1,step:1,message:'Payment confirmed. Creating your name and claim offer…',paymentHash:r.txHash});},
   claiming:status=>beginRegistrationClaim(c,account,name,status),
  });
  if(result.pendingClaim){registrationFailed(result.error,name);return;}
  await finishRegistration(name,result.claim,account);
 }catch(error){const info=explainError(error),hint=hintFor(name);if(!info.txHash&&canRetryDeclinedPayment(error,hint,checkout)){
  log('Payment','Declined',undefined,{...info,technicalMessage:String(error)});forgetPurchase(name);
  setCheckout({phase:'payment-rejected',completed:0,step:0,message:'Payment declined. No payment was submitted. Select Buy name to try again.'});return;
 }if(!info.txHash&&isUnstartedPurchase(hint)){forgetPurchase(name);checkout=null;if(info.code==='PRICE_CHANGED')try{await checkName(name);}catch{/* Keep the original price error if refreshing is unavailable. */}throw error;}registrationFailed(error,name);}
}
async function continueCheckedName(name:string,waitForOffer:boolean){
 const c=writeClient(),account=c.signerAddress!;try{
  let status=await c.read.getDomain({name,bypassCache:true});ensureRegistrationWallet(c,account);
  if(status.recipient!==account||!['pending','awaitingClaim'].includes(status.stage))throw new Error('Refresh name status and connect the designated recipient wallet.');
  const hint=hintFor(name);if(hint?.claimHash||hint?.claimStarted)throw new Error('Check the previous claim transaction before signing again.');
  if(hint&&hint.account!==account)throw new Error('Connect the original recipient wallet.');
  if(!hint)rememberPurchase({name,account,paid:true});
  if(waitForOffer){setCheckout({...checkout!,mintHash:status.mintHash??checkout?.mintHash,phase:'minting',completed:1,step:1,message:'Waiting for your claim offer…'});status=await c.registrar.waitForOffer(name);}
  beginRegistrationClaim(c,account,name,status);
  await finishRegistration(name,await c.registrar.claim(name),account);
 }catch(error){registrationFailed(error,name);}
}

function nameFilters():NameFilters{
 return{query:el<HTMLInputElement>('names-query').value,...nameLengthRange(el<HTMLSelectElement>('names-length').value),characters:el<HTMLSelectElement>('names-characters').value,sort:el<HTMLSelectElement>('names-sort').value};
}
function renderOwnedCollection(rebuild=false){
 if(!ownedPortfolio||ownedPortfolio.address!==writer?.signerAddress)return;
 const filters=nameFilters(),recent=recentNames(ownedPortfolio.address).read(),records=selectOwnedNames(ownedPortfolio.domains,ownedPortfolio.primary,filters,recent);
 el('names-toolbar').hidden=false;el('names-filter-count').textContent=records.length+' of '+ownedPortfolio.domains.length;el('names-filter-count').hidden=records.length===ownedPortfolio.domains.length;
 if(rebuild)renderDomainCards(ownedPortfolio.domains.map(record=>record.domain),ownedPortfolio.primary,new Set(ownedPortfolio.domains.filter(record=>isNewName(record,recent)).map(record=>record.domain)));
 const list=el('domain-list'),visible=new Set(records.map(record=>record.domain));list.querySelector('.names-no-results')?.remove();
 const rows=new Map(Array.from(list.querySelectorAll<HTMLElement>('.owned-domain')).map(row=>[row.querySelector<HTMLElement>('[data-domain]')!.dataset.domain!,row]));
 for(const[name,row]of rows)row.hidden=!visible.has(name);
 for(const record of records){const row=rows.get(record.domain);if(row)list.append(row);}
 if(!records.length&&ownedPortfolio.domains.length)list.insertAdjacentHTML('beforeend','<div class="names-no-results"><h3>No matching names</h3><p>Try another keyword or clear your filters.</p></div>');
}
for(const id of ['names-query'])el(id).addEventListener('input',()=>renderOwnedCollection());
for(const id of ['names-length','names-characters','names-sort'])el(id).addEventListener('change',()=>renderOwnedCollection());
el('names-clear-filters').onclick=()=>{el<HTMLInputElement>('names-query').value='';el<HTMLSelectElement>('names-length').value='all';el<HTMLSelectElement>('names-characters').value=defaultNameFilters.characters;el<HTMLSelectElement>('names-sort').value=defaultNameFilters.sort;renderOwnedCollection();};
function renderDomainCards(names:string[],primary:string|null,newNames:ReadonlySet<string>=new Set()){
 el('domain-list').innerHTML=names.length?domainCards(names,primary,newNames):'<div class="empty"><span class="empty-mark">.xah</span><h3>Find your first name.</h3><p>This wallet does not own any claimed names yet.</p><button class="subtle" id="empty-search">Find a name ↗</button></div>';
 el('empty-search')?.addEventListener('click',()=>view('discover'));
}
el('incoming-list').addEventListener('click',e=>{const button=(e.target as Element).closest<HTMLElement>('[data-claim-domain]');if(!button)return;const name=button.dataset.claimDomain!;void run('Claim name',async()=>{const c=writeClient(),account=c.signerAddress!;activeInboxClaim=name;try{
 const r=await c.registrar.claimIncoming(name);const primary=await finishRegistrationPrimary(name,account);forgetPurchase(name);recentNames(account).mark(name);
 if(checked?.name===name){resetDiscovery(false);completedRegistration={name,claimHash:r.txHash,primary};renderRegistration();}
 log('Claim name',r.engineResult,r.txHash,r.hookExecutions);await refreshConfirmed(name);return{message:name+' is now in your wallet.'};
 }catch(error){const hint=hintFor(name),info=explainError(error);if(hint){if(info.txHash)observePurchase({...hint,claimStarted:true,claimHash:info.txHash});else if(definitiveWalletDecline(error)&&!hint.claimHash)observePurchase({...hint,claimStarted:false});}throw error;}finally{activeInboxClaim=null;}});});
el('domain-list').addEventListener('click',e=>{const button=(e.target as Element).closest<HTMLElement>('button');if(!button)return;if(button.dataset.transfer)openDomainAction('transfer',button.dataset.transfer);else if(button.dataset.burn)openDomainAction('burn',button.dataset.burn);else if(button.dataset.domain)void run('Load profile',()=>loadProfile(button.dataset.domain!));});
function openDomainAction(action:'transfer'|'burn',domain:string){if(busy)return;actionDomain=domain;clearTransferRecipient();el('action-title').textContent=action==='transfer'?'Transfer name':'Burn name';el('action-domain').textContent=domain;el<HTMLFormElement>('transfer-form').reset();el<HTMLFormElement>('burn-form').reset();el('transfer-form').hidden=action!=='transfer';el('burn-form').hidden=action!=='burn';el<HTMLFormElement>('burn-form').querySelector<HTMLInputElement>('[name="confirmation"]')!.placeholder=domain;el<HTMLDialogElement>('domain-action-dialog').showModal();}
el('close-action').onclick=()=>el<HTMLDialogElement>('domain-action-dialog').close();
el('copy-owner').onclick=async()=>{if(!profile)return;try{await navigator.clipboard.writeText(profile.owner);el('copy-owner').textContent='Copied';}catch{el('copy-owner').textContent='Copy';notice('Copy the owner address from On-chain details.','warning');}};
el('share-profile').onclick=async()=>{if(!selected)return;const url=new URL(location.href);url.hash=routeHash({view:'profile-section',name:selected});url.searchParams.delete('domain');try{await navigator.clipboard.writeText(url.toString());const b=el('share-profile'),t=b.textContent;b.textContent='Link copied';setTimeout(()=>{if(b.textContent==='Link copied')b.textContent=t;},1600);}catch{notice('Copy the link from your browser address bar.','warning');}};
const artworkBases=new Map<string,Promise<string|null>>();
async function hydrateArtwork(name:string,target:HTMLElement,opts:any={},knownURI?:string|null){
 return renderArtwork(target,name,async()=>{
  const uri=knownURI??await reader.registrar.getTokenURI(name,opts);
  let base=opts.legacyBase;
  if(uri===name&&base===undefined){const key=String(opts.ledgerHash);if(!artworkBases.has(key)){if(artworkBases.size>=20)artworkBases.delete(artworkBases.keys().next().value!);const request=reader.registrar.getURIBase(opts);artworkBases.set(key,request);void request.catch(()=>artworkBases.delete(key));}base=await artworkBases.get(key);}
  const metadata=uri?await fetchMetadata(metadataURL(uri,name,base)??''):null;
  if(metadata?.image)return{image:metadata.image,caption:'Token artwork'};
  const avatar=mediaURL(opts.profileAvatar);return avatar?{image:avatar,caption:'Profile avatar'}:null;
 },target.id==='profile-art'?el('metadata-caption'):undefined);
}
function addressEditor(coin:number){const data=profile?.addrs[coin],decoded=data?decodeAddress(coin,data):null,known=NETWORKS.some(n=>n.coin===coin);el<HTMLSelectElement>('address-network').value=known?String(coin):'custom';el<HTMLFormElement>('addr-form').querySelector<HTMLInputElement>('[name="coin"]')!.value=String(coin);el<HTMLInputElement>('address-raw').checked=decoded?.format==='hex'||!known;updateAddressNetwork();el<HTMLFormElement>('addr-form').querySelector<HTMLInputElement>('[name="address"]')!.value=decoded?.value??'';el('addr-form').scrollIntoView({behavior:'smooth',block:'center'});}
function updateAddressNetwork(){const select=el<HTMLSelectElement>('address-network'),custom=select.value==='custom',raw=el<HTMLInputElement>('address-raw');el('custom-coin-label').hidden=!custom;if(custom)raw.checked=true;const input=el<HTMLFormElement>('addr-form').querySelector<HTMLInputElement>('[name="address"]')!;input.placeholder=raw.checked?'Hex bytes (without 0x)':NETWORKS.find(n=>String(n.coin)===select.value)?.placeholder??'Wallet address';}
el('address-network').addEventListener('change',()=>{el<HTMLInputElement>('address-raw').checked=false;el<HTMLFormElement>('addr-form').querySelector<HTMLInputElement>('[name="address"]')!.value='';updateAddressNetwork();});el('address-raw').addEventListener('change',updateAddressNetwork);
function renderRecords(p:FullProfile){
 const owner=!!writer&&p.owner===writer.signerAddress&&!p.locked;el('profile-section').dataset.mode=owner?'owner':'public';el('page-description').textContent=owner?'Addresses, profile, and settings.':'Public name profile — share the link.';touchedProfileFields.clear();el('address-list').innerHTML=owner?addressRows(p.addrs):addressRowsReadonly(p.addrs);el('social-list').innerHTML=owner?socialRows(p.texts):socialRowsReadonly(p.texts);el<HTMLInputElement>('contenthash-input').value=p.texts[CONTENTHASH_KEY]??'';el('clear-contenthash').hidden=!p.texts[CONTENTHASH_KEY];const ch=p.texts[CONTENTHASH_KEY],chGate=ch?contenthashGateway(ch):'';el('contenthash-row').innerHTML=(!owner&&ch)?`<div class="record network-record"><div><strong>Content hash</strong><code>${chGate?`<a href="${esc(chGate)}" target="_blank" rel="noreferrer">${esc(ch)}</a>`:esc(ch)}</code></div></div>`:'';el('profile-fields').innerHTML=owner?profileFieldForms(p.texts,true,selected):profileReadonly(p.texts);
 const standards=new Set<string>(PROFILE_FIELDS.map(f=>f.key));el('text-list').innerHTML=Object.entries(p.texts).filter(([key])=>!standards.has(key)&&!PROMOTED_TEXT_KEYS.has(key)).map(([key,value])=>`<div class="record"><div><span>${esc(key)}</span><p>${esc(value)}</p></div><button class="subtle owner-action" data-clear-text="${esc(key)}">Remove</button></div>`).join('')||'<p class="placeholder">No custom records yet. Add any key and value below \u2014 a social handle (com.reddit), a note, or an ENS-style key.</p>';
 if(!p.textKeysComplete)el('text-list').insertAdjacentHTML('beforeend',`<p class="hint">Some legacy keys have no stored name. Save the original key again to add its name.</p><pre>${esc(JSON.stringify(p.unnamedTexts,null,2))}</pre>`);
 el('address-list').querySelectorAll<HTMLButtonElement>('[data-edit-addr]').forEach(b=>b.onclick=()=>addressEditor(Number(b.dataset.editAddr)));
 el('address-list').querySelectorAll<HTMLButtonElement>('[data-clear-addr]').forEach(b=>b.onclick=()=>void mutate('Remove address',c=>c.resolver.clearAddr({...util.splitDomain(selected),coinType:Number(b.dataset.clearAddr)})));
 el('social-list').querySelectorAll<HTMLButtonElement>('[data-edit-social]').forEach(b=>b.onclick=()=>socialEditor(b.dataset.editSocial!));
 el('social-list').querySelectorAll<HTMLButtonElement>('[data-clear-social]').forEach(b=>b.onclick=()=>void mutate('Remove '+(socialNetwork(b.dataset.clearSocial!)?.label??'social'),c=>c.resolver.clearText({...util.splitDomain(selected),key:b.dataset.clearSocial!})));
 el('text-list').querySelectorAll<HTMLButtonElement>('[data-clear-text]').forEach(b=>b.onclick=()=>void mutate('Remove text record',c=>c.resolver.clearText({...util.splitDomain(selected),key:b.dataset.clearText!})));
 el('profile-fields').querySelectorAll<HTMLElement>('[data-profile-key]').forEach(field=>{field.querySelector<HTMLButtonElement>('[data-clear-field]')!.onclick=()=>{field.querySelector<HTMLInputElement|HTMLTextAreaElement>('input,textarea')!.value='';updateProfileState();validateProfileForm();};});
 const setSec=(id:string,show:boolean)=>{el(id).hidden=!show;const lk=document.querySelector<HTMLElement>('.record-nav a[href="#'+id+'"]');if(lk)lk.hidden=!show;};if(owner){for(const id of ['wallet-records','profile-links','social-records','other-records','custom-records'])setSec(id,true);}else{setSec('wallet-records',!!el('address-list').innerHTML.trim());setSec('profile-links',!!el('profile-fields').innerHTML.trim());setSec('social-records',!!el('social-list').innerHTML.trim());setSec('other-records',!!el('contenthash-row').innerHTML.trim());setSec('custom-records',!!el('text-list').querySelector('.record'));}
 updateProfileState();
}

function profileEdit(){const values:Partial<Record<ProfileTextKey,string>>={};el('profile-fields').querySelectorAll<HTMLInputElement|HTMLTextAreaElement>('input,textarea').forEach(input=>{values[input.name as ProfileTextKey]=input.value;});return evaluateProfileEdit(selected,profile?.texts??{},values);}
function profilePatch(){return profileEdit().patch;}
function validateProfileForm(focus=false){const{errors}=profileEdit();let first:HTMLInputElement|HTMLTextAreaElement|undefined;el('profile-fields').querySelectorAll<HTMLInputElement|HTMLTextAreaElement>('input,textarea').forEach(input=>{const message=errors[input.name as ProfileTextKey];if(focus&&message)touchedProfileFields.add(input.name);const show=!!message&&(focus||touchedProfileFields.has(input.name)),error=el('profile-error-'+input.name);error.textContent=show?message!:'';error.hidden=!show;if(show){
 input.setAttribute('aria-invalid','true');
 input.setAttribute('aria-describedby',error.id);
 }else{
 input.removeAttribute('aria-invalid');
 input.removeAttribute('aria-describedby');
 }if(message&&!first)first=input;});if(focus)first?.focus();return!first;}
function updateProfileState(){if(!el('save-profile'))return;const patch=profilePatch(),count=Object.keys(patch.set).length+patch.clear.length,editable=!!writer&&profile?.owner===writer.signerAddress&&!profile.locked;const supported=!!DEPLOYMENT.hookHashes?.profile;el<HTMLButtonElement>('save-profile').disabled=busy||!editable||!count||!supported;el<HTMLButtonElement>('discard-profile').disabled=busy||!editable||!count;el('profile-status').textContent=!supported?'Update unavailable':profile?.locked?'Profile locked':count?`${count} unsaved ${count===1?'change':'changes'}`:'No changes';el('profile-fields').querySelectorAll<HTMLInputElement|HTMLTextAreaElement>('input,textarea').forEach(input=>input.readOnly=busy||!editable);el('profile-fields').querySelectorAll<HTMLButtonElement>('[data-clear-field]').forEach(button=>button.disabled=busy||!editable);}
el('profile-form').addEventListener('input',()=>{updateProfileState();validateProfileForm();});
el('profile-fields').addEventListener('focusout',event=>{const input=event.target;if(input instanceof HTMLInputElement||input instanceof HTMLTextAreaElement){touchedProfileFields.add(input.name);validateProfileForm();}});
el('discard-profile').onclick=()=>{el<HTMLFormElement>('profile-form').reset();touchedProfileFields.clear();validateProfileForm();updateProfileState();};
form('profile-form',async()=>{const patch=profilePatch();if(!Object.keys(patch.set).length&&!patch.clear.length)return{message:'No profile changes to save.'};const c=writeClient(),name=selected,r=await c.resolver.setProfile({...util.splitDomain(name),...patch});if(!r)return{message:'These profile changes are already saved on the ledger.'};log('Save profile',r.engineResult,r.txHash,r.hookExecutions);await refreshConfirmed(name);return{message:'Profile changes saved with one transaction.'};},()=>validateProfileForm(true));

function clearSearch(){if(busy)return;let name=checked?.name;try{name??=registrationInput.name();}catch{}if(name)clearAttempt(name);if(parseRoute(location.hash)?.view==='discover'&&location.hash.startsWith('#/find?'))writeRoute({view:'discover'},'replace');resetDiscovery();}
el<HTMLFormElement>('search-form').addEventListener('submit',event=>{
 event.preventDefault();
 if(busy)return;
 const name=validatedSearchName();
 if(name===null){searchInput.focus();return;}
 aiRecommend.update(searchInput.value);
 void run('Check availability',()=>checkName(name),undefined,true);
});
form('addr-form',async data=>{const network=String(data.get('network')),ct=network==='custom'?Number(data.get('coin')):Number(network),value=String(data.get('address')).trim();let bytes:Buffer;
 if(data.get('raw')){if(!/^(?:[a-fA-F0-9]{2}){1,128}$/.test(value))throw new Error('Invalid hex: use 1–128 bytes.');bytes=Buffer.from(value,'hex');}else bytes=encodeAddress(ct,value);
 const r=await writeClient().resolver.setAddr({...util.splitDomain(selected),coinType:ct,addr:bytes});log('Save '+networkName(ct)+' address',r.engineResult,r.txHash,r.hookExecutions);await refreshConfirmed(selected);el<HTMLFormElement>('addr-form').reset();updateAddressNetwork();el('wallet-records').scrollIntoView({behavior:'smooth',block:'start'});
});
form('text-form',async data=>{const r=await writeClient().resolver.setText({...util.splitDomain(selected),key:String(data.get('key')),value:String(data.get('value'))});log('Save text record',r.engineResult,r.txHash,r.hookExecutions);await refreshConfirmed(selected);});
function updateSocialNetwork(){const net=socialNetwork(el<HTMLSelectElement>('social-network').value);const input=el<HTMLInputElement>('social-handle');if(net){input.placeholder=net.placeholder;el('social-hint').textContent=net.base?`Stored as the handle; the public link becomes ${net.base}…`:'Stored as your username.';}}
function socialEditor(key:string){if(!socialNetwork(key))return;el<HTMLSelectElement>('social-network').value=key;el<HTMLInputElement>('social-handle').value=profile?.texts[key]??'';updateSocialNetwork();el('social-form').scrollIntoView({behavior:'smooth',block:'center'});el<HTMLInputElement>('social-handle').focus();}
el('social-network').addEventListener('change',()=>{el<HTMLInputElement>('social-handle').value='';updateSocialNetwork();});
form('social-form',async data=>{const key=String(data.get('network')),value=normalizeSocial(key,String(data.get('handle')));if(!value)throw new Error('Enter a handle or profile URL.');if(Buffer.byteLength(value)>128)throw new Error('Value must be 1–128 UTF-8 bytes.');const r=await writeClient().resolver.setText({...util.splitDomain(selected),key,value});log('Save '+(socialNetwork(key)?.label??key),r.engineResult,r.txHash,r.hookExecutions);await refreshConfirmed(selected);el<HTMLFormElement>('social-form').reset();updateSocialNetwork();el('social-records').scrollIntoView({behavior:'smooth',block:'start'});});
form('contenthash-form',async data=>{const value=String(data.get('contenthash')).trim();if(!value)throw new Error('Enter a content hash.');const err=validateContenthash(value);if(err)throw new Error(err);const r=await writeClient().resolver.setText({...util.splitDomain(selected),key:CONTENTHASH_KEY,value});log('Save contenthash',r.engineResult,r.txHash,r.hookExecutions);await refreshConfirmed(selected);el('other-records').scrollIntoView({behavior:'smooth',block:'start'});});
el('clear-contenthash').onclick=()=>void mutate('Remove contenthash',c=>c.resolver.clearText({...util.splitDomain(selected),key:CONTENTHASH_KEY}));
el('transfer-claim').onclick=()=>void mutate('Accept transferred name',c=>c.registrar.acceptTransfer(selected));
el('primary-button').onclick=()=>void mutate('Update primary name',c=>c.resolver.setPrimary({...util.splitDomain(selected),flag:!profile?.primary}));el('refresh-domains').onclick=()=>void run('Load names',refreshDomains);el('close-profile').onclick=()=>{selected='';profile=null;view('portfolio');};
el('reset-profile').onclick=()=>{if(confirm('Remove all addresses, text records, and primary settings for '+selected+'?'))void mutate('Reset profile',c=>c.resolver.reset(util.splitDomain(selected)));};
el('transfer-recipient').addEventListener('input',clearTransferRecipient);
const autoResolveRecipient=()=>{if(el<HTMLDialogElement>('domain-action-dialog').open&&!el('transfer-form').hidden)void recipientPreview.resolve(el<HTMLInputElement>('transfer-recipient').value).catch(()=>{});};
el('transfer-recipient').addEventListener('change',autoResolveRecipient);
el('transfer-recipient').addEventListener('blur',autoResolveRecipient);
el('domain-action-dialog').addEventListener('close',clearTransferRecipient);
form('transfer-form',async data=>{
 const client=writeClient(),name=actionDomain,input=String(data.get('recipient')).trim();
 const preview=recipientPreview.state.status==='ready'?recipientPreview.state.recipient:null;
 const pending=preview?resolveTransferRecipient(input,domain=>reader.read.getOwner({name:domain,bypassCache:true})):recipientPreview.resolve(input),version=recipientPreview.version;
 const recipient=await pending;
 if(!recipient)throw new Error('Recipient changed. Review the recipient and try again.');
 if(recipientPreview.version!==version||!el<HTMLDialogElement>('domain-action-dialog').open||actionDomain!==name||el<HTMLInputElement>('transfer-recipient').value.trim()!==input||writeClient()!==client)throw new Error('Transfer details changed. Review the recipient and try again.');
 if(recipient.domain&&preview&&preview.address!==recipient.address){
  clearTransferRecipient();await recipientPreview.resolve(input);
  return{message:'The name owner changed. Review the updated recipient before confirming.',warning:true};
 }
 const r=await client.registrar.createTransferOffer(name,recipient.address);log('Transfer offer',r.engineResult,r.txHash,r.meta);el<HTMLDialogElement>('domain-action-dialog').close();void refreshDomains().catch(()=>{});return{message:'Transfer offer created. It now shows under Pending transfers; the recipient claims it from Ready to claim.'};
},()=>{
 // Single source of truth for recipient errors: the live preview (#transfer-recipient-error).
 // Block submit until the recipient resolves, so run() never re-shows the same resolution
 // error in the form's own field-error (which caused the doubled message).
 if(recipientPreview.state.status==='ready')return true;
 const v=el<HTMLInputElement>('transfer-recipient').value.trim();
 if(v)void recipientPreview.resolve(v);
 return false;
});
el('outgoing-list').addEventListener('click',e=>{const button=(e.target as Element).closest<HTMLElement>('[data-cancel-transfer]');if(!button)return;const name=button.dataset.cancelTransfer!;void run('Cancel transfer offer',async()=>{const r=await writeClient().registrar.cancelTransferOffer(name);log('Cancel transfer',r.engineResult,r.txHash,r.meta);await refreshDomains();return{message:'Transfer offer cancelled.'};});});
form('burn-form',async data=>{const domain=actionDomain;if(String(data.get('confirmation'))!==domain)throw new Error('The confirmation name does not match.');const r=await writeClient().registrar.burn(domain);log('Burn name',r.engineResult,r.txHash,r.hookExecutions);el<HTMLDialogElement>('domain-action-dialog').close();if(selected===domain){profile=null;selected='';view('portfolio');}await refreshConfirmed();void kit.refreshIdentity()?.catch(()=>{});return{message:domain+' was burned and its name records were removed.'};});
form('register-form',async data=>{const name=canonical(String(data.get('domain'))),r=await writeClient().registrar.register({...util.splitDomain(name),recipient:String(data.get('recipient')).trim()});log('Treasury register',r.engineResult,r.txHash,r.hookExecutions);view('discover');el<HTMLInputElement>('search-name').value=name;await checkName(name);});
form('uribase-form',async data=>{const r=await writeClient().registrar.setURIBase(String(data.get('base')).trim());log('Update URI base',r.engineResult,r.txHash,r.hookExecutions);});
form('receipt-form',async data=>{await ready();const hash=String(data.get('hash')),r=await reader.waitForTransaction(hash,{timeoutMs:10000});log('Check transaction',r.meta.TransactionResult,hash,r.meta.HookExecutions);if(r.meta.TransactionResult!=='tesSUCCESS')throw new Error(r.meta.TransactionResult);});
/* ---------------- Auctions ---------------- */
const directory=mountAuctionDirectory(reader,ready,{account:()=>writer?.signerAddress,explorer,onSelect:(domain,focusBid)=>selectAuction(domain,focusBid)});
function clearAuctionSelection(){++auctionRequest;auctionView=null;pendingDomain='';modalOpenMode=false;stopCountdown?.();window.clearTimeout(auctionPoll);if(roundDialog.open)roundDialog.close();directory.select('');}
const auctionTermsBox=el('auction-terms'),auctionRefundBox=el('auction-refund'),roundDialog=el<HTMLDialogElement>('round-dialog');
type AuctionSnapshot={domain:string;facts:AuctionFacts;state:AuctionState;deadlineMs:number|null};
let auctionView:AuctionSnapshot|null=null,auctionRequest=0,stopCountdown:(()=>void)|null=null,auctionPoll:number|undefined,bidDraft='',bidDraftFor='',auctionTermsLoaded=0,pendingDomain='',modalOpenMode=false;
auctionTermsBox.hidden=!reader.auction.supported;auctionRefundBox.hidden=!reader.auction.supported;
function connectWalletFlow(){void ensureWallet().then(()=>{if(kit.manager.getAccount()){if(!writer)void run('Connect wallet',connectWriter,undefined,true);}else kit.openModal();}).catch(error=>notice(error.message,'error'));}
async function readAuction(domain:string):Promise<AuctionSnapshot>{
 await ready();
 const record=await reader.registrar.getRegistrationStatus(domain);
 const [snapshot,now]=await Promise.all([reader.auction.inspect(domain,{ledgerHash:record.ledgerHash}),reader.auction.ledgerTime(record.ledgerHash)]);
 const skewMs=Date.now()-(Number(now)+XAHAU_EPOCH)*1000;
 const facts:AuctionFacts={domain,supportsFinalize:reader.auction.supportsFinalize,stage:record.stage,owner:record.owner??null,reserved:snapshot.reserved,policy:snapshot.policy,round:snapshot.round,now,account:writer?.signerAddress??null};
 const state=auctionState(facts);
 const deadline=state.kind==='live'?BigInt(state.round.endsAt):state.kind==='upcoming'?state.opensAt:null;
 return {domain,facts,state,deadlineMs:deadline===null?null:(Number(deadline)+XAHAU_EPOCH)*1000+skewMs};
}
function paintTerms(policy:AuctionFacts['policy'],now:bigint|null,highlight?:number){if(!reader.auction.supported)return;auctionTermsBox.innerHTML=renderAuctionTerms(policy,now,highlight);auctionTermsBox.hidden=false;}
const ROUND_CLOSE='<button type="button" class="round-close subtle" data-round-close aria-label="Close">\u00d7</button>';
const OPEN_HINT='<div class="open-empty"><p class="open-hint">Enter a one to four character name to see its round and place the opening bid.</p></div>';
function openSearchForm(){return `<form id="open-form" class="open-search" novalidate><label for="open-name">Open an auction</label><div class="search-row"><input id="open-name" name="name" placeholder="abc" required autocomplete="off" aria-describedby="open-error"><button class="primary" type="submit">Check</button></div><p id="open-error" class="field-error" role="alert" hidden></p></form>`;}
function modalErrorBody(){return ROUND_CLOSE+(modalOpenMode?openSearchForm():'')+'<div class="round-modal-body"><p class="auction-lead">We couldn’t read this name from the ledger. Try again in a moment.</p></div>';}
function renderModal(focusBid:boolean){
 const v=auctionView,search=modalOpenMode?openSearchForm():'';
 const body=v?renderRoundModal(v.domain,v.state,v.facts,v.deadlineMs,bidDraftFor===v.domain?bidDraft:'',directory.historyHtml(v.domain,v.facts.round?.id)):(pendingDomain?'<div class="round-modal-body is-loading">'+renderAuctionSkeleton(pendingDomain)+'</div>':(modalOpenMode?OPEN_HINT:''));
 roundDialog.innerHTML=ROUND_CLOSE+search+body;
 if(v){roundDialog.setAttribute('aria-label','Auction · '+v.domain);stopCountdown?.();stopCountdown=v.deadlineMs?startCountdowns(roundDialog,()=>{}):null;}
 else roundDialog.setAttribute('aria-label',modalOpenMode?'Open an auction':'Auction');
 if(!roundDialog.open)roundDialog.showModal();
 if(modalOpenMode&&!v)roundDialog.querySelector<HTMLInputElement>('#open-name')?.focus();
 else if(focusBid){const input=roundDialog.querySelector<HTMLInputElement>('#auction-amount');if(input){input.focus();input.select();}}
}
function showRound(domain:string,focusBid:boolean){
 if(auctionView?.domain!==domain){bidDraft='';bidDraftFor='';auctionView=null;}
 pendingDomain=domain;directory.select(domain);renderModal(false);
 void lookupAuction(domain).then(ok=>{if(roundDialog.open){if(ok)renderModal(focusBid);else roundDialog.innerHTML=modalErrorBody();}}).catch(()=>{if(roundDialog.open)roundDialog.innerHTML=modalErrorBody();});
}
async function lookupAuction(domain:string):Promise<boolean>{
 const request=++auctionRequest;stopCountdown?.();stopCountdown=null;window.clearTimeout(auctionPoll);
 try{const v=await readAuction(domain);if(request!==auctionRequest)return false;auctionView=v;directory.select(v.domain,v.facts.round?.id);if(v.facts.reserved||v.facts.policy)paintTerms(v.facts.policy,v.facts.now,labelLength(v.domain));scheduleAuctionPoll();return true;}
 catch(error){if(request!==auctionRequest)return false;auctionView=null;throw error;}
}
function scheduleAuctionPoll(){
 window.clearTimeout(auctionPoll);const kind=auctionView?.state.kind;
 if(!kind||!['live','open','ended','won','upcoming'].includes(kind))return;
 auctionPoll=window.setTimeout(()=>void refreshAuction(),kind==='live'?15000:45000);
}
async function refreshAuction(){
 const current=auctionView;if(!current)return;
 if(currentView!=='auction'||busy||document.hidden){scheduleAuctionPoll();return;}
 const request=++auctionRequest;
 try{
  const next=await readAuction(current.domain);if(request!==auctionRequest||auctionView?.domain!==current.domain)return;
  const me=writer?.signerAddress,was=current.facts.round,now=next.facts.round;
  if(me&&was?.leader===me&&now&&now.id===was.id&&now.leader!==me){if(next.state.kind==='live')notice(`You’ve been outbid on ${current.domain}. Next minimum ${xah(now.minimumDrops??now.leadingDrops)}.`,'warning');void refreshRefund(true);}
  auctionView=next;
  if(next.facts.reserved||next.facts.policy)paintTerms(next.facts.policy,next.facts.now,labelLength(next.domain));
  if(roundDialog.open&&(document.activeElement as HTMLElement|null)?.id!=='auction-amount')renderModal(false);
  scheduleAuctionPoll();
 }catch{if(request===auctionRequest)scheduleAuctionPoll();}
}
function showAuctionView(){view('auction',false,true,'none');}
function selectAuction(domain:string,focusBid:boolean){
 modalOpenMode=false;showAuctionView();writeRoute({view:'auction',name:domain},'push');showRound(domain,focusBid);
}
el('open-auction').addEventListener('click',()=>{modalOpenMode=true;auctionView=null;pendingDomain='';bidDraft='';bidDraftFor='';directory.select('');renderModal(false);});
function bidMinimum(v:AuctionSnapshot){return v.state.kind==='live'?v.state.round.minimumDrops:v.state.kind==='open'?v.state.opening:null;}
function syncBidButton(raw:string){const b=roundDialog.querySelector<HTMLButtonElement>('#auction-submit');if(b&&writer&&!b.dataset.auctionAction)b.textContent=bidButtonLabel(raw);}
function shareAuctionURL(domain:string){const url=new URL(location.href);url.hash=routeHash({view:'auction',name:domain});url.searchParams.delete('domain');return url.toString();}
roundDialog.addEventListener('input',event=>{const t=event.target as HTMLInputElement;if(t.id!=='auction-amount')return;if(auctionView){bidDraft=t.value;bidDraftFor=auctionView.domain;}syncBidButton(t.value);const e=roundDialog.querySelector<HTMLElement>('#auction-amount-error');if(e)e.hidden=true;});
roundDialog.addEventListener('click',event=>{
 const node=event.target as HTMLElement;
 if(node.closest('[data-round-close]')){roundDialog.close();return;}
 const v=auctionView;if(!v)return;
 const copyBtn=node.closest<HTMLButtonElement>('[data-copy-link]');
 if(copyBtn){const label=copyBtn.textContent;void navigator.clipboard.writeText(shareAuctionURL(v.domain)).then(()=>{copyBtn.textContent='Link copied';},()=>{copyBtn.textContent='Copy failed';}).then(()=>window.setTimeout(()=>{copyBtn.textContent=label;},1600));return;}
 const preset=node.closest<HTMLButtonElement>('[data-bid-preset]');
 if(preset){
  const min=bidMinimum(v);if(!min)return;
  const drops=presetDrops(min,v.state.kind==='live'?v.state.round.leadingDrops:null,Number(preset.dataset.bidPreset)||0);
  const input=roundDialog.querySelector<HTMLInputElement>('#auction-amount');if(input){input.value=xah(drops,false).replace(/,/g,'');bidDraft=input.value;bidDraftFor=v.domain;syncBidButton(input.value);input.focus();}
  return;
 }
 const action=node.closest<HTMLButtonElement>('button[data-auction-action]')?.dataset.auctionAction;
 if(!action)return;
 if(action==='connect'||!writer){connectWalletFlow();return;}
 const round=v.facts.round;if(!round)return;
 if(action==='close')void run('Close round',async()=>{
  const c=writeClient(),latest=await c.auction.inspect(v.domain);
  if(latest.round?.id!==round.id||latest.round.phase!==0)throw new Error('This round changed. Check the name again.');
  const r=await c.auction.close(v.domain,round.id);log('Close round',r.hookReturnString,r.txHash,r.hookExecutions);directory.refresh();
  if(await lookupAuction(v.domain)&&roundDialog.open)renderModal(false);return {message:'Round closed. The winner can now request the mint.'};
 });
 if(action==='mint')void run('Request mint',async()=>{
  const c=writeClient(),latest=await c.auction.inspect(v.domain);
  if(latest.round?.id!==round.id||latest.round.phase!==1)throw new Error('This round changed. Check the name again.');
  if(latest.round.leader!==c.signerAddress)throw new Error('Only the winning wallet can request the mint.');
  const r=await c.auction.mint(v.domain,round.id);log('Request mint',r.hookReturnString,r.txHash,r.hookExecutions);
  if(await lookupAuction(v.domain)&&roundDialog.open)renderModal(false);return {message:`${v.domain} is minted for you. Accept it in My names.`};
 });
 if(action==='claim')void run('Claim name',async()=>{
  const c=writeClient(),account=c.signerAddress!,rid=round.id;
  if(c.auction.supportsFinalize){
   await claimFinalizedAuction(c,v.domain,rid,progress,(label,r)=>log(label,r.hookReturnString??r.engineResult,r.txHash,r.hookExecutions));
   recentNames(account).mark(v.domain);forgetPurchase(v.domain);
   directory.refresh();
   if(await lookupAuction(v.domain)&&roundDialog.open)renderModal(false);
   return {message:`${v.domain} is yours — find it under My names.`};
  }
  let latest=await c.auction.inspect(v.domain);
  if(latest.round?.id!==rid)throw new Error('This round changed. Check the name again.');
  if(latest.round.leader!==account)throw new Error('Only the winning wallet can claim this name.');
  // 1/3 — close the round if bidding has ended but it is still open on-chain
  if(latest.round.phase===0){
   const now=await c.auction.ledgerTime(await c.getLedgerHash());
   if(now<BigInt(latest.round.endsAt))throw new Error('Bidding is still live on this name.');
   progress('Step 1 of 3 — closing the round…');
   const r=await c.auction.close(v.domain,rid);log('Close round',r.hookReturnString,r.txHash,r.hookExecutions);
   if(await lookupAuction(v.domain)&&roundDialog.open)renderModal(false);
   latest=await c.auction.inspect(v.domain);
  }
  // 2/3 — request the mint (issuance creates your claim offer)
  if(latest.round?.phase===1){
   progress('Step 2 of 3 — minting your name…');
   const r=await c.auction.mint(v.domain,rid);log('Request mint',r.hookReturnString,r.txHash,r.hookExecutions);
   if(await lookupAuction(v.domain)&&roundDialog.open)renderModal(false);
   latest=await c.auction.inspect(v.domain);
  }
  // 3/3 — accept the claim offer so the name lands in the wallet
  if(latest.round?.phase===4){
   progress('Waiting for your claim offer…');
   await c.registrar.waitForOffer(v.domain);
   progress('Accepting your name…');
   const r=await c.registrar.claimIncoming(v.domain);log('Accept name',r.engineResult,r.txHash,r.hookExecutions);
   recentNames(account).mark(v.domain);forgetPurchase(v.domain);
  }else if(latest.round?.phase!==2)throw new Error('This name is not ready to claim yet. Check again in a moment.');
  directory.refresh();if(writer&&currentView==='portfolio')requestPortfolioRefresh();
  if(await lookupAuction(v.domain)&&roundDialog.open)renderModal(false);
  return {message:`${v.domain} is yours — find it under My names.`};
 });
});
roundDialog.addEventListener('submit',event=>{
 const formNode=event.target as HTMLFormElement;
 if(formNode.id==='open-form'){
  event.preventDefault();
  const input=roundDialog.querySelector<HTMLInputElement>('#open-name')!,err=roundDialog.querySelector<HTMLElement>('#open-error')!;
  let domain:string|null=null;try{domain=auctionDomain(input.value);}catch{domain=null;}
  if(!domain){err.textContent='Enter a one to four character name.';err.hidden=false;input.focus();return;}
  err.hidden=true;writeRoute({view:'auction',name:domain},'push');showRound(domain,false);return;
 }
 if(formNode.id!=='auction-bid')return;
 event.preventDefault();const v=auctionView;if(!v||busy)return;
 if(!writer){connectWalletFlow();return;}
 const error=roundDialog.querySelector<HTMLElement>('#auction-amount-error')!,input=roundDialog.querySelector<HTMLInputElement>('#auction-amount')!;
 const fail=(message:string)=>{error.textContent=message;error.hidden=false;input.setAttribute('aria-invalid','true');input.focus();};
 const drops=parseXah(input.value),minimum=bidMinimum(v);
 if(drops===null)return fail('Enter an amount in XAH, with up to 6 decimals.');
 if(minimum&&drops<BigInt(minimum))return fail(`The minimum bid is ${xah(minimum)}.`);
 error.hidden=true;input.removeAttribute('aria-invalid');
 void run('Place bid',async()=>{
  const c=writeClient(),ledgerHash=await c.getLedgerHash();
  const [fresh,time]=await Promise.all([c.auction.inspect(v.domain,{ledgerHash}),c.auction.ledgerTime(ledgerHash)]);
  const policy=fresh.policy,active=fresh.round,min=active?active.minimumDrops:policy?.openingDrops[labelLength(v.domain)-1];
  if(!fresh.reserved||v.facts.round?.id!==active?.id||!min||drops<BigInt(min)||(active?active.phase!==0||time>=BigInt(active.endsAt):!policy||time<BigInt(policy.opensAt)||time>=BigInt(policy.closesAt))){void lookupAuction(v.domain).then(()=>{if(roundDialog.open)renderModal(false);}).catch(()=>{});throw new Error('The bid terms just changed. Review the updated round and try again.');}
  const r=await c.auction.bid(v.domain,drops,v.facts.round?.id);log('Place bid',r.hookReturnString,r.txHash,r.hookExecutions);
  bidDraft='';bidDraftFor='';roundDialog.close();await lookupAuction(v.domain);void refreshRefund(true);directory.refresh();
  return {message:`Bid placed. You’re leading ${v.domain} at ${xah(drops)}.`};
 });
});
async function refreshRefund(silent:boolean){
 if(!reader.auction.supported)return;
 const balance=el('auction-refund-balance'),withdraw=el<HTMLButtonElement>('auction-refund-withdraw'),check=el<HTMLButtonElement>('auction-refund-check');
 const account=writer?.signerAddress;
 if(!account){balance.textContent='Connect a wallet to see it';balance.classList.add('is-muted');withdraw.disabled=true;check.textContent='Connect wallet';return;}
 check.textContent='Check balance';
 try{await ready();const drops=await reader.auction.refundDrops(account,{bypassCache:true});if(writer?.signerAddress!==account)return;balance.textContent=xah(drops);balance.classList.toggle('is-muted',drops===0n);withdraw.disabled=drops===0n;}
 catch(error){if(!silent)throw error;}
}
el('auction-refund-check').addEventListener('click',()=>{if(!writer){connectWalletFlow();return;}void run('Check refund credit',()=>refreshRefund(false));});
el('auction-refund-withdraw').addEventListener('click',()=>{if(!writer){connectWalletFlow();return;}void run('Withdraw refund',async()=>{
 const c=writeClient(),drops=await c.auction.refundDrops(c.signerAddress!,{bypassCache:true});
 if(drops===0n)throw new Error('There’s no refund credit on this wallet.');
 const r=await c.auction.withdrawRefund();log('Withdraw refund',r.hookReturnString,r.txHash,r.hookExecutions);
 await refreshRefund(true);return {message:`${xah(drops)} withdrawn to your wallet.`};
});});
async function loadAuctionTerms(){
 if(!reader.auction.supported||Date.now()-auctionTermsLoaded<60000)return;
 try{await ready();const ledgerHash=await reader.getLedgerHash();const [policy,now]=await Promise.all([reader.auction.policy({ledgerHash}),reader.auction.ledgerTime(ledgerHash)]);auctionTermsLoaded=Date.now();if(!auctionView)paintTerms(policy,now);}catch{/* Terms appear after the next successful read. */}
}

/* ---------------- Admin ---------------- */
const registryLabel=CHAIN.label+' · '+DEPLOYMENT.treasury;
el('registry-account').textContent=registryLabel;
const policyForm=el<HTMLFormElement>('auction-settings'),pricingForm=el<HTMLFormElement>('admin-pricing'),revenueForm=el<HTMLFormElement>('admin-revenue'),referralForm=el<HTMLFormElement>('admin-referral');
{const perLengthSchedule=reader.auction.supportsLengthSchedules;
 el<HTMLInputElement>('policy-scheduled').disabled=!perLengthSchedule;
 const sw=el<HTMLFieldSetElement>('shared-window');sw.disabled=sw.hidden=perLengthSchedule;
 policyForm.classList.toggle('no-length-schedule',!perLengthSchedule);}
el('admin-auction-section').hidden=!reader.auction.supported;
document.querySelector<HTMLElement>('.admin-nav a[href="#admin-auction-section"]')!.hidden=!reader.auction.supported;
document.querySelectorAll<HTMLAnchorElement>('.admin-nav a').forEach(link=>{
 link.addEventListener('click',event=>{
  event.preventDefault();
  const target=document.getElementById(link.getAttribute('href')!.slice(1));
  if(!target)return;
  target.scrollIntoView({behavior:'smooth',block:'start'});
  document.querySelectorAll('.admin-nav a').forEach(a=>a.removeAttribute('aria-current'));
  link.setAttribute('aria-current','location');
 });
});
let adminSettings:RegistrySettings|null=null,adminLoadedAt=0;
const lockForm=el<HTMLFormElement>('registration-locks');
let editingLocks=false;
lockForm.addEventListener('input',()=>{editingLocks=true;});
const edited={policy:false,pricing:false,revenue:false,referral:false};
policyForm.addEventListener('input',()=>{edited.policy=true;updatePolicyPreview();});
function syncPolicyLengths(){
 const perLength=reader.auction.supportsLengthSchedules;
 for(const n of [1,2,3,4]){
  const on=!!policyForm.querySelector<HTMLInputElement>(`input[name="length"][value="${n}"]`)?.checked;
  policyForm.querySelectorAll<HTMLElement>(`.policy-item[data-length="${n}"]`).forEach(c=>c.classList.toggle('is-open',on));
  policyForm.querySelectorAll<HTMLInputElement>(`[name="start${n}"],[name="end${n}"]`).forEach(i=>{i.disabled=!(on&&perLength);});
  policyForm.querySelectorAll<HTMLInputElement>(`[name="opening${n}"]`).forEach(i=>{i.disabled=!on;i.required=on;i.placeholder=suggestOpening(n);});
 }
}
policyForm.addEventListener('change',syncPolicyLengths);
const OPENING_CURVE:Record<number,number>={1:80,2:40,3:20,4:10};
function suggestOpening(n:number){const p=parseFloat(pricingForm.querySelector<HTMLInputElement>(`[name="p${n-1}"]`)?.value??'');return Number.isFinite(p)&&p>0?String(p):String(OPENING_CURVE[n]);}
const BIDDING_DEFAULTS:Record<string,string>={increment:'1',incrementPct:'5',duration:'1440',extensionWindow:'10',maxExtension:'60'};
function seedBiddingDefaults(){for(const [name,val] of Object.entries(BIDDING_DEFAULTS)){const i=policyForm.querySelector<HTMLInputElement>(`[name="${name}"]`);if(!i)continue;i.placeholder=val;if(!i.value)i.value=val;}}
seedBiddingDefaults();
policyForm.querySelectorAll<HTMLInputElement>('input[name="length"]').forEach(cb=>cb.addEventListener('change',()=>{if(!cb.checked)return;const i=policyForm.querySelector<HTMLInputElement>(`[name="opening${cb.value}"]`);if(i&&!i.value){i.value=suggestOpening(Number(cb.value));policyForm.dispatchEvent(new Event('input',{bubbles:true}));}}));
pricingForm.addEventListener('input',()=>{edited.pricing=true;});
revenueForm.addEventListener('input',()=>{edited.revenue=true;});
referralForm.addEventListener('input',()=>{edited.referral=true;});
function updatePolicyPreview(){const out=el('auction-policy-preview');try{out.textContent=policyPreview(readDraft(new FormData(policyForm)));out.classList.remove('is-error');}catch(error){out.textContent=(error as Error).message;out.classList.add('is-error');}}
const formatSettings=(value:unknown)=>JSON.stringify(value,(_,v)=>typeof v==='bigint'?String(v):v,2);
async function readSettings():Promise<RegistrySettings>{
 await ready();const ledgerHash=await reader.getLedgerHash(),o={ledgerHash},tldNames=reader.controller.listTlds();
 const [paused,pricing,revenue,uriBase,referralBps,referralBudget,auction,now,tldStates]=await Promise.all([
  reader.registrar.isPaused(o),reader.registrar.getPricing(o),reader.registrar.getRevenueDestination(o),reader.registrar.getURIBase(o),
  reader.registrar.getReferralRate(o),reader.registrar.getReferralBudget(o),
  reader.auction.supported?reader.auction.policy(o):Promise.resolve('Unsupported' as const),
  reader.auction.supported?reader.auction.ledgerTime(ledgerHash):Promise.resolve(null),
  Promise.all(tldNames.map(tld=>reader.controller.isTldEnabled(tld,o)))]);
 const s:RegistrySettings={lockMask:await reader.registrar.registrationLockMask(o),ledger:ledgerHash,now,paused,pricing,revenue,uriBase,referralBps,referralBudget,auction,tlds:tldNames.map((tld,i)=>({tld,enabled:tldStates[i]}))};
 adminSettings=s;adminLoadedAt=Date.now();paintAdmin(s);return s;
}
function paintAdmin(s:RegistrySettings){
 const supported=reader.registrar.supportsRegistrationLocks;
 lockForm.querySelector('fieldset')!.disabled=!supported;
 lockForm.querySelector('button')!.disabled=!supported;
 el('lock-support').textContent=supported?'':'Requires the registration-lock Hook upgrade.';
 if(!editingLocks)lockForm.querySelectorAll<HTMLInputElement>('input').forEach(input=>{input.checked=!!((s.lockMask??0)&(1<<(Number(input.value)-1)));});
 el('registry-settings').textContent=formatSettings(s);
 el('admin-status').innerHTML=statusTiles(s,DEPLOYMENT.treasury);
 el('admin-ledger').textContent='Read '+new Date().toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});
 el('admin-registration-state').innerHTML=s.paused?'<span class="auction-badge" data-tone="warning">Paused</span> New registrations are stopped.':'<span class="auction-badge" data-tone="live">Live</span> New registrations are open.';
 const pause=el<HTMLButtonElement>('admin-pause');pause.textContent=s.paused?'Resume registration':'Pause registration';pause.className=s.paused?'primary':'subtle danger';
 el('admin-tld-list').innerHTML=tldChips(s.tlds);
 if(!edited.pricing)fillPricing(pricingForm,s.pricing);
 if(!edited.revenue)(revenueForm.elements.namedItem('destination') as HTMLInputElement).value=s.revenue&&s.revenue!==DEPLOYMENT.treasury?s.revenue:'';
 if(!edited.referral){(referralForm.elements.namedItem('rate') as HTMLInputElement).value=String(s.referralBps/100);(referralForm.elements.namedItem('budget') as HTMLInputElement).value=xah(s.referralBudget,false).replace(/,/g,'');}
 if(!edited.policy&&s.auction&&typeof s.auction==='object'){fillDraft(policyForm,s.auction);syncPolicyLengths();updatePolicyPreview();}
}
async function loadAdmin(force:boolean){if(!force&&Date.now()-adminLoadedAt<30000)return;try{await readSettings();}catch{el('admin-ledger').textContent='Couldn’t read settings. Use ↻ to retry.';}}
el('read-settings').addEventListener('click',()=>void run('Read registry settings',async()=>{await readSettings();}));
el('admin-connect').addEventListener('click',connectWalletFlow);
function adminClient(){const c=writeClient();if(c.signerAddress!==DEPLOYMENT.treasury)throw new Error('Connect the registry wallet to change settings.');return c;}
const NOTHING={message:'Nothing was submitted.'};
el('admin-pause').addEventListener('click',()=>void run(adminSettings?.paused?'Resume registration':'Pause registration',async()=>{
 const c=adminClient(),before=await readSettings(),pause=!before.paused;
 if(!await reviewChange(pause?'Pause registration':'Resume registration',registryLabel,[['Registration',before.paused?'Paused':'Live',pause?'Paused':'Live']]))return NOTHING;
 const r=pause?await c.controller.pause():await c.controller.unpause();log(pause?'Pause registration':'Resume registration',r.hookReturnString,r.txHash,r.hookExecutions);
 await readSettings();return {message:pause?'Registration paused.':'Registration resumed.'};
}));
form('registration-locks',async data=>{
 const c=adminClient(),before=await readSettings();
 const mask=data.getAll('length').reduce<number>((value,n)=>value|(1<<(Number(n)-1)),0);
 const describe=(value:number,n:number)=>value&(1<<(n-1))?'Locked':'Unlocked';
 if(mask===before.lockMask)return {message:'Registration locks already match.'};
 const rows=[1,2,3,4].map(n=>[n+' character',describe(before.lockMask??0,n),describe(mask,n)] as [string,string,string]);
 if(!await reviewChange('Update direct registration locks',registryLabel,rows))return NOTHING;
 const result=await c.registrar.setRegistrationLocks(mask);
 log('Update registration locks',result.hookReturnString,result.txHash,result.hookExecutions);
 editingLocks=false;
 if((await readSettings()).lockMask!==mask)throw new Error('Ledger registration locks differ from the reviewed settings.');
 return {message:'Registration locks updated.'};
});
form('admin-pricing',async data=>{
 const c=adminClient(),next=readPricing(data),before=await readSettings(),current=pricingList(before.pricing);
 const rows=priceTierLabels.map((label,i)=>[label,current[i]===null?'—':xah(current[i]!),xah(next[i])] as [string,string,string]);
 if(rows.every(([,a,b])=>a===b))return {message:'Pricing already matches the ledger.'};
 if(!await reviewChange('Update pricing',registryLabel,rows))return NOTHING;
 const r=await c.registrar.setPricing(next);log('Update pricing',r.hookReturnString,r.txHash,r.hookExecutions);edited.pricing=false;await readSettings();return {message:'Pricing updated.'};
});
form('admin-revenue',async data=>{
 const c=adminClient(),destination=String(data.get('destination')??'').trim();
 if(destination&&!/^r[1-9A-HJ-NP-Za-km-z]{24,34}$/.test(destination))throw new Error('Enter a Xahau address starting with r, or leave it empty.');
 const before=await readSettings(),show=(v:string|null)=>v&&v!==DEPLOYMENT.treasury?v:'Treasury';
 if(show(before.revenue)===show(destination||null))return {message:'Revenue destination already matches.'};
 if(!await reviewChange('Change revenue destination',registryLabel,[['Revenue to',show(before.revenue),show(destination||null)]]))return NOTHING;
 const r=await c.registrar.setRevenueDestination(destination||null);log('Set revenue destination',r.hookReturnString,r.txHash,r.hookExecutions);edited.revenue=false;await readSettings();return {message:'Revenue destination updated.'};
});
form('admin-referral',async data=>{
 const c=adminClient(),rate=Number(String(data.get('rate')??'').trim()),budget=requireXah(String(data.get('budget')??''),'the referral budget',true);
 if(!Number.isFinite(rate)||rate<0||rate>100)throw new Error('Enter a referral rate between 0 and 100%.');
 const bps=Math.round(rate*100),before=await readSettings();
 const rows:[string,string,string][]=[['Referral rate',before.referralBps/100+'%',bps/100+'%'],['Referral budget',xah(before.referralBudget),xah(budget)]];
 if(rows.every(([,a,b])=>a===b))return {message:'Referral settings already match.'};
 if(!await reviewChange('Update referrals',registryLabel,rows))return NOTHING;
 const r=await c.registrar.setReferralRate(bps,budget);log('Set referral rate and budget',r.hookReturnString,r.txHash,r.hookExecutions);edited.referral=false;await readSettings();return {message:'Referral settings updated.'};
});
el<HTMLFormElement>('admin-tld').addEventListener('submit',event=>event.preventDefault(),true);
el('admin-tld').addEventListener('click',event=>{
 const button=(event.target as HTMLElement).closest<HTMLButtonElement>('button[name]');if(!button)return;event.preventDefault();
 const input=el<HTMLFormElement>('admin-tld').elements.namedItem('tld') as HTMLInputElement,tld=input.value.trim().toLowerCase().replace(/^\./,''),add=button.name==='add';
 if(!/^[a-z0-9-]{1,16}$/.test(tld)){input.setAttribute('aria-invalid','true');input.focus();notice('Enter an ending such as xah (letters, digits or hyphens).','error');return;}
 input.removeAttribute('aria-invalid');
 void run(add?'Add ending':'Remove ending',async()=>{
  const c=adminClient(),before=await readSettings(),was=before.tlds.find(t=>t.tld===tld)?.enabled??false;
  if(was===add)return {message:`.${tld} is already ${add?'enabled':'disabled'}.`};
  if(!await reviewChange(add?'Add name ending':'Remove name ending',registryLabel,[['.'+tld,was?'Enabled':'Disabled',add?'Enabled':'Disabled']]))return NOTHING;
  const r=add?await c.controller.addTld(tld):await c.controller.removeTld(tld);log(add?'Add TLD':'Remove TLD',r.hookReturnString,r.txHash,r.hookExecutions);
  input.value='';await readSettings();return {message:`.${tld} ${add?'enabled':'disabled'}.`};
 });
});
form('admin-reset',async data=>{
 const c=adminClient(),name=canonical(String(data.get('name')??''));
 if(!await reviewChange('Reset name profile',registryLabel,[['Name',name,name],['Records','Current records','All cleared']]))return NOTHING;
 const r=await c.resolver.reset(util.splitDomain(name));log('Reset name profile',r.hookReturnString,r.txHash,r.hookExecutions);return {message:`${name} profile reset.`};
});
form('auction-settings',async data=>{
 const c=adminClient(),draft=readDraft(data);
 if(BigInt(draft.closesAt)<=BigInt(draft.opensAt))throw new Error('The campaign must close after it opens.');
 let expected:ReturnType<typeof encodeAuctionPolicy>;
 try{expected=encodeAuctionPolicy(draft);}catch{throw new Error('Check the timing: the extension window can’t be longer than the round or the maximum extension.');}
 const before=await readSettings(),current=before.auction&&typeof before.auction==='object'?policyRows(before.auction):null,next=policyRows(draft);
 const rows=next.map(([label,value])=>[label,current?.find(([key])=>key===label)?.[1]??'—',value] as [string,string,string]);
 if(current&&rows.every(([,a,b])=>a===b))return {message:'The auction policy already matches.'};
 if(!await reviewChange('Update auction policy',registryLabel,rows))return NOTHING;
 const r=await c.auction.configure(draft);log('Update auction policy',r.hookReturnString,r.txHash,r.hookExecutions);edited.policy=false;
 const after=await readSettings();
 if(!after.auction||typeof after.auction==='string'||(!encodeAuctionPolicy(after.auction).equals(expected)||JSON.stringify(after.auction.windows)!==JSON.stringify(draft.windows)))throw new Error('Transaction validated, but the stored policy differs from the reviewed draft.');
 auctionTermsLoaded=0;return {message:'Auction policy updated.'};
});
// `var` so early view()/wallet calls during boot see `undefined` instead of hitting the TDZ.
// eslint-disable-next-line no-var
var pagesReady:boolean|undefined;
function onWalletChangeForPages(){
 if(!pagesReady)return;
 const treasury=!!writer&&writer.signerAddress===DEPLOYMENT.treasury;
 const adminNav=document.querySelector<HTMLElement>('.nav[data-view="admin"]');if(adminNav)adminNav.hidden=!treasury;
 el('admin-readonly').hidden=treasury;
 if(currentView==='auction'){if(roundDialog.open&&auctionView)void lookupAuction(auctionView.domain).then(()=>{if(roundDialog.open)renderModal(false);}).catch(()=>{});void refreshRefund(true);directory.repaint();}
}
function onViewShown(name:string){
 if(!pagesReady)return;
 if(name==='auction'){directory.open();void loadAuctionTerms();void refreshRefund(true);scheduleAuctionPoll();}
 if(name==='admin')void loadAdmin(false);
}
pagesReady=true;onWalletChangeForPages();
const initialRoute=parseRoute(location.hash),initialDomain=new URLSearchParams(location.search).get('domain');
// Show the view that matches the initial route up front, so a profile/My-names
// deep link doesn't flash the Find screen before applyRoute swaps it in.
const initialView=initialRoute?.view??'discover';
view(initialView,false,false,'none');
if(initialRoute&&(initialRoute.view!=='discover'||initialRoute.section==='lookup'||initialRoute.query||initialRoute.referral)){lastRouteURL=location.href;void applyRoute(initialRoute);}
else{
 writeRoute({view:'discover'},'replace');
 if(initialDomain)prefillRegistration(initialDomain);
}
const heartbeatTimer=setInterval(()=>{if(reader.isConnected())void reader.rawClient.request({command:'ping'}).catch(()=>{});},15000);

const balanceTimer=setInterval(()=>{if(kit&&kit.manager.getAccount()&&reader.isConnected()&&!document.hidden&&!busy)void kit.refreshBalance();},30000);
if(import.meta.hot)import.meta.hot.dispose(()=>{disposed=true;window.removeEventListener('popstate',followLocation);window.removeEventListener('hashchange',followLocation);kit?.closeModal();clearCelebration();epoch++;incomingController?.abort();clearInterval(heartbeatTimer);clearInterval(balanceTimer);if(walletSyncTimer!==undefined)clearTimeout(walletSyncTimer);void reader.disconnect().catch(()=>{});});
