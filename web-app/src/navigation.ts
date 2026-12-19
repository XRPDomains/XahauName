/** Stay where the user is when a wallet connects: on Find a name (discover) or a public
 *  profile the connection takes effect in place rather than bouncing them to the collection.
 *  Only an implicit landing with no view context falls through to the portfolio. */
export function connectedWalletView(currentView:string,_hasDiscoveryContext:boolean){
 if(currentView==='profile-section')return currentView;
 if(currentView==='discover'||currentView==='auction'||currentView==='admin')return currentView;
 return 'portfolio';
}

export const profileSections={addresses:'wallet-records',profile:'profile-links',social:'social-records',other:'other-records',records:'custom-records',settings:'advanced'} as const;
export type ProfileSection=keyof typeof profileSections;
export type AppRoute={view:'admin'}|{view:'auction';name?:string}|{view:'discover';section?:'lookup';query?:string;referral?:string}|{view:'portfolio';section?:'claims'}|{view:'profile-section';name:string;section?:ProfileSection};
export function routeHash(route:AppRoute){
 if(route.view==='admin')return '#/admin';
 if(route.view==='auction')return '#/auction'+(route.name?'?name='+encodeURIComponent(route.name.replace(/\.xah$/,'')):'');
 if(route.view==='portfolio')return '#/my-names'+(route.section?'/'+route.section:'');
 if(route.view==='discover'){
  if(route.section)return '#/find/'+route.section;
  const params=new URLSearchParams();
  if(route.query)params.set('q',route.query);
  if(route.referral)params.set('ref',route.referral);
  return '#/find'+(params.size?'?'+params:'');
 }
 return '#/name/'+encodeURIComponent(route.name)+(route.section?'/'+route.section:'');
}
export function parseRoute(hash:string):AppRoute|null{
 if(!hash||hash==='#'||hash==='#/find')return{view:'discover'};
 if(hash.startsWith('#/find?')){
  const params=new URLSearchParams(hash.slice('#/find?'.length));
  const query=params.get('q')?.trim().toLowerCase();
  const referral=params.get('ref')?.trim();
  return {view:'discover',
   ...(query&&/^[a-z0-9](?:[a-z0-9-]{0,55}[a-z0-9])?(?:\.xah)?$/.test(query)?{query}:{}),
   ...(referral&&(/^r[1-9A-HJ-NP-Za-km-z]{24,34}$/.test(referral)||/^[a-z0-9](?:[a-z0-9-]{0,55}[a-z0-9])?\.xah$/.test(referral))?{referral}:{})};

 }
 if(hash==='#/admin')return{view:'admin'};
 if(hash.startsWith('#/auction?')){const name=new URLSearchParams(hash.slice(10)).get('name')?.trim().toLowerCase();return name&&/^[a-z0-9](?:[a-z0-9-]{0,55}[a-z0-9])?$/.test(name)?{view:'auction',name}:null;}
 if(hash==='#/auction')return{view:'auction'};
 if(hash==='#/find/lookup')return{view:'discover',section:'lookup'};
 if(hash==='#/my-names')return{view:'portfolio'};
 if(hash==='#/my-names/claims')return{view:'portfolio',section:'claims'};
 const match=/^#\/name\/([^/]+)(?:\/(addresses|profile|social|other|records|settings))?$/.exec(hash);
 if(!match)return null;
 try{
  const name=decodeURIComponent(match[1]);
  if(!/^[a-z0-9](?:[a-z0-9-]{0,55}[a-z0-9])?\.[a-z0-9]{2,8}$/.test(name))return null;
  return{view:'profile-section',name,...(match[2]?{section:match[2] as ProfileSection}:{})};
 }catch{return null;}
}
