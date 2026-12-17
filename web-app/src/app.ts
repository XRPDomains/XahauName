import {createRecentNames,defaultNameFilters,nameLengthRange,isNewName,selectOwnedNames,type NameFilters} from './names-collection';
import {connectedWalletView,parseRoute,routeHash,profileSections,type AppRoute,type ProfileSection} from './navigation';
import {nameCopy} from './ui-text';
import {appMarkup} from './app-markup';
import {createAiRecommend} from './ai-recommend';
import {ActivityHistory} from './activity';
import {XahauNameClient, createWalletKitRpcTransport, util, explainError as explainSdkError, normalizeDomainInput, type PortfolioSnapshot, type ProfileTextKey, type FullProfile, type RefundStatus, type RegistrationStatus, type TxResult} from '@xahauname/sdk';
import {evaluateProfileEdit} from './profile-editor';
import {resolveTransferRecipient,createTransferRecipientPreview,type TransferRecipient} from './transfer-recipient';
import {assertNetwork,createWalletSigner,MAX_FEE} from './wallet-signer';
import './styles.css';
import {XAMAN_CLIENT_ID,DEPLOYMENT,CHAIN} from './config';
import {NETWORKS,PROFILE_FIELDS,networkName,encodeAddress,decodeAddress,SOCIAL_KEYS,PROMOTED_TEXT_KEYS,CONTENTHASH_KEY,normalizeSocial,socialNetwork,validateContenthash,contenthashGateway} from './records';
import {fetchMetadata,metadataURL,mediaURL} from './metadata';
import {purchaseThenClaim} from './purchase';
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
let writer: XahauNameClient | null = null, selected = '', profile: FullProfile | null = null, busy = false, checked: {name:string;status:RegistrationStatus;price:bigint;enabled:boolean;paused:boolean;refund?:RefundStatus|'unavailable'}|null = null, epoch=0,currentAction='';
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
function writeRoute(route:AppRoute,mode:'push'|'replace'='push'){
 const url=new URL(location.href);url.hash=routeHash(route);url.searchParams.delete('domain');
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
 view(route.view,true,true,'none');scrollRoute(route);
 if(route.view==='discover'&&route.query){resetDiscovery(false);prefillRegistration(route.query);}
}
function followLocation(){if(lastRouteURL===location.href)return;lastRouteURL=location.href;const route=parseRoute(location.hash);if(!route){writeRoute({view:'discover'},'replace');void applyRoute({view:'discover'});return;}void applyRoute(route);}
window.addEventListener('popstate',followLocation);window.addEventListener('hashchange',followLocation);
function view(name:string,focus=true,refresh=true,historyMode:'push'|'replace'|'none'='push'){currentView=name;el('main-content').dataset.view=name;el('page-eyebrow').hidden=false;for(const v of ['portfolio','discover','profile-section'])el(v).hidden=v!==name;document.querySelectorAll<HTMLElement>('.nav').forEach(n=>{const active=n.dataset.view===(name==='profile-section'?'portfolio':name);n.classList.toggle('active',active);if(active)n.setAttribute('aria-current','page');else n.removeAttribute('aria-current');});el('page-eyebrow').textContent=name==='profile-section'?'NAME PROFILE':'NAME MANAGER';el('page-heading').textContent=name==='discover'?'Find a name':name==='profile-section'?selected:'My names';el('page-description').textContent=name==='discover'?'One name for your wallet, profile, and links.':name==='profile-section'?'Addresses, profile, and settings.':'Manage your on-chain identity.';el('find-domain').hidden=name!=='portfolio';el('close-profile').hidden=name!=='profile-section';const route:AppRoute=name==='profile-section'?{view:'profile-section',name:selected}:name==='portfolio'?{view:'portfolio'}:{view:'discover'};if(historyMode!=='none')writeRoute(route,historyMode);if(name==='profile-section')scrollRoute(route);if(focus)el('page-heading').focus({preventScroll:true});if(name==='portfolio'){if(writer){if(!ownedPortfolio)showPortfolioLoading();if(refresh)requestPortfolioRefresh();}else listenPortfolio();}}
document.querySelectorAll<HTMLButtonElement>('button[data-view]').forEach(n=>n.addEventListener('click',()=>{const target=n.getAttribute('data-view')!;view(target);}));
function canonical(input:string){return normalizeDomainInput(input);}
el('search-name').addEventListener('input',()=>{checked=null;checkout=null;completedRegistration=null;registrationSetPrimary=false;el('search-result').replaceChildren();notifications.dismiss();});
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
 try{registrationInput.setDomain(candidate);el<HTMLFormElement>('search-form').requestSubmit();}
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
const QUIET_RUN=new Set(['Load names','Load profile','Refresh names','Reconnect to ledger','Check refund','Check registration status']);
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
 if(currentView==='portfolio'){portfolioRefreshPending=false;await refreshDomains();}void kit.refreshBalance();if(selected&&currentView==='profile-section'){const route=parseRoute(location.hash);await loadProfile(selected,'none',route?.view==='profile-section'&&route.name===selected?route.section:undefined);}if(currentView==='discover')renderRegistration();
}
let walletSyncTimer:ReturnType<typeof setTimeout>|undefined;
function syncWallet(){if(walletSyncTimer!==undefined)return;const attempt=()=>{walletSyncTimer=undefined;if(!kit.manager.getAccount())return;if(busy){walletSyncTimer=setTimeout(attempt,200);return;}void run('Connect wallet',connectWriter,undefined,currentView==='discover');};attempt();}
function wireKit(){
kit.manager.on('connected',syncWallet);
kit.manager.on('accountChanged',syncWallet);
kit.manager.on('disconnected',()=>{if(walletSyncTimer!==undefined){clearTimeout(walletSyncTimer);walletSyncTimer=undefined;}el('incoming-section').hidden=true;el('incoming-list').replaceChildren();el('outgoing-section').hidden=true;el('outgoing-list').replaceChildren();epoch++;incomingController?.abort();writer=null;ownedPortfolio=null;el('names-toolbar').hidden=true;reader.setSigner(null);el('domain-count').textContent='—';el('wallet-caption').textContent='Connect your wallet to view your names.';el('domain-list').innerHTML='<div class="empty"><h3>Wallet disconnected.</h3><p>Reconnect to manage your names.</p></div>';if(currentView==='portfolio')view('discover',false);updateActions();});
kit.manager.on('networkChanged',()=>{try{assertNetwork(kit.manager);}catch(e:any){el('incoming-section').hidden=true;el('incoming-list').replaceChildren();el('outgoing-section').hidden=true;el('outgoing-list').replaceChildren();writer=null;ownedPortfolio=null;el('names-toolbar').hidden=true;reader.setSigner(null);epoch++;incomingController?.abort();notice(e.message,'error');updateActions();}});
kit.manager.on('error',({error}:any)=>{const info=explainError(error);if(info.stage==='connection'){connectionUnavailable();return;}notice(info.message,'error');});
kit.manager.on('disconnected',()=>renderRegistration());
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
 for(const v of ['portfolio','discover','profile-section'])el(v).hidden=v!=='profile-section';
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
 const request=++profileRequest,generation=epoch;if(selected!==name&&(currentView==='portfolio'||currentView==='profile-section'))showProfileSkeleton(name);await ready();const snapshot=await reader.read.getProfile({name}),p=snapshot?.profile??null;if(generation!==epoch||request!==profileRequest||queuedRoute)return;selected=name;profile=p;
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
 checked={name,status:quote.status,price:quote.priceDrops,enabled:quote.tldEnabled,paused:quote.issuancePaused};checkout=checkoutFromLedger(quote.status,hintFor(name));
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
 const labels={available:paused?'Registration paused':enabled?'Available':'Registration disabled',pending:'Creating your name',awaitingClaim:'Ready to accept',claimed:account===status.owner?'Your name is ready':'Already owned',refundPending:'Refund needs checking',recoveryRequired:'Recovery required'};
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
 el<HTMLFormElement>('search-form').reset();registrationInput.reset();el('search-result').replaceChildren();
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
async function buyCheckedName(name:string,setPrimary=false){
 const c=writeClient(),account=c.signerAddress!;if(checked?.name!==name||!checkoutActions(checked.status,checkout,hintFor(name),account,checked.enabled&&!checked.paused).buy)throw new Error('Check the previous purchase status before paying again.');
 const quote=await reader.read.getQuote({name,bypassCache:true});ensureRegistrationWallet(c,account);
 if(quote.status.stage!=='available'||!quote.tldEnabled||quote.issuancePaused||quote.priceDrops!==checked?.price){
  checked={name,status:quote.status,price:quote.priceDrops,enabled:quote.tldEnabled,paused:quote.issuancePaused};
  checkout=checkoutFromLedger(quote.status,hintFor(name));renderRegistration();
  notice(quote.issuancePaused?'New registrations are temporarily paused.':!quote.tldEnabled?'Registration is disabled for this name ending.':quote.status.stage!=='available'?'This name is no longer available to buy. Check the updated status below.':'The price changed. Review the new price before approving payment.','warning');return;
 }
 try{
  const bal=await reader.getAccountBalance(account);
  const have=Number((bal as any)?.balanceXah??0),need=Number(quote.priceDrops)/1_000_000;
  if(bal&&((bal as any).activated===false||have<need)){
   setCheckout({phase:'attention',completed:0,step:0,message:(bal as any).activated===false?`This wallet is not activated on ${CHAIN.label} yet. Add XAH to activate it, then Buy name again.`:`Not enough XAH. ${name} costs ${amount(quote.priceDrops)}, plus network fees and the ledger reserve (you have ${amount(BigInt(Math.round(have*1_000_000)))}). Add XAH, then Buy name again.`});
   return;
  }
 }catch{/* if the balance can't be read, let the ledger decide */}
 rememberPurchase({name,account,paid:false,paymentStarted:false,setPrimary});
 setCheckout({phase:'payment-approval',completed:0,step:0,message:'Approve the payment in your wallet.'});
 try{
  const result=await purchaseThenClaim(c.registrar,{...util.splitDomain(name),expectedPriceDrops:quote.priceDrops},{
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
const initialRoute=parseRoute(location.hash),initialDomain=new URLSearchParams(location.search).get('domain');
// Show the view that matches the initial route up front, so a profile/My-names
// deep link doesn't flash the Find screen before applyRoute swaps it in.
const initialView=initialRoute?(initialRoute.view==='profile-section'?'profile-section':initialRoute.view==='portfolio'?'portfolio':'discover'):'discover';
view(initialView,false,false,'none');
if(initialRoute&&(initialRoute.view!=='discover'||initialRoute.section==='lookup'||initialRoute.query)){lastRouteURL=location.href;void applyRoute(initialRoute);}
else{
 writeRoute({view:'discover'},'replace');
 if(initialDomain)prefillRegistration(initialDomain);
}
const heartbeatTimer=setInterval(()=>{if(reader.isConnected())void reader.rawClient.request({command:'ping'}).catch(()=>{});},15000);

const balanceTimer=setInterval(()=>{if(kit&&kit.manager.getAccount()&&reader.isConnected()&&!document.hidden&&!busy)void kit.refreshBalance();},30000);
if(import.meta.hot)import.meta.hot.dispose(()=>{disposed=true;window.removeEventListener('popstate',followLocation);window.removeEventListener('hashchange',followLocation);kit?.closeModal();clearCelebration();epoch++;incomingController?.abort();clearInterval(heartbeatTimer);clearInterval(balanceTimer);if(walletSyncTimer!==undefined)clearTimeout(walletSyncTimer);void reader.disconnect().catch(()=>{});});
