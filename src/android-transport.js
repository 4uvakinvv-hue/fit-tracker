// Native HTTP is the primary Android transport for authenticated JSON API traffic.
// Keep the SDK as the sole authority for token refresh and mutation retries.
// A response lost after a write cannot safely be replayed by a transport.
const SAFE_READ_RPCS=new Set(['forma_sync_core','forma_sync_members','feed_recent','feed_unread_count',
 'current_leaderboard','forma_member_latest_activity','previous_season_top5']);
const HEADERS=new Set(['apikey','authorization','accept','content-type','x-client-info','x-supabase-api-version',
 'prefer','range','range-unit','accept-profile','content-profile','x-upsert','x-idempotency-key']);
const RESPONSE_HEADERS=new Set(['content-type','content-range','range-unit','retry-after','www-authenticate',
 'x-supabase-api-version','x-sb-error-code','preference-applied']);
const abortError=()=>Object.assign(new Error('Request cancelled'),{name:'AbortError'});
const timeoutError=()=>Object.assign(new TypeError('System network request timed out'),{code:'SYNC_TIMEOUT'});
function route(input,init,origin){
 if(typeof input!=='string'&&!(input instanceof URL))return null;
 let url;try{url=new URL(String(input));}catch{return null;}
 if(url.origin!==origin||url.protocol!=='https:'||url.username||url.password||url.hash)return null;
 const auth=/^\/auth\/v1(?:\/|$)/.test(url.pathname);
 const rest=/^\/rest\/v1(?:\/|$)/.test(url.pathname);
 const functions=/^\/functions\/v1(?:\/|$)/.test(url.pathname);
 if(!auth&&!rest&&!functions)return null;
 const method=(init.method||'GET').toUpperCase();
 if(!['GET','HEAD','POST','PUT','PATCH','DELETE'].includes(method))return null;
 const rawHeaders=new Headers(init.headers);
 if(!rawHeaders.get('apikey'))return null;
 const headers={};rawHeaders.forEach((v,k)=>{if(HEADERS.has(k))headers[k]=v;});
 let data;
 if(init.body!=null){
   if(typeof init.body!=='string'||!/^application\/json(?:\s*;|$)/i.test(rawHeaders.get('content-type')||''))return null;
   try{data=JSON.parse(init.body);}catch{return null;}
 }
 const rpc=url.pathname.match(/^\/rest\/v1\/rpc\/([a-z0-9_]+)$/)?.[1];
 const safeRead=rest&&(['GET','HEAD'].includes(method)||(method==='POST'&&SAFE_READ_RPCS.has(rpc)));
 const refresh=auth&&url.pathname==='/auth/v1/token'&&url.searchParams.get('grant_type')==='refresh_token'&&method==='POST';
 return {url,method,headers,data,refresh,safeRead};
}
function deadline(task,signal,ms,onTimeout){
 if(signal?.aborted)return Promise.reject(abortError());
 let timer,listener;
 const stop=new Promise((_,reject)=>{
   listener=()=>reject(abortError());signal?.addEventListener('abort',listener,{once:true});
   timer=setTimeout(()=>{onTimeout?.();reject(timeoutError());},ms);
 });
 return Promise.race([Promise.resolve().then(task),stop]).finally(()=>{
   clearTimeout(timer);signal?.removeEventListener('abort',listener);
 });
}
function toResponse(r,route){
 if(!r||!Number.isInteger(r.status)||r.status<200||r.status>599)throw new TypeError('Invalid system network response');
 if(r.url&&new URL(r.url).origin!==route.url.origin)throw new TypeError('Unexpected system network origin');
 // The native connection must not follow redirects with credentials.
 if(r.status>=300&&r.status<400&&r.status!==304)throw new TypeError('API returned unexpected redirect');
 const h=new Headers();for(const [k,v] of Object.entries(r.headers||{})){
   if(RESPONSE_HEADERS.has(k.toLowerCase()))h.set(k,String(v));
 }
 if(!h.has('content-type'))h.set('content-type','application/json');
 const jsonType=/(?:\/|\+)json(?:\s*;|$)/i.test(h.get('content-type')||'');
 const body=route.method==='HEAD'||[204,205,304].includes(r.status)?null:
   jsonType?JSON.stringify(r.data??null):typeof r.data==='string'?r.data:JSON.stringify(r.data??null);
 return new Response(body,{status:r.status,headers:h});
}
export function createAndroidTransport({webFetch,nativeRequest,isNative=()=>false,origin,nativeDeadlineMs=16000,webDeadlineMs=7500}){
 let nextRefreshViaWeb=false;
 return async (input,init={})=>{
   const selected=isNative()&&route(input,init,origin);
   if(!selected)return webFetch(input,init);
   const external=init.signal;
   if(external?.aborted)throw abortError();
   const web=async()=>{
     const c=new AbortController(),cancel=()=>c.abort();
     external?.addEventListener('abort',cancel,{once:true});
     try{return await deadline(()=>webFetch(input,{...init,signal:c.signal}),external,webDeadlineMs,()=>c.abort());}
     finally{external?.removeEventListener('abort',cancel);}
   };
   // Only an independent SDK retry may change the token-refresh route. Never
   // send the same refresh POST twice from a single transport invocation.
   if(selected.refresh&&nextRefreshViaWeb){nextRefreshViaWeb=false;return web();}
   const options={url:selected.url.href,method:selected.method,headers:selected.headers,
     connectTimeout:5000,readTimeout:8500,disableRedirects:true,responseType:'json'};
   if(selected.data!==undefined)options.data=selected.data;
   try{
     const r=await deadline(()=>nativeRequest(options),external,nativeDeadlineMs);
     if(external?.aborted)throw abortError();
     return toResponse(r,selected);
   }catch(error){
     if(external?.aborted||error?.name==='AbortError')throw abortError();
     if(selected.refresh)nextRefreshViaWeb=true;
     if(!selected.safeRead)throw new TypeError('System network request failed');
     // Only a genuinely non-mutating read may use the other route after
     // a transport failure. A returned 401/403/5xx is never replayed.
     return web();
   }
 };
}
