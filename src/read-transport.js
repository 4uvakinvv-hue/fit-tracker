// Retry only non-mutating reads, through the same HTTPS Supabase origin.
// Do not replay password/refresh-token requests or mutation POSTs.
const READ_RPCS=new Set(['forma_sync_core','forma_sync_members','feed_recent','feed_unread_count',
 'current_leaderboard','forma_member_latest_activity','previous_season_top5']);
const TABLES=new Set(['profiles','sessions','plans','daily_steps','expedition_days','boss_users',
 'forma_profile_avatars','gym_templates','forma_challenge_attempts','forma100_baselines']);
const ALLOWED_HEADERS=new Set(['apikey','authorization','accept','content-type','x-client-info','prefer','range',
 'range-unit','accept-profile','content-profile']);
const abortError=()=>Object.assign(new Error('Read cancelled'),{name:'AbortError'});
const timeoutError=()=>Object.assign(new Error('Read timed out'),{code:'SYNC_TIMEOUT'});
function route(input,init,origin){
 if(typeof input!=='string'&&!(input instanceof URL))return null;
 let url;try{url=new URL(String(input));}catch{return null;}
 if(url.origin!==origin||url.protocol!=='https:'||url.username||url.password||url.hash)return null;
 const method=(init?.method||'GET').toUpperCase();
 const rpc=url.pathname.match(/^\/rest\/v1\/rpc\/([a-z0-9_]+)$/)?.[1];
 const table=url.pathname.match(/^\/rest\/v1\/([a-z0-9_]+)$/)?.[1];
 if(method==='POST'&&READ_RPCS.has(rpc)){
   if(typeof init?.body!=='string')return null;
   try{const data=JSON.parse(init.body);if(!data||typeof data!=='object'||Array.isArray(data))return null;
     return {url,method,data};}catch{return null;}
 }
 if(method==='GET'&&(TABLES.has(table)||READ_RPCS.has(rpc)))return {url,method};
 return null;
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
function transportResponse(r,origin){
 if(!r||!Number.isInteger(r.status)||r.status<200||r.status>599)throw Error('Invalid read response');
 // Do not accept cross-origin redirects or propagate auth/cookie headers.
 if(r.url&&new URL(r.url).origin!==origin)throw Error('Unexpected read origin');
 const h=new Headers();
 for(const [k,v] of Object.entries(r.headers||{})){
   if(['content-type','content-range','range-unit','retry-after','www-authenticate'].includes(k.toLowerCase()))
     h.set(k,String(v));
 }
 if(!h.has('content-type'))h.set('content-type','application/json');
 return new Response([204,205,304].includes(r.status)?null:typeof r.data==='string'?r.data:JSON.stringify(r.data??null),
   {status:r.status,headers:h});
}
export function createReadTransport({webFetch,nativeRequest,isNative=()=>false,origin,webDeadlineMs=7500,nativeDeadlineMs=14000}){
 return async (input,init={})=>{
   const eligible=isNative()&&route(input,init,origin);
   if(!eligible)return webFetch(input,init);
   const external=init.signal;
   if(external?.aborted)throw abortError();
   const controller=new AbortController();
   const cancel=()=>controller.abort();
   external?.addEventListener('abort',cancel,{once:true});
   try{
     return await deadline(async()=>{
       const response=await webFetch(input,{...init,signal:controller.signal});
       if(!response.ok||[204,205,304].includes(response.status))return response;
       // fetch may return headers but stall on body. Keep the whole read bounded.
       const body=await response.arrayBuffer();
       const headers=new Headers(response.headers);
       headers.delete('content-encoding');headers.delete('content-length');
       return new Response(body,{status:response.status,statusText:response.statusText,headers});
     },external,webDeadlineMs,()=>controller.abort());
   }catch(error){
     if(external?.aborted)throw abortError();
     // A timeout or transport exception only. Never retry received HTTP errors.
     controller.abort();
     const headers={};new Headers(init.headers).forEach((value,k)=>{
       if(ALLOWED_HEADERS.has(k.toLowerCase()))headers[k]=value;
     });
     // The native route is allowed only with existing SDK auth, never invent a session.
     if(!headers.authorization||!headers.apikey||headers.authorization===('Bearer '+headers.apikey))throw error;
     const options={url:eligible.url.href,method:eligible.method,headers,
       connectTimeout:5000,readTimeout:8500,disableRedirects:true,responseType:'json'};
     if(eligible.method==='POST')options.data=eligible.data;
     const result=await deadline(()=>nativeRequest(options),external,nativeDeadlineMs);
     if(external?.aborted)throw abortError();
     return transportResponse(result,origin);
   }finally{external?.removeEventListener('abort',cancel);}
 };
}
