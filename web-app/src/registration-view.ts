import type {PrimaryOutcome} from './registration-primary';
import type {RefundStatus} from '@xahauname/sdk';
import type {CheckoutState} from './registration-progress';
import {escapeHTML as esc} from './views';

const refundMessages: Record<RefundStatus['state']|'unavailable',string> = {
 paid:'Refund confirmed on the ledger. Registration still needs to be settled. Contact support with the refund transaction hash.',
 failed:'The refund transaction failed. Contact support with the refund transaction hash.',
 unvalidated:'The refund transaction is awaiting validation. Check the refund again later.',
 unknown:'The refund could not be verified. Check the refund again later.',
 notTracked:'The latest ledger has no tracked refund for this name. Check registration status for an update.',
 unavailable:'Could not check the refund. Try checking the refund again.',
};

export function registrationRefund(result:RefundStatus|'unavailable',explorer:(hash:string)=>string,formatAmount:(drops:bigint)=>string,trackedHash?:string){
 const state=typeof result==='string'?result:result.state;
 const hash=typeof result==='string'?trackedHash:result.transactionHash;
 const verifiedAmount=typeof result!=='string'&&result.state==='paid'&&result.amountDrops!==undefined?formatAmount(result.amountDrops):undefined;
 const message=typeof result!=='string'&&result.state==='unknown'&&result.recovery==='operator'
  ?'The refund could not be verified. Contact support with the refund transaction hash.'
  :refundMessages[state];
 return `<div class="registration-message" role="status"><strong>Refund status</strong><div>${esc(message)} Do not send another payment.</div>${verifiedAmount?`<div>Amount refunded: ${esc(verifiedAmount)}</div>`:''}${hash?`<a href="${esc(explorer(hash))}" target="_blank" rel="noopener noreferrer">View refund transaction</a> <code>${esc(hash)}</code>`:''}</div>`;
}
export function registrationSuccess(name:string,claimHash:string,explorer:(hash:string)=>string,busy=false,primary:PrimaryOutcome='skipped'){
 return `<section class="registration-success" aria-labelledby="registration-success-title"><span class="registration-success-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 4 4L19 6"/></svg></span><p class="registration-success-label">Confirmed on-chain</p><h3 id="registration-success-title" tabindex="-1">Name received</h3><p class="registration-success-name">${esc(name)}</p><p class="registration-success-copy" role="status">${primary==='set'?'Your name is ready and set as your primary name.':primary==='not-set'?'Name claimed. Primary name was not updated. You can set it in your profile.':primary==='unknown'?'Name claimed. Check Activity or your profile for the primary update status.':'Your name is ready to manage.'}</p><div class="registration-success-actions"><button id="open-name" type="button" class="primary" ${busy?'disabled':''}>Manage name</button><button id="buy-another-name" type="button" class="subtle" ${busy?'disabled':''}>Buy another name</button></div><a class="registration-success-receipt" href="${esc(explorer(claimHash))}" target="_blank" rel="noopener noreferrer">View transaction ↗</a></section>`;
}
export function registrationProgress(state:CheckoutState,explorer:(hash:string)=>string,primaryRequested=false){
 const labels=['Payment','Mint & offer','Accept offer',...(primaryRequested?['Set primary']:[])];
 const working=['payment-approval','payment-confirming','minting','claim-approval','claim-confirming','primary-approval','primary-confirming'].includes(state.phase);
 const failed=state.phase==='payment-rejected'||state.phase==='attention'||state.phase==='uncertain';
 const detail=(index:number)=>index===state.step&&failed?(state.phase==='payment-rejected'?'Declined':'Not completed'):index<state.completed?'Confirmed':index!==state.step?'Not started':state.phase==='payment-approval'||state.phase==='claim-approval'||state.phase==='primary-approval'?'Approve in wallet':state.phase==='payment-confirming'||state.phase==='claim-confirming'||state.phase==='primary-confirming'?'Confirming on ledger':state.phase==='minting'?'Creating your name':state.phase==='claim-ready'?'Ready to accept':'Needs checking';
 return `<div class="registration-progress" data-phase="${state.phase}"><ol class="registration-steps${primaryRequested?' has-primary':''}" aria-label="Registration progress">${labels.map((label,index)=>`<li class="${index<state.completed?'is-complete':index===state.step?failed?'is-failed':working?'is-active':'is-paused':''}"${index===state.step?' aria-current="step"':''}><span class="step-number" aria-hidden="true">${index<state.completed?'✓':index===state.step&&failed?'!':index+1}</span><span class="step-copy"><strong>${label}</strong><span>${detail(index)}</span>${(index===0?state.paymentHash:index===1?state.mintHash:index===2?state.claimHash:undefined)?`<a href="${esc(explorer((index===0?state.paymentHash:index===1?state.mintHash:state.claimHash)!))}" target="_blank" rel="noopener noreferrer">View transaction ↗</a>`:''}</span></li>`).join('')}</ol>${failed?`<p class="registration-step-error" role="alert">${esc(state.message)}</p>`:''}</div>`;
}
