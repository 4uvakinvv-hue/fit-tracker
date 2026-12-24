// Device-only auth admission. The SDK remains the sole owner of access/refresh
// credentials. A cached user can open offline UI but never authorize a REST call.
const timeoutError=(reason='auth')=>Object.assign(new Error(reason==='transport'?'Не удалось связаться с сервером входа':'Сессию пока не удалось подтвердить'),{code:'SESSION_UNAVAILABLE',status:401,reason});
const transportFailure=e=>e?.name==='AuthRetryableFetchError'||e?.name==='TypeError'||e?.name==='AbortError'||e?.code==='SYNC_TIMEOUT'||[0,502,503,504,522,523,524].includes(e?.status);
export function createSessionAdmission(read,{isOnline=()=>true,timeoutMs=8000,now=Date.now}={}){
 return async function requireRemoteSession(owner){
  if(!owner)throw timeoutError();
  if(!isOnline())throw Object.assign(new Error('Нет интернета'),{code:'SYNC_OFFLINE'});
  let timer;
  try{
   const {data,error}=await Promise.race([read(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(timeoutError('transport')),timeoutMs);})]);
   const session=data?.session;
   if(error)throw timeoutError(transportFailure(error)?'transport':'auth');
   if(session?.user?.id!==owner||!session?.access_token||!Number.isFinite(session.expires_at)||session.expires_at*1000<=now())throw timeoutError();
   return session;
  }catch(error){if(transportFailure(error))throw timeoutError('transport');throw error;}finally{clearTimeout(timer);}
 };
}
// Supabase's fetchWithAuth uses the public API key as its Bearer fallback when
// getSession returned null/temporarily failed. Never allow this to reach a
// protected endpoint (including native transport). Do not alter auth requests,
// or attempt to replace/refresh/replay a mutation from a low-level fetch hook.
export function createAuthenticatedTransport(fetcher,{origin,publicKey,refreshTimeoutMs=12000}){
 return async function authenticatedFetch(input,init={}){
  const url=new URL(typeof input==='string'||input instanceof URL?String(input):input.url,origin);
  if(url.origin===origin&&(/^\/rest\/v1(?:\/|$)/.test(url.pathname)||/^\/functions\/v1(?:\/|$)/.test(url.pathname))){
   const headers=new Headers(init.headers||input?.headers),bearer=headers.get('authorization')||'';
   const token=bearer.match(/^Bearer\s+([^\s]+)$/i)?.[1];
   // A real access token is a JWT, not the public key. Signature/claims remain
   // exclusively server-validated. This is a rejection check, not authorization.
   if(!token||token===publicKey||token===headers.get('apikey')||token.split('.').length!==3){
    return new Response(JSON.stringify({code:'SESSION_UNAVAILABLE',message:'Сессия ещё не подтверждена'}),{status:401,headers:{'content-type':'application/json'}});
   }
  }
  if(url.origin===origin&&url.pathname==='/auth/v1/token'&&url.searchParams.get('grant_type')==='refresh_token'){
   // Prevent a hung network/auth fetch from keeping the SDK's single-flight
   // promise forever. The SDK alone decides whether to retry a network error.
   const controller=new AbortController(),external=init.signal||input?.signal;
   if(external?.aborted)throw Object.assign(new Error('Refresh cancelled'),{name:'AbortError'});
   const cancel=()=>controller.abort();
   external?.addEventListener('abort',cancel,{once:true});
   let timer;
   try{return await Promise.race([fetcher(input,{...init,signal:controller.signal}),new Promise((_,reject)=>{
    timer=setTimeout(()=>{controller.abort();reject(new TypeError('Session refresh network timeout'));},refreshTimeoutMs);
   })]);}finally{clearTimeout(timer);external?.removeEventListener('abort',cancel);}
  }
  return fetcher(input,init);
 };
}
