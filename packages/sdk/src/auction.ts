import {decodeAccountID, encodeAccountID} from 'xahau';
import type {ClientContext} from './context';
import type {HookHandler, XahauNameConfig, ReadOptions} from './types';
import {sha512Half,splitDomain} from './util';

export function physicalOrder(hashes:XahauNameConfig['hookHashes']):HookHandler[]|undefined {
    if (!hashes || (!hashes.auction && Object.keys(hashes).length<10)) return undefined;
    const order:HookHandler[]=['issuance','set-address','authorization','set-text',hashes.auction?'auction':'clear-text','control','admin','claim','burn','profile'];
    if(Object.keys(hashes).length!==10 || new Set(Object.values(hashes).map(h=>h.toUpperCase())).size!==10 || order.some(k=>!(/^[0-9a-f]{64}$/i.test(hashes[k]??'')))) throw new Error('Expected ten distinct deployment Hook hashes');
    return order;
}

const maxDrops=100000000000000000n;
const hex=(bytes:Buffer)=>bytes.toString('hex').toUpperCase();
const key=(kind:number,suffix=Buffer.alloc(0))=>hex(sha512Half(Buffer.concat([Buffer.from('xnauc'),Buffer.from([kind]),suffix])));
export interface AuctionPolicy {
    lengthMask:number; opensAt:string; closesAt:string; openingDrops:string[]; incrementDrops:string;
    incrementBps:number; duration:number; extensionWindow:number; maxExtension:number;
}
export function encodeAuctionPolicy(p:AuctionPolicy){
    const b=Buffer.alloc(68);
    if(!Array.isArray(p.openingDrops)||p.openingDrops.length!==4||![p.opensAt,p.closesAt,...p.openingDrops,p.incrementDrops].every(v=>typeof v==='string'&&/^\d+$/.test(v)) ||
        BigInt(p.opensAt)>=BigInt(p.closesAt)||[...p.openingDrops,p.incrementDrops].some(v=>BigInt(v)<=0n||BigInt(v)>maxDrops)||
        ![p.lengthMask,p.duration,p.incrementBps,p.extensionWindow,p.maxExtension].every(Number.isSafeInteger)||
        p.lengthMask>15||p.duration<=0||p.incrementBps>10000||p.extensionWindow>Math.min(p.duration,p.maxExtension))throw new Error('Invalid auction policy');
    b[0]=2;b.writeUInt8(p.lengthMask,1);
    [p.opensAt,p.closesAt,...p.openingDrops,p.incrementDrops].forEach((v,i)=>b.writeBigUInt64BE(BigInt(v),2+i*8));
    b.writeUInt16BE(p.incrementBps,58);b.writeUInt32BE(p.duration,60);b.writeUInt16BE(p.extensionWindow,64);b.writeUInt16BE(p.maxExtension,66);return b;
}
export function decodeAuctionPolicy(b:Buffer):AuctionPolicy{
    if(b.length!==68||!(b[0]===1&&b[1]<=1||b[0]===2&&b[1]<=15))throw new Error('Invalid auction policy state');
    const u=(offset:number)=>b.readBigUInt64BE(offset).toString();
    const p={lengthMask:b[0]===1&&b[1]?15:b[1],opensAt:u(2),closesAt:u(10),openingDrops:[18,26,34,42].map(u),incrementDrops:u(50),incrementBps:b.readUInt16BE(58),duration:b.readUInt32BE(60),extensionWindow:b.readUInt16BE(64),maxExtension:b.readUInt16BE(66)};
    encodeAuctionPolicy(p);return p;
}
function auctionLabel(domain:string){
    const {label,tld}=splitDomain(domain);
    if(tld!=='xah'||!(/^[a-z0-9](?:[a-z0-9-]{0,2}[a-z0-9])?$/.test(label)))throw new Error('Expected a one to four character .xah name');
    return label;
}
function decodeRound(b:Buffer){
    if(b.length!==90||b[0]!==1||b[1]>4)throw new Error('Invalid auction round');
    const leading=b.readBigUInt64BE(18),fixed=b.readBigUInt64BE(26),bps=b.readUInt16BE(34);
    if(!leading||leading>maxDrops||!fixed||fixed>maxDrops||bps>10000||b.readBigUInt64BE(2)>b.readBigUInt64BE(10))throw new Error('Invalid auction round rules');
    const percentage=(leading*BigInt(bps)+9999n)/10000n,minimum=leading+(fixed>percentage?fixed:percentage);
    return {phase:b[1],endsAt:b.readBigUInt64BE(2).toString(),latestEnd:b.readBigUInt64BE(10).toString(),leadingDrops:leading.toString(),minimumDrops:minimum<=maxDrops?minimum.toString():null,leader:encodeAccountID(b.subarray(38,58)),id:hex(b.subarray(58))};
}
export * from './auction-history';
import {auctionBidPage,type AuctionHistoryCursor} from './auction-history';
export class AuctionModule{
    constructor(private ctx:ClientContext,readonly supported:boolean,private hookHash?:string,private issuanceHash?:string){}
    get supportsFinalize(){
        return this.hookHash?.toUpperCase()==='2795633B16C0F93424356A3BA676EA2807311674BDC64A1E4CB78302F0A56945'
            && this.issuanceHash?.toUpperCase()==='22A88DC211EBC305B9494D4CE4DB052CB949C4A8AFB56C126E3BB1848A0600DD';
    }
    finalize(domain:string,id:string){
        if(!this.supportsFinalize)throw new Error('This deployment does not support winner finalize');
        return this.send(6,'auction winner mint authorized',this.fields(domain,id));
    }
    bidHistory(cursor?:AuctionHistoryCursor){this.requireAuction();if(!this.hookHash)throw new Error("Missing auction Hook hash");return auctionBidPage(this.ctx,this.hookHash,cursor); }
    private requireAuction(){if(!this.supported)throw new Error('This deployment has no auction Hook');}
    async policy(options?:ReadOptions){
        this.requireAuction();const b=await this.ctx.readState(hex(sha512Half('_auction_config_v1')),options);return b?decodeAuctionPolicy(b):null;
    }
    async inspect(domain:string,options:ReadOptions={}){
        const {label,tld}=splitDomain(domain);
        if(!this.supported||tld!=='xah'||label.length>4)return {reserved:false,round:null,policy:null};
        auctionLabel(domain);
        const pinned={...options,ledgerHash:options.ledgerHash??await this.ctx.ledgerHash()};
        const [policy,raw]=await Promise.all([this.policy(pinned),this.ctx.readState(key(1,Buffer.from(label)),pinned)]);
        const round=raw?decodeRound(raw):null;
        return {reserved:!!round||!!((policy?.lengthMask??0)&(1<<(label.length-1))),policy,round};
    }
    async ledgerTime(ledgerHash:string){
        const result=await this.ctx.request({command:'ledger',ledger_hash:ledgerHash,transactions:false});
        const time=result.ledger?.close_time;
        if(result.validated!==true||(result.ledger_hash??result.ledger?.ledger_hash)!==ledgerHash||!Number.isSafeInteger(time)||time<0)throw new Error('Invalid validated ledger clock');
        return BigInt(time);
    }
    async refundDrops(address:string,options?:ReadOptions){
        this.requireAuction();const b=await this.ctx.readState(key(3,Buffer.from(decodeAccountID(address))),options);
        if(b&&b.length!==8)throw new Error('Invalid refund state');return b?.readBigUInt64BE()??0n;
    }
    private send(op:number,outcome:string,fields:Record<string,Buffer>,amount?:bigint){
        this.requireAuction();
        const account=this.ctx.signerAddress();if(!account||op===1&&account!==this.ctx.treasury)throw new Error('Authorized signer required');
        const HookParameters=Object.entries({xn_auction:Buffer.from([op]),...fields}).map(([name,value])=>({HookParameter:{HookParameterName:hex(Buffer.from(name)),HookParameterValue:hex(value)}}));
        return this.ctx.submit({TransactionType:amount===undefined?'Invoke':'Payment',...(op===1?{}:{Destination:this.ctx.treasury}),...(amount===undefined?{}:{Amount:amount.toString()}),HookParameters},{handler:'auction',returns:[outcome],status:op===4||op===5||op===6?'pending':'applied'});
    }
    configure(policy:AuctionPolicy){return this.send(1,'auction config set',{auction_config:encodeAuctionPolicy(policy)});}
    private fields(domain:string,id?:string):Record<string,Buffer>{
        if(id!==undefined&&!/^[a-f0-9]{64}$/i.test(id))throw new Error('Invalid round ID');
        return {label:Buffer.from(auctionLabel(domain)),...(id?{round:Buffer.from(id,'hex')}:{})};
    }
    bid(domain:string,drops:bigint,id?:string){if(drops<=0n||drops>maxDrops)throw new Error('Invalid bid');return this.send(2,'auction bid accepted',this.fields(domain,id),drops);}
    close(domain:string,id:string){return this.send(3,'auction winner fixed',this.fields(domain,id));}
    mint(domain:string,id:string){return this.send(4,'auction winner mint authorized',this.fields(domain,id));}
    withdrawRefund(){return this.send(5,'auction refund queued',{});}
}
