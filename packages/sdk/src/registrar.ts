import {AuctionModule} from './auction';
import { decodeAccountID, encodeAccountID } from 'xahau';
import { sha512Half, pricingKey, pausedKey, revenueDestinationKey, decodePricing, priceForLength, splitDomain, joinDomain, computeUritokenIdFromURI, rootKey, pendingKey, asyncKey, decodeRoot, uriBaseKey, recoveryKey } from './util';
import { parameters, domainFields, recipientAddress, recipientBytes, priceBytes, invalid, rejectCustomURI, uriBaseBytes } from './protocol';
import { domainIdentity, tokenMatchesDomain, domainOfToken } from './identity';
import type { ClientContext } from './context';
import type { BuyArgs, RegisterArgs, PriceTable, ReadOptions, WaitOptions, RegistrationStatus, SignAndSubmitResult, TxResult } from './types';
import { fetchMetadata, metadataURL } from './metadata';
import { XahauNameError, isTransientRpcError } from './errors';
import {beforeDeadline,positiveMilliseconds} from './deadline';
import {mapReads,snapshotContext} from './read-snapshot';
import {readRefundStatus} from './refund-read';
import {STATE_LAYOUTS} from './state-layouts.generated';
export class RegistrarModule {
    private incomingHistory=new Map<string,{max:number;min:number;hash:string;bytes:number;offers:import('./types').IncomingDomain[]}>();
    constructor(private ctx: ClientContext) {
    }
    async getPricing(options?: ReadOptions): Promise<PriceTable | null> {
        const buf = await this.ctx.readState(pricingKey(), options);
        if (!buf)
            return null;
        if (buf[0] !== 1)
            throw new XahauNameError('Unsupported pricing version', 'BAD_STATE');
        return { version: 1, prices: decodePricing(buf) };
    }
    async getPrice(length: number, options:ReadOptions={}): Promise<bigint> {
        if (!Number.isInteger(length) || length < 1 || length > 57)
            invalid('Invalid label length');
        const table = await this.getPricing({ ...options,bypassCache: true });
        if (!table)
            throw new XahauNameError('Pricing is not set', 'PRICING_NOT_SET');
        return priceForLength(table.prices, length);
    }
    getPriceForDomain(domain: string, options?:ReadOptions) {
        const { label, tld } = splitDomain(domain);
        domainFields(label, tld);
        return this.getPrice(label.length,options);
    }
    get supportsRegistrationLocks() { return this.ctx.registrationLocksSupported === true; }
    async registrationLockMask(options?: ReadOptions) {
        if (!this.supportsRegistrationLocks) return 0;
        const state = await this.ctx.readState(sha512Half('_registration_locks').toString('hex').toUpperCase(), options);
        if (!state) return 0;
        if (state.length !== 1 || state[0] > 15) throw new XahauNameError('Invalid registration locks', 'BAD_STATE');
        return state[0];
    }
    async isLengthLocked(label:string,tld:string, options?: ReadOptions) {
        return tld.toLowerCase()==='xah' && label.length>=1 && label.length<=4 && !label.includes('.') &&
            !!((await this.registrationLockMask(options)) & (1 << (label.length-1)));
    }
    setRegistrationLocks(mask:number) {
        if (!this.supportsRegistrationLocks) throw new Error('Registration locks require the registration-lock Hook upgrade');
        if (this.signer() !== this.ctx.treasury) throw new XahauNameError('Treasury owner required','NOT_ADMIN');
        if (!Number.isInteger(mask) || mask<0 || mask>15) invalid('Invalid registration lock mask');
        return this.ctx.submit({TransactionType:'Invoke',HookParameters:[{HookParameter:{
            HookParameterName:Buffer.from('xn_reg_locks').toString('hex').toUpperCase(),
            HookParameterValue:mask.toString(16).padStart(2,'0').toUpperCase()
        }}]}, {handler:'control',returns:['registration locks set'],status:'applied'});
    }
    async isPaused(options?: ReadOptions) {
        const buf = await this.ctx.readState(pausedKey(), options);
        return !!buf && buf[0] === 1;
    }
    /** Configured revenue destination, or null while proceeds stay in treasury. */
    async getRevenueDestination(options?: ReadOptions): Promise<string | null> {
        const value = await this.ctx.readState(revenueDestinationKey(), options);
        if (!value) return null;
        if (value.length !== 20 || !value.some(byte => byte !== 0))
            throw new XahauNameError('Invalid revenue destination state', 'BAD_STATE');
        const address = encodeAccountID(value);
        if (address === this.ctx.treasury)
            throw new XahauNameError('Revenue destination equals treasury', 'BAD_STATE');
        return address;
    }
    /** Store a receiver, or remove it with null. This operation does not emit a Payment. */
    async setRevenueDestination(address: string | null) {
        if (this.signer() !== this.ctx.treasury)
            throw new XahauNameError('Treasury owner required', 'NOT_ADMIN');
        const destination = address === null ? null : recipientAddress(address);
        if (destination === this.ctx.treasury || destination === encodeAccountID(Buffer.alloc(20)))
            invalid('Revenue destination must be a separate account');
        return this.ctx.submit({
            TransactionType:'Invoke',
            HookParameters:parameters('setRevenueDestination', destination ? {revenue_to:Buffer.from(decodeAccountID(destination))} : {}),
        },{handler:'admin',returns:[destination ? 'revenue destination set' : 'revenue destination cleared']});
    }
    private signer() {
        const address = this.ctx.signerAddress();
        if (!address)
            throw new XahauNameError('Signer required', 'NO_SIGNER');
        return address;
    }
    async buy(args: BuyArgs) {
        if (typeof args.label==="string"&&args.label.includes(".")) invalid("Use mintSubname for a child name");
        rejectCustomURI(args);
        if(args.expectedPriceDrops!==undefined&&(typeof args.expectedPriceDrops!=='bigint'||args.expectedPriceDrops<0n||args.expectedPriceDrops>0xffffffffffffffffn))
            throw new XahauNameError('Expected price must be an unsigned uint64 drop amount', 'INVALID_ARGUMENT');
        const signer = this.signer(), fields = domainFields(args.label, args.tld);
        if (signer === this.ctx.treasury)
            throw new XahauNameError('Treasury must use register, not self Payment', 'INVALID_ARGUMENT');
        if(await this.isLengthLocked(args.label,args.tld,{bypassCache:true})) throw new Error('Direct registration is locked for this name length');
        if(this.ctx.auctionSupported && (await new AuctionModule(this.ctx,true).inspect(joinDomain(args.label,args.tld))).reserved)
            throw new XahauNameError('Name reserved for auction','AUCTION_REQUIRED');
        const price = await this.getPrice(fields.label.length,{bypassCache:true});
        if(args.expectedPriceDrops!==undefined&&price!==args.expectedPriceDrops)
            throw new XahauNameError('The price changed. Review the new quote before paying.', 'PRICE_CHANGED');
        if (price === 0n)
            throw new XahauNameError('Zero-price buy cannot be sent as a native Payment; use treasury register', 'INVALID_ARGUMENT');
        return this.ctx.submit({ TransactionType: 'Payment', Destination: this.ctx.treasury, Amount: price.toString(), HookParameters: parameters('buy', { ...fields, ...(args.recipient ? { recipient: recipientBytes(args.recipient) } : {}), ...(args.referrer ? {referrer:Buffer.from(decodeAccountID(args.referrer))} : {}) }) }, { handler: 'issuance', returns: ['minting'], status: 'pending' });
    }
    async mintSubname(parent:string, child:string, expectedPriceDrops?:bigint) {
        const signer=this.signer();
        if (signer===this.ctx.treasury) invalid('Subname mint requires a non-treasury parent owner');
        const {label,tld}=splitDomain(parent);
        if (label.includes('.')||typeof child!=='string'||child.includes('.')) invalid('Subnames support one level');
        const fields=domainFields(child+'.'+label,tld);
        const price=await this.getPrice(fields.label.length,{bypassCache:true});
        if (expectedPriceDrops!==undefined&&price!==expectedPriceDrops)
            throw new XahauNameError('The price changed. Review the new quote before paying.','PRICE_CHANGED');
        if (price===0n) invalid('Subname mint requires a positive payment');
        return this.ctx.submit({TransactionType:'Payment',Destination:this.ctx.treasury,Amount:price.toString(),
            HookParameters:parameters('mintSubname',fields)}, {handler:'issuance',returns:['minting'],status:'pending'});
    }
    async register(args: RegisterArgs) {
        if (typeof args.label==="string"&&args.label.includes('.')) invalid('Use mintSubname for a child name');
        rejectCustomURI(args);
        if (this.signer() !== this.ctx.treasury)
            throw new XahauNameError('Treasury owner required', 'NOT_ADMIN');
        if (!args.recipient)
            invalid('register requires an explicit recipient');
        if(await this.isLengthLocked(args.label,args.tld,{bypassCache:true})) throw new Error('Direct registration is locked for this name length');
        if(this.ctx.auctionSupported && (await new AuctionModule(this.ctx,true).inspect(joinDomain(args.label,args.tld))).reserved)
            throw new XahauNameError('Name reserved for auction','AUCTION_REQUIRED');
        const recipient = recipientAddress(args.recipient), destination = recipientAddress(args.paymentDestination ?? recipient);
        if (destination === this.ctx.treasury)
            invalid('register Payment destination must differ from treasury; provide paymentDestination');
        return this.ctx.submit({ TransactionType: 'Payment', Destination: destination, Amount: '12', HookParameters: parameters('register', { ...domainFields(args.label, args.tld), recipient: recipientBytes(recipient) }) }, { handler: 'issuance', returns: ['minting'], status: 'pending' });
    }
    /** Quote captured on purchase, independently of claim or payout status. */
    async getReferralPurchase(purchaseHash: string, options: ReadOptions = {}) {
        if (!/^[a-f0-9]{64}$/i.test(purchaseHash)) invalid('Invalid purchase hash');
        const record=await this.ctx.readState(asyncKey('ref', purchaseHash),options);
        if (!record) return null;
        if (record.length!==71 || record[0]!==1) throw new XahauNameError('Invalid referral record', 'BAD_STATE');
        const basisPoints=record.readUInt16BE(61), priceDrops=record.readBigUInt64BE(63);
        if (basisPoints<1 || basisPoints>10000 || priceDrops===0n) throw new XahauNameError('Invalid referral quote', 'BAD_STATE');
        return {purchaseHash:purchaseHash.toUpperCase(),referrer:encodeAccountID(record.subarray(1,21)),
            payer:encodeAccountID(record.subarray(21,41)), recipient:encodeAccountID(record.subarray(41,61)),
            basisPoints,priceDrops,commissionDrops:priceDrops*BigInt(basisPoints)/10000n};
    }
    /** Verifies a manual payout receipt. Eligibility and duplicate reconciliation are separate operator checks. */
    async verifyReferralPayout(purchaseHash: string, payoutHash: string, payoutAccount: string) {
        if (!/^[a-f0-9]{64}$/i.test(payoutHash)) invalid('Invalid payout hash');
        decodeAccountID(payoutAccount);
        const purchase=await this.getReferralPurchase(purchaseHash,{bypassCache:true});
        if (!purchase || purchase.commissionDrops===0n || payoutAccount===purchase.referrer)
            throw new XahauNameError('No payable referral found for this receipt','BAD_REFERRAL_PAYOUT');
        const hash=payoutHash.toUpperCase();
        const receipt=await this.ctx.request({command:'tx',transaction:hash,binary:false});
        if (receipt?.validated!==true)
            throw new XahauNameError('Referral payout confirmation is unknown','NOT_VALIDATED',{txHash:hash});
        const tx=receipt.tx_json??receipt, meta=receipt.meta;
        const flags=tx.Flags??0, amount=purchase.commissionDrops.toString();
        const delivered=meta?.delivered_amount??meta?.DeliveredAmount;
        if (String(receipt.hash??tx.hash??'').toUpperCase()!==hash ||
            tx.TransactionType!=='Payment' || tx.Account!==payoutAccount || tx.Destination!==purchase.referrer ||
            typeof tx.InvoiceID!=='string' || tx.InvoiceID.toUpperCase()!==purchase.purchaseHash ||
            (tx.Amount??tx.DeliverMax)!==amount || !Number.isInteger(flags) || flags<0 || flags>0xffffffff ||
            (flags&0x00020000)!==0 || tx.SendMax!==undefined || tx.DeliverMin!==undefined || tx.Paths!==undefined ||
            (delivered!==undefined && delivered!==amount) ||
            meta?.TransactionResult!=='tesSUCCESS' || !Number.isSafeInteger(receipt.ledger_index) || receipt.ledger_index<1)
            throw new XahauNameError('Referral payout does not match the validated payment','BAD_REFERRAL_PAYOUT',{txHash:hash});
        return {...purchase,payoutHash:hash,payoutAccount,payoutLedgerIndex:receipt.ledger_index};
    }
    async getReferralRate(options: ReadOptions = {}) {
        const rate=await this.ctx.readState(sha512Half('_referral_rate_v1').toString('hex').toUpperCase(),options);
        if (!rate) return 0;
        if (rate.length!==2 || rate.readUInt16BE() > 10000)
            throw new XahauNameError('Invalid referral rate', 'BAD_STATE');
        return rate.readUInt16BE();
    }
    async getReferralBudget(options: ReadOptions = {}) {
        const budget=await this.ctx.readState(sha512Half('_referral_budget_v1').toString('hex').toUpperCase(),options);
        if (!budget) return 0n;
        if (budget.length!==8 || budget.readBigUInt64BE()>0x3fffffffffffffffn)
            throw new XahauNameError('Invalid referral budget','BAD_STATE');
        return budget.readBigUInt64BE();
    }
    async setReferralRate(basisPoints: number, budgetDrops?: bigint) {
        if (this.signer() !== this.ctx.treasury)
            throw new XahauNameError('Treasury owner required', 'NOT_ADMIN');
        if (!Number.isInteger(basisPoints) || basisPoints < 0 || basisPoints > 10000)
            invalid('Referral rate must be 0–10000 basis points');
        const rate=Buffer.alloc(2);
        rate.writeUInt16BE(basisPoints);
        const fields: Record<string,Buffer>={ref_bps:rate};
        if (budgetDrops!==undefined) {
            if (typeof budgetDrops!=='bigint'||budgetDrops<0n||budgetDrops>0x3fffffffffffffffn)
                invalid('Invalid referral budget in drops');
            const budget=Buffer.alloc(8);
            budget.writeBigUInt64BE(budgetDrops);
            fields.ref_budget=budget;
        }
        return this.ctx.submit({TransactionType:'Invoke',HookParameters:parameters('setReferralRate',fields)},
            {handler:'authorization',returns:['referral rate set']});
    }
    async setPricing(prices: bigint[]) {
        if (this.signer() !== this.ctx.treasury)
            throw new XahauNameError('Treasury owner required', 'NOT_ADMIN');
        return this.ctx.submit({ TransactionType: 'Invoke', HookParameters: parameters('setPricing', { prices: priceBytes(prices) }) }, { handler: 'admin', returns: ['pricing set'] });
    }
    async getURIBase(options?: ReadOptions): Promise<string | null> {
        const value = await this.ctx.readState(uriBaseKey(), options);
        return value ? value.toString('utf8') : null;
    }
    async setURIBase(base: string) {
        if (this.signer() !== this.ctx.treasury)
            throw new XahauNameError('Treasury owner required', 'NOT_ADMIN');
        return this.ctx.submit({ TransactionType: 'Invoke', HookParameters: parameters('setURIBase', {uri_base: uriBaseBytes(base)}) }, {handler:'admin', returns:['uri base set']});
    }
    async getTokenId(domain: string, options: ReadOptions = {}): Promise<string | null> {
        const status = await this.getRegistrationStatus(domain, options);
        return status.stage === 'available' ? null : status.uritokenId;
    }
    async getTokenURI(domain: string, options: ReadOptions = {}): Promise<string | null> {
        const opts = {...options, ledgerHash: options.ledgerHash ?? await this.ctx.ledgerHash()};
        const identity = await domainIdentity(this.ctx, domain, opts), token = await this.ctx.ledgerObject(identity.id, opts);
        if (!token) return null;
        if (!await tokenMatchesDomain(this.ctx, token, identity, opts))
            throw new XahauNameError('Token identity does not match domain', 'OWNERSHIP_MISMATCH');
        return Buffer.from(token.URI, 'hex').toString('utf8');
    }
    /** Metadata is display-only. Identity is verified against one validated ledger first. */
    async getMetadata(domain: string, options: ReadOptions & {fetch?:typeof fetch} = {}) {
        const opts = {...options, ledgerHash:options.ledgerHash ?? await this.ctx.ledgerHash()};
        const uri = await this.getTokenURI(domain, opts);
        if (!uri) return null;
        const {label,tld} = splitDomain(domain), name = joinDomain(label,tld);
        const base = uri === name ? await this.getURIBase(opts) : null;
        const url = metadataURL(uri, name, base);
        return url ? fetchMetadata(url, {fetch:options.fetch}) : null;
    }
    async getRegistrationStatus(domain: string, options: ReadOptions = {}): Promise<RegistrationStatus> {
        const { label, tld } = splitDomain(domain);
        domainFields(label, tld);
        const opts = { ...options, bypassCache: true, ledgerHash: options.ledgerHash ?? await this.ctx.ledgerHash() };
        const identity = await domainIdentity(this.ctx, domain, opts), {name} = identity;
        let id = identity.id;
        // A missing forward map may need the current URIBase for a prospective ID.
        // Fetch alongside lifecycle state, but only require it on the available path.
        const baseRequest=identity.mapped?null:this.getURIBase(opts).then(value=>({value}),error=>({error}));
        const [root, pending, refund, token, recovery, mint, offer] = await Promise.all([this.ctx.readState(rootKey(label, tld), opts), this.ctx.readState(pendingKey(id), opts), this.ctx.readState(asyncKey('rfd', id), opts), this.ctx.ledgerObject(id, opts), this.ctx.readState(recoveryKey(label,tld), opts), this.ctx.readState(asyncKey('mnt',id),opts), this.ctx.readState(asyncKey('ofr',id),opts)]);
        if (!identity.mapped && !root && !pending && !refund && !token && !recovery) {
            const result=await baseRequest!;
            if('error' in result)throw result.error;
            const base=result.value;
            if (base) id = computeUritokenIdFromURI(this.ctx.treasury, base + name);
        }
        const status: RegistrationStatus = { domain: name, uritokenId: id, stage: 'available', ledgerHash: opts.ledgerHash };
        if(refund){
            if(refund.length!==32)throw new XahauNameError('Invalid refund tracking hash','BAD_STATE');
            status.refundTxHash=refund.toString('hex').toUpperCase();
        }
        if (pending) {
            if (pending.length !== STATE_LAYOUTS.pending.length)
                throw new XahauNameError('Invalid pending record', 'BAD_STATE');
            status.recipient = encodeAccountID(pending.subarray(STATE_LAYOUTS.pending.destination, STATE_LAYOUTS.pending.amountDrops));
            status.amountDrops = pending.readBigUInt64BE(STATE_LAYOUTS.pending.amountDrops);
        }
        if (token) {
            status.tokenOwner = token.Owner;
            if (!await tokenMatchesDomain(this.ctx, token, identity, opts)) {
                status.stage = 'recoveryRequired';
                return status;
            }
        }
        if (recovery) {
            const nameBytes=Buffer.from(name);
            if(recovery.length!==67+nameBytes.length||recovery[0]!==1||recovery[1]>1||recovery[66]!==nameBytes.length||!recovery.subarray(67).equals(nameBytes))
                throw new XahauNameError('Invalid recovery journal','BAD_STATE');
            status.uritokenId=recovery.subarray(2,34).toString('hex').toUpperCase();
            status.stage = 'recoveryRequired'; return status;
        }
        if (root) {
            const decoded = decodeRoot(root);
            status.owner = decoded.owner;
            status.stage = token?.Owner === decoded.owner && !pending && !refund && !mint && !offer ? 'claimed' : 'recoveryRequired';
            return status;
        }
        if (refund) {
            status.stage = 'refundPending';
            return status;
        }
        if (pending) {
            status.stage = token?.Owner === this.ctx.treasury && token.Destination === status.recipient && token.Amount === '0' ? 'awaitingClaim' : token && token.Owner !== this.ctx.treasury ? 'recoveryRequired' : 'pending';
            // The pinned HookState stores the exact emitted IDs. A queued mint or
            // offer may not have executed yet, so expose only the observed steps.
            if (status.stage !== 'recoveryRequired' && token && mint?.length === 32)
                status.mintHash = mint.toString('hex').toUpperCase();
            if (status.stage === 'awaitingClaim' && offer?.length === 32)
                status.offerHash = offer.toString('hex').toUpperCase();
            return status;
        }
        if (token || identity.mapped)
            status.stage = 'recoveryRequired';
        return status;
    }
    /** Read the tracked refund outcome explicitly; never retries a payment. */
    async getRefundStatus(domain:string,options:ReadOptions={}) {
        return readRefundStatus(this.ctx,await this.getRegistrationStatus(domain,options));
    }
    /** Explicit strong Invoke, safe to retry after checking status; never repeats a buy/burn. */
    async reconcile(domain:string) {
        const signer=this.signer();
        const {label,tld}=splitDomain(domain),fields=domainFields(label,tld);
        const opts={bypassCache:true,ledgerHash:await this.ctx.ledgerHash()};
        const identity=await domainIdentity(this.ctx,domain,opts);
        const journal=await this.ctx.readState(recoveryKey(label,tld),opts);
        let id=identity.id;
        if(journal){
            const name=Buffer.from(identity.name);
            if(journal.length!==67+name.length||journal[0]!==1||journal[1]>1||journal[66]!==name.length||!journal.subarray(67).equals(name))
                throw new XahauNameError('Invalid recovery journal','BAD_STATE');
            id=journal.subarray(2,34).toString('hex').toUpperCase();
            if(identity.mapped&&id!==identity.id)throw new XahauNameError('Recovery identity changed','BAD_STATE');
        }
        return this.submitReconciliation(signer, fields, id);
    }
    private submitReconciliation(signer: string, fields: ReturnType<typeof domainFields>, tokenId: string) {
        return this.ctx.submit({TransactionType:'Invoke',...(signer===this.ctx.treasury?{}:{Destination:this.ctx.treasury}),HookParameters:parameters('reconcile',{...fields,token:Buffer.from(tokenId,'hex')})},{handler:'claim',returns:['reconciled']});
    }
    /** Explicit, permissionless synchronization for a verified native transfer. */
    async syncNativeOwner(domain: string) {
        const before = await this.getRegistrationStatus(domain);
        if (before.stage === 'claimed')
            return { state: before, reconciliation: null };
        if (before.stage !== 'recoveryRequired' || !before.owner || !before.tokenOwner ||
            before.owner === before.tokenOwner || before.tokenOwner === this.ctx.treasury ||
            before.recipient || before.refundTxHash)
            throw new XahauNameError('No verified native ownership change to synchronize', 'OWNERSHIP_MISMATCH', before);

        const { label, tld } = splitDomain(before.domain);
        const reconciliation = await this.submitReconciliation(this.signer(), domainFields(label, tld), before.uritokenId);
        const state = await this.getRegistrationStatus(before.domain);
        if (state.stage !== 'claimed' || state.uritokenId !== before.uritokenId)
            throw new XahauNameError('Native ownership still requires reconciliation', 'OWNERSHIP_MISMATCH', { reconciliation, state });
        return { state, reconciliation };
    }
    private async wait(domain: string, stage: 'awaitingClaim' | 'claimed', options: WaitOptions): Promise<RegistrationStatus> {
        const timeout = options.timeoutMs ?? 60000, interval = options.pollIntervalMs ?? 1000;
        positiveMilliseconds(timeout,'polling timeout');positiveMilliseconds(interval,'polling interval');
        const deadline = Date.now() + timeout;
        let completedLedger:string|undefined,lastState:RegistrationStatus|undefined;
        while (true) {
            if (options.signal?.aborted)
                throw new XahauNameError('Polling aborted', 'ABORTED');
            let state=lastState;
            try{
                const ledgerHash=await beforeDeadline(()=>this.ctx.ledgerHash(),deadline,options.signal);
                if(options.signal?.aborted)throw new XahauNameError('Polling aborted','ABORTED');
                // A validated ledger is immutable. Do not reread every lifecycle
                // key until its hash changes; failed reads are still retried.
                if(ledgerHash!==completedLedger){
                    state=await beforeDeadline(()=>this.getRegistrationStatus(domain,{ledgerHash}),deadline,options.signal);
                    completedLedger=ledgerHash;lastState=state;
                }
            }catch(error){if(!isTransientRpcError(error))throw error;}
            if (state?.stage === stage)
                return state;
            if (state?.stage === 'recoveryRequired' || state?.stage === 'refundPending')
                throw new XahauNameError('Registration requires recovery or refund', 'REGISTRATION_FAILED', state);
            if (Date.now() >= deadline)
                throw new XahauNameError('Timed out waiting for ' + stage, 'TIMEOUT', {...state, expectedStage:stage});
            await new Promise<void>((resolve, reject) => {
                const signal = options.signal;
                const abort = () => {
                    clearTimeout(timer);
                    signal?.removeEventListener('abort', abort);
                    reject(new XahauNameError('Polling aborted', 'ABORTED'));
                };
                const timer = setTimeout(() => {
                    signal?.removeEventListener('abort', abort);
                    resolve();
                }, Math.min(interval, deadline - Date.now()));
                signal?.addEventListener('abort', abort, { once: true });
                if (signal?.aborted)
                    abort();
            });
        }
    }
    waitForOffer(domain: string, options: WaitOptions = {}) {
        return this.wait(domain, 'awaitingClaim', options);
    }
    waitForClaimed(domain: string, options: WaitOptions = {}) {
        return this.wait(domain, 'claimed', options);
    }
    async claim(domain: string) {
        const signer = this.signer(), state = await this.getRegistrationStatus(domain);
        if (state.stage !== 'awaitingClaim')
            throw new XahauNameError('No claimable zero-price offer', 'NOT_CLAIMABLE', state);
        if (state.recipient !== signer)
            throw new XahauNameError('Only the designated recipient can claim', 'NOT_RECIPIENT', state);
        const tx = await this.ctx.submit({ TransactionType: 'URITokenBuy', URITokenID: state.uritokenId, Amount: '0' }, { handler: 'claim', returns: ['claimed', 'transferred'] });
        const final = await this.getRegistrationStatus(domain);
        if (final.stage !== 'claimed' || final.owner !== signer)
            throw new XahauNameError('Token claim did not finalize root ownership', 'CLAIM_NOT_FINALIZED', { tx, state: final });
        return tx;
    }
    /** Discover directed free offers from validated account history, then verify current ledger state.
     * History availability depends on the RPC server. Never treats an offer as ownership. */
    async listIncomingDomains(address: string, options: ReadOptions & {signal?:AbortSignal} = {}): Promise<import('./types').IncomingDomains> {
        decodeAccountID(address);
        options.signal?.throwIfAborted();
        const opts = {...options, bypassCache:true, ledgerHash:options.ledgerHash ?? await this.ctx.ledgerHash()};
        const cached=this.incomingHistory.get(address);
        if(cached?.hash===opts.ledgerHash)return {offers:structuredClone(cached.offers),ledgerHash:opts.ledgerHash,historyMinLedger:cached.min};
        const ctx=snapshotContext(this.ctx,opts.ledgerHash),registrar=new RegistrarModule(ctx);
        const ledger = await ctx.request({command:'ledger',ledger_hash:opts.ledgerHash,transactions:false,expand:false});
        const max = Number(ledger.ledger_index ?? ledger.ledger?.ledger_index);
        if (!Number.isSafeInteger(max) || max < 1) throw new XahauNameError('Invalid validated ledger index','BAD_RESPONSE');
        if(cached?.max===max)throw new XahauNameError('Validated history checkpoint changed','BAD_RESPONSE');
        const previous=cached&&cached.max<max?cached:undefined;
        const ids = new Set<string>(previous?.offers.map(offer=>offer.uritokenId)), markers = new Set<string>();
        let marker: unknown, historyMinLedger = previous?.min??0;
        for (let page=0; !previous || previous.max<max; page++) {
            options.signal?.throwIfAborted();
            if(page>=100) throw new XahauNameError('Incoming offer history exceeds pagination limit','HISTORY_LIMIT');
            const result = await ctx.request({command:'account_tx',account:address,ledger_index_min:previous?previous.max+1:-1,ledger_index_max:max,binary:false,forward:false,limit:200,...(marker?{marker}:{})});
            options.signal?.throwIfAborted();
            if(!Array.isArray(result.transactions)) throw new XahauNameError('Invalid account history response','BAD_RESPONSE');
            if(previous&&Number(result.ledger_index_min)>previous.max+1)throw new XahauNameError('Incoming offer history has a gap; use an archival RPC or indexer','HISTORY_LIMIT');
            if(result.ledger_index_max!==undefined&&Number(result.ledger_index_max)<max)throw new XahauNameError('Incoming offer history is not complete through the requested ledger','HISTORY_LIMIT');
            if(!previous)historyMinLedger = Math.max(historyMinLedger, Number(result.ledger_index_min)||0);
            for(const item of result.transactions) {
                if(item.validated !== true) continue;
                const tx=item.tx_json ?? item.tx ?? {}, meta=item.meta;
                if(!meta || meta.TransactionResult!=='tesSUCCESS')continue;
                if(tx.Destination===address && typeof tx.URITokenID==='string' && /^[a-f0-9]{64}$/i.test(tx.URITokenID))ids.add(tx.URITokenID.toUpperCase());
                for(const node of meta.AffectedNodes ?? []) {
                    const n=node.CreatedNode ?? node.ModifiedNode, fields=n?.NewFields ?? n?.FinalFields;
                    if(n?.LedgerEntryType==='URIToken' && fields?.Destination===address && typeof n.LedgerIndex==='string' && /^[a-f0-9]{64}$/i.test(n.LedgerIndex))ids.add(n.LedgerIndex.toUpperCase());
                }
            }
            if(ids.size>20000)throw new XahauNameError('Incoming offer discovery exceeds the supported size; use an indexer','HISTORY_LIMIT');
            marker=result.marker;
            if(!marker)break;
            const key=JSON.stringify(marker);
            if(markers.has(key))throw new XahauNameError('Repeated account history marker','BAD_RESPONSE');
            markers.add(key);
        }
        const offers:import('./types').IncomingDomain[]=[];
        await mapReads([...ids],async id=>{
            options.signal?.throwIfAborted();
            const token=await ctx.ledgerObject(id,opts);
            if(!token || token.Issuer!==this.ctx.treasury || token.Destination!==address || token.Amount!=='0' || token.Owner===address)return;
            const domain=await domainOfToken(ctx,{...token,index:id},opts);
            if(!domain)return;
            const state=await registrar.getRegistrationStatus(domain,opts);
            const kind=state.stage==='awaitingClaim' && state.recipient===address ? 'registration' : state.stage==='claimed' && state.owner===token.Owner ? 'transfer' : null;
            if(kind)offers.push({domain,uri:Buffer.from(token.URI,'hex').toString('utf8'),uritokenId:id,sender:token.Owner,recipient:address,kind});
        });
        if(offers.length>20000)throw new XahauNameError('Incoming offers exceed the supported discovery size; use an indexer','HISTORY_LIMIT');
        this.incomingHistory.delete(address);
        offers.sort((a,b)=>a.domain.localeCompare(b.domain));
        const bytes=Buffer.byteLength(JSON.stringify(offers))+256;
        if(bytes<=1024*1024){
            const retainedBytes=()=>[...this.incomingHistory.values()].reduce((sum,entry)=>sum+entry.bytes,0);
            while(this.incomingHistory.size>=32||retainedBytes()+bytes>1024*1024)this.incomingHistory.delete(this.incomingHistory.keys().next().value!);
            this.incomingHistory.set(address,{max,min:historyMinLedger,hash:opts.ledgerHash,bytes,offers:structuredClone(offers)});
        }
        return {offers,ledgerHash:opts.ledgerHash,historyMinLedger};
    }
    /** Revalidates the offer immediately before requesting one recipient signature. */
    async claimIncoming(domain:string) {
        const state=await this.getRegistrationStatus(domain);
        return state.stage==='awaitingClaim' ? this.claim(domain) : this.acceptTransfer(domain);
    }
    private async ownedToken(domain: string) {
        const signer = this.signer(), status = await this.getRegistrationStatus(domain);
        if (status.stage !== 'claimed' || status.owner !== signer || status.tokenOwner !== signer)
            throw new XahauNameError('Only the current verified owner can manage this domain', 'NOT_OWNER');
        return status.uritokenId;
    }
    async createTransferOffer(domain: string, recipient: string) {
        decodeAccountID(recipient);
        if (recipient === this.signer()) invalid('Recipient must differ from owner');
        const id = await this.ownedToken(domain);
        if (!this.ctx.submitNative) throw new XahauNameError('Native submission unavailable', 'UNSUPPORTED');
        return this.ctx.submitNative({TransactionType:'URITokenCreateSellOffer', URITokenID:id, Amount:'0', Destination:recipient});
    }
    async cancelTransferOffer(domain: string) {
        const id = await this.ownedToken(domain);
        if (!this.ctx.submitNative) throw new XahauNameError('Native submission unavailable', 'UNSUPPORTED');
        return this.ctx.submitNative({TransactionType:'URITokenCancelSellOffer', URITokenID:id});
    }
    async acceptTransfer(domain: string): Promise<TxResult & { reconciliation?: TxResult }> {
        const signer = this.signer(), status = await this.getRegistrationStatus(domain);
        if (status.stage !== 'claimed') throw new XahauNameError('Domain is not transferable', 'NOT_CLAIMABLE');
        const token = await this.ctx.ledgerObject(status.uritokenId, {ledgerHash:status.ledgerHash, bypassCache:true});
        if (token?.Destination !== signer || token.Amount !== '0' || token.Owner === signer)
            throw new XahauNameError('No free transfer offer for this wallet', 'NOT_RECIPIENT');
        let tx: TxResult;
        try {
            tx = await this.ctx.submit({TransactionType:'URITokenBuy', URITokenID:status.uritokenId, Amount:'0'}, {handler:'claim',returns:['transferred']});
        } catch (error) {
            if (!(error instanceof XahauNameError) || error.code !== 'HOOK_NOT_EXECUTED')
                throw error;
            const receipt = error.details as (SignAndSubmitResult & Pick<TxResult, 'hookExecutions'>) | undefined;
            if (receipt?.validated !== true || receipt.engineResult !== 'tesSUCCESS' || !/^[0-9a-f]{64}$/i.test(receipt.txHash))
                throw error;
            const current = await this.getRegistrationStatus(domain);
            if (current.uritokenId !== status.uritokenId || current.tokenOwner !== signer)
                throw error;
            let reconciliation: TxResult | null = null;
            if (current.stage !== 'claimed' || current.owner !== signer) {
                try {
                    const synced = await this.syncNativeOwner(domain);
                    if (synced.state.owner !== signer || synced.state.uritokenId !== status.uritokenId)
                        throw new XahauNameError('Transfer ownership changed during synchronization', 'OWNERSHIP_MISMATCH', synced.state);
                    reconciliation = synced.reconciliation;
                } catch (cause) {
                    throw new XahauNameError('Transfer is validated but ownership still needs synchronization', 'CLAIM_NOT_FINALIZED', {txHash:receipt.txHash,state:current,cause});
                }
            }
            return {txHash:receipt.txHash,engineResult:receipt.engineResult,hookReturnCode:0,hookReturnString:'',status:'applied',hookExecutions:receipt.hookExecutions,rawMeta:receipt.meta,
                ...(reconciliation ? {reconciliation} : {})};
        }
        const final = await this.getRegistrationStatus(domain);
        if (final.stage !== 'claimed' || final.owner !== signer)
            throw new XahauNameError('Transfer ownership not finalized', 'CLAIM_NOT_FINALIZED', {tx,state:final});
        return tx;
    }
    async burn(domain: string) {
        const id = await this.ownedToken(domain);
        return this.ctx.submit({TransactionType:'URITokenBurn', URITokenID:id}, {handler:'burn',returns:['burned']});
    }
    async buyAndClaim(args: BuyArgs, options: WaitOptions = {}) {
        const signer = this.signer();
        if (args.recipient && recipientAddress(args.recipient) !== signer)
            throw new XahauNameError('buyAndClaim requires the recipient signer', 'NOT_RECIPIENT');
        const purchase = await this.buy(args), domain = joinDomain(args.label, args.tld);
        await this.waitForOffer(domain, options);
        const claim = await this.claim(domain);
        return { purchase, claim, status: await this.getRegistrationStatus(domain) };
    }
}
