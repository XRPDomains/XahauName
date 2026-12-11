import type {BuyArgs} from './types';
type Registrar<P,C,O>={buy(args:BuyArgs):Promise<P>;waitForOffer(domain:string,options:{timeoutMs:number;pollIntervalMs:number}):Promise<O>;claim(domain:string):Promise<C>};
/** Pay exactly once. A failed/declined claim never triggers another payment. */
export async function purchaseThenClaim<P,C,O=unknown>(registrar:Registrar<P,C,O>,args:BuyArgs,hooks:{purchased:(tx:P)=>void;claiming:(offer:O)=>void}){
    const purchase=await registrar.buy(args);
    try{hooks.purchased(purchase);const offer=await registrar.waitForOffer(`${args.label}.${args.tld}`,{timeoutMs:90000,pollIntervalMs:1500});hooks.claiming(offer);const claim=await registrar.claim(`${args.label}.${args.tld}`);return{purchase,claim,pendingClaim:false as const};}
    catch(error){return{purchase,pendingClaim:true as const,error};}
}
