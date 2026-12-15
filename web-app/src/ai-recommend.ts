import {escapeHTML as esc} from './views';

/* AI Recommended names for "Find a name" — mirrors XRPName's block, native TS.
   Calls the shared, TLD-agnostic backend (POST /api/domains/AIRecommend with
   tlds:['xah']); hides silently on empty/error so it never nags. Debounced +
   in-memory cached so it doesn't spam the AI endpoint while the user types. */

export interface AiSuggestion { name:string; category?:string; }

interface AiRecommendOptions {
    container:HTMLElement;
    tld:string;                 // 'xah'
    onPick:(name:string)=>void; // fill search + check availability
}

const CACHE_TTL_MS = 5*60*1000;
const LIMIT = 12;
const DEBOUNCE_MS = 600;

export function createAiRecommend(opts:AiRecommendOptions){
    const cache = new Map<string,{items:AiSuggestion[];exp:number}>();
    let lastQuery = '';
    let enabled = true;
    let timer:ReturnType<typeof setTimeout>|undefined;
    let abort:AbortController|undefined;

    function hide(){ opts.container.hidden = true; opts.container.replaceChildren(); }

    function head(query:string, withRefresh:boolean){
        const chip = query ? ` · <span class="ai-rec-chip">${esc(query)}</span>` : '';
        const refresh = withRefresh
            ? '<button type="button" class="ai-rec-refresh" data-action="refresh" aria-label="Refresh suggestions" title="Refresh suggestions">↻</button>'
            : '';
        return `<div class="ai-rec-head"><h3 class="ai-rec-title">AI Recommended${chip}</h3>${refresh}</div>`;
    }

    function renderSkeleton(query:string){
        let cells = '';
        for(let i=0;i<LIMIT;i++) cells += '<div class="ai-rec-card ai-rec-skeleton" aria-hidden="true"></div>';
        opts.container.innerHTML = head(query,false) + `<div class="ai-rec-grid">${cells}</div>`;
        opts.container.hidden = false;
    }

    function render(query:string, items:AiSuggestion[]){
        if(!items.length){ hide(); return; }
        const cards = items.map(it =>
            `<button type="button" class="ai-rec-card" data-name="${esc(it.name)}">`
            + `<span class="ai-rec-name">${esc(it.name)}</span>`
            + (it.category ? `<span class="ai-rec-cat">${esc(it.category)}</span>` : '')
            + '</button>').join('');
        opts.container.innerHTML = head(query,true) + `<div class="ai-rec-grid">${cards}</div>`;
        opts.container.hidden = false;
    }

    function normalize(data:unknown):AiSuggestion[]{
        if(!Array.isArray(data)) return [];
        const out:AiSuggestion[] = [];
        for(const raw of data){
            const d = raw as {Domain?:string;Tld?:string;Category?:string};
            const label = (d.Domain||'').trim();
            if(!label || !/[a-z0-9]/i.test(label)) continue;
            const name = d.Tld ? `${label}.${d.Tld}` : (label.includes('.') ? label : `${label}.${opts.tld}`);
            if(name.includes('.')) out.push({name:name.toLowerCase(), category:d.Category});
        }
        return out;
    }

    async function fetchSuggestions(query:string){
        const key = query.toLowerCase();
        const cached = cache.get(key);
        if(cached && cached.exp > Date.now()){ render(query, cached.items); return; }
        abort?.abort();
        abort = new AbortController();
        renderSkeleton(query);
        try{
            const res = await fetch('/api/domains/AIRecommend',{
                method:'POST',
                headers:{'Content-Type':'application/json'},
                body:JSON.stringify({query, tlds:[opts.tld], limit:LIMIT}),
                signal:abort.signal,
            });
            const j = await res.json().catch(()=>null) as {isOK?:boolean;data?:unknown}|null;
            if(!j || j.isOK !== true){ if(query===lastQuery) hide(); return; }
            const items = normalize(j.data);
            cache.set(key,{items, exp:Date.now()+CACHE_TTL_MS});
            if(query===lastQuery) render(query, items);
        }catch(e){
            if((e as {name?:string})?.name !== 'AbortError' && query===lastQuery) hide();
        }
    }

    opts.container.addEventListener('click', e => {
        const target = e.target as HTMLElement;
        if(target.closest('[data-action="refresh"]')){
            cache.delete(lastQuery.toLowerCase());
            if(lastQuery) void fetchSuggestions(lastQuery);
            return;
        }
        const card = target.closest<HTMLElement>('.ai-rec-card[data-name]');
        if(card && card.dataset.name) opts.onPick(card.dataset.name);
    });

    return {
        update(raw:string){
            if(!enabled) return;
            const q = raw.trim().replace(new RegExp('\\.'+opts.tld+'$','i'),'').toLowerCase();
            lastQuery = q;
            if(timer) clearTimeout(timer);
            if(q.length < 1){ hide(); return; }
            timer = setTimeout(()=>{ if(q===lastQuery) void fetchSuggestions(q); }, DEBOUNCE_MS);
        },
        clear(){ if(timer) clearTimeout(timer); abort?.abort(); lastQuery=''; hide(); },
        enable(){ enabled=true; },
        disable(){ enabled=false; hide(); },
    };
}
