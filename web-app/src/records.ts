export const NETWORKS = [
    {coin:21337,symbol:'XAH',name:'Xahau',placeholder:'r...'},
    {coin:144,symbol:'XRP',name:'XRP Ledger',placeholder:'r... or X...'},
    {coin:0,symbol:'BTC',name:'Bitcoin',placeholder:'bc1… or 1…'},
    {coin:60,symbol:'ETH',name:'Ethereum',placeholder:'0x…'},
    {coin:501,symbol:'SOL',name:'Solana',placeholder:'Base58 Solana address'},
    {coin:195,symbol:'TRX',name:'TRON',placeholder:'T…'},
] as const;
export {encodeAddress,decodeAddress} from '../../packages/sdk/src/addresses';
export function networkName(coin:number){return NETWORKS.find(n=>n.coin===coin)?.name??(coin===345?'Legacy SOL record (345)':coin===535?'Legacy Xahau record (535)':`Custom coin ${coin}`);}
export {GLOBAL_PROFILE_FIELDS as PROFILE_FIELDS} from '../../packages/sdk/src/text-records';

/* ---- Socials (ENS service text keys) + contenthash ------------------
   These are generic text records (op setText), written one at a time —
   separate from the batched 10 global profile keys. Keys match the
   protocol STANDARD_TEXT_KEYS / ENS_SERVICE_TEXT_KEYS namespace so the
   public resolver and other ENS-style tooling read them unchanged. */
export const SOCIAL_NETWORKS = [
    {key:'com.twitter', label:'X (Twitter)', symbol:'X',  base:'https://x.com/',            placeholder:'handle',     strip:['https://x.com/','https://twitter.com/','x.com/','twitter.com/','@']},
    {key:'com.github',  label:'GitHub',      symbol:'GH', base:'https://github.com/',       placeholder:'username',   strip:['https://github.com/','github.com/','@']},
    {key:'com.discord', label:'Discord',     symbol:'DC', base:'',                           placeholder:'username',   strip:['@']},
    {key:'com.reddit',  label:'Reddit',      symbol:'RD', base:'https://reddit.com/user/',   placeholder:'username',   strip:['https://www.reddit.com/user/','https://reddit.com/user/','reddit.com/user/','u/','/u/','@']},
    {key:'com.linkedin',label:'LinkedIn',    symbol:'in', base:'https://linkedin.com/in/',   placeholder:'profile-id', strip:['https://www.linkedin.com/in/','https://linkedin.com/in/','linkedin.com/in/','in/']},
    {key:'org.telegram',label:'Telegram',    symbol:'TG', base:'https://t.me/',              placeholder:'handle',     strip:['https://t.me/','t.me/','@']},
] as const;
export type SocialNetwork = typeof SOCIAL_NETWORKS[number];
export const SOCIAL_KEYS = SOCIAL_NETWORKS.map(s=>s.key) as readonly string[];
export const CONTENTHASH_KEY = 'contenthash';
/* Keys surfaced in their own sections, excluded from the Custom records list. */
export const PROMOTED_TEXT_KEYS = new Set<string>([...SOCIAL_KEYS, CONTENTHASH_KEY]);

export function socialNetwork(key:string){return SOCIAL_NETWORKS.find(s=>s.key===key);}
/** Store just the handle; strip pasted URL prefixes / @ so the saved value stays portable. */
export function normalizeSocial(key:string,value:string){
    const net=socialNetwork(key);const v=value.trim();
    if(!net)return v;
    let out=v;
    for(const p of net.strip){if(out.toLowerCase().startsWith(p.toLowerCase())){out=out.slice(p.length);break;}}
    return out.replace(/^\/+|\/+$/g,'').trim();
}
/** Full profile link rebuilt from the stored handle (empty when the network has no canonical URL, e.g. Discord). */
export function socialURL(key:string,value:string){const net=socialNetwork(key);return net&&net.base&&value?net.base+value:'';}

const CONTENTHASH_SCHEMES=['ipfs','ipns','ar','bzz','sia','onion'] as const;
/** ENS (EIP-1577) style contenthash — a decentralized-content URI, not a plain web URL. */
export function validateContenthash(value:string){
    const v=value.trim();
    if(!v)return'';
    const m=v.match(/^([a-z0-9]+):\/\//i);
    if(!m||!(CONTENTHASH_SCHEMES as readonly string[]).includes(m[1].toLowerCase()))
        return'Use a decentralized URI: '+CONTENTHASH_SCHEMES.map(s=>s+'://').join(', ');
    if(Buffer.byteLength(v)>128)return'Content hash must be 1..128 UTF-8 bytes';
    return'';
}
/** Gateway link for display on the public profile (ipfs/ipns via dweb.link, arweave via arweave.net). */
export function contenthashGateway(value:string){
    const v=(value||'').trim();let m;
    if((m=v.match(/^ipfs:\/\/(.+)$/i)))return'https://dweb.link/ipfs/'+m[1];
    if((m=v.match(/^ipns:\/\/(.+)$/i)))return'https://dweb.link/ipns/'+m[1];
    if((m=v.match(/^ar:\/\/(.+)$/i)))return'https://arweave.net/'+m[1];
    return'';
}
