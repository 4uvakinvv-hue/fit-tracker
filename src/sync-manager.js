// A single request coordinator for application reads. No tokens or user data are stored here.
const noop=()=>{};
export const rpcUnavailable=error=>['PGRST202','42883'].includes(error?.code);
export function classifySyncError(error,online=true){
 if(!online||error?.code==='SYNC_OFFLINE')return 'offline';
 if(error?.reason==='transport')return 'server';
 const code=String(error?.code||'');
 const status=Number(error?.status||error?.statusCode||0);
 const message=String(error?.message||'');
 if(status===401||['SESSION_UNAVAILABLE','PGRST301','PGRST303','refresh_token_already_used','refresh_token_not_found','session_not_found','bad_jwt'].includes(code))return 'auth';
 if(error?.name==='AbortError'||code==='SYNC_TIMEOUT'||[502,503,504,522,523,524].includes(status)||/failed to fetch|networkerror|network request failed|load failed|timeout/i.test(message))return 'server';
 return 'partial';
}
export function networkNotice(status){
 return {offline:'Нет интернета · локальные данные',server:'Не удалось получить ответ базы · локальные данные',auth:'Не удалось подтвердить сессию · локальные данные',partial:'Часть данных не обновилась · локальная копия'}[status]||'';
}
// Individual timeout/abort, not a race over an entire package. A slow optional request
// cannot discard a successful core read. Abort on account switching or navigation cleanup.
export async function boundedRead(build,{signal,timeoutMs=12000}={}){
 const controller=new AbortController();let timer;
 const cancel=()=>controller.abort(signal?.reason);
 if(signal?.aborted)cancel();else signal?.addEventListener('abort',cancel,{once:true});
 let rejectAbort;
 const abortRace=new Promise((_,reject)=>{rejectAbort=reject;});
 const reject=()=>rejectAbort(Object.assign(new Error('Request aborted'),{name:'AbortError'}));
 controller.signal.addEventListener('abort',reject,{once:true});
 if(controller.signal.aborted)reject();
 const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>{reject(Object.assign(new Error('Request timed out'),{code:'SYNC_TIMEOUT'}));controller.abort();},timeoutMs);});
 try{
  const result=await Promise.race([Promise.resolve().then(()=>{if(controller.signal.aborted)throw Object.assign(new Error('Request aborted'),{name:'AbortError'});return build(controller.signal);}),timeout,abortRace]);
  if(result?.error)throw Object.assign(new Error(result.error.message||'Request failed'),result.error,{status:result.status||result.error.status});
  return result?.data;
 }finally{clearTimeout(timer);signal?.removeEventListener('abort',cancel);controller.signal.removeEventListener('abort',reject);}
}
// Keyed single-flight with freshness and bounded backoff. Mutations can mark an in-flight
// read dirty so it gets exactly one trailing read, rather than racing an older snapshot.
export function createSyncManager({now=Date.now,onError=noop,isOnline=()=>true}={}){
 const slots=new Map();let generation=0,owner=null;
 function setOwner(next){
  if(next===owner)return;
  owner=next;generation++;
  for(const entry of slots.values())entry.controller?.abort();
  slots.clear();
 }
 function invalidate(key,{cancel=false}={}){const entry=slots.get(key);if(entry){entry.successAt=null;entry.retryAt=0;if(cancel)entry.controller?.abort();}}
 function run(key,task,{ttlMs=0,force=false,afterCurrent=false,retryBaseMs=3000,maxRetryMs=120000}={}){
  if(!owner||!isOnline())return Promise.resolve({ok:false,offline:true});
  let entry=slots.get(key);
  if(!entry){entry={successAt:null,failures:0,retryAt:0,inflight:null,follow:null};slots.set(key,entry);}
  if(entry.inflight){
   if(!afterCurrent&&!entry.controller?.signal.aborted)return entry.inflight;
   if(!entry.follow){
    const expected=generation;
    entry.follow=entry.inflight.then(()=>{
      entry.follow=null;
      if(expected!==generation||!isOnline())return {ok:false,cancelled:true};
      return run(key,task,{ttlMs,force:true,retryBaseMs,maxRetryMs});
    });
   }
   return entry.follow;
  }
  if(!force&&entry.retryAt>now())return Promise.resolve({ok:false,backoff:true,error:entry.lastError});
  if(!force&&entry.successAt!==null&&now()-entry.successAt<ttlMs)return Promise.resolve({ok:true,cached:true});
  const started=generation,controller=new AbortController();entry.controller=controller;
  const current=()=>started===generation&&!controller.signal.aborted;
  const promise=Promise.resolve().then(()=>task({signal:controller.signal,current})).then(value=>{
   if(!current())return {ok:false,cancelled:true};
   entry.successAt=now();entry.failures=0;entry.retryAt=0;entry.lastError=null;
   return {ok:true,value};
  }).catch(error=>{
   if(!current())return {ok:false,cancelled:true};
   entry.failures++;entry.lastError=error;entry.retryAt=now()+Math.min(maxRetryMs,retryBaseMs*2**Math.min(10,entry.failures-1));
   onError(key,error);
   return {ok:false,error};
  }).finally(()=>{if(entry.inflight===promise){entry.inflight=null;entry.controller=null;}});
  entry.inflight=promise;return promise;
 }
 function abortReads(){for(const item of slots.values())item.controller?.abort();}
 return {setOwner,run,invalidate,abortReads};
}
export function createSessionReader(auth){
 let pending=null;
 return ()=>{
  if(pending)return pending;
  const task=Promise.resolve().then(()=>auth.getSession()).finally(()=>{if(pending===task)pending=null;});
  pending=task;return task;
 };
}

// Read RPC v1 if present, fall back ONLY on missing-function errors while an older
// server is still installed. Once detected, do not probe missing RPC on every poll.
export function createReadApi(client){
 const missing=new Set();
 const read=(query,signal)=>boundedRead(s=>query().abortSignal(s),{signal,timeoutMs:25000});
 async function grouped(name,args,fallback,signal){
  if(!missing.has(name)){
   try{return await read(()=>client.rpc(name,args),signal);}
   catch(error){if(!rpcUnavailable(error))throw error;missing.add(name);}
  }
  return fallback(signal);
 }
 async function independently(queries,signal){
  const values={},errors={};
  await Promise.all(Object.entries(queries).map(async([key,build])=>{
   try{values[key]=await read(build,signal);}catch(error){errors[key]=error;}
  }));
  return {...values,errors};
 }
 return {
  core:(id,since,signal,revision=null)=>grouped('forma_sync_core',{p_since:since,...(revision?{p_sessions_revision:revision}:{})},s=>independently({
    profile:()=>client.from('profiles').select('*').eq('id',id).single(),
    sessions:()=>client.from('sessions').select('*').eq('user_id',id).order('date',{ascending:true}).order('created_at',{ascending:true}),
    plans:()=>client.from('plans').select('*').eq('user_id',id),
    daily_steps:()=>client.from('daily_steps').select('date,steps,source,updated_at').eq('user_id',id).gte('date',since).order('date',{ascending:true}),
    expedition_days:()=>client.from('expedition_days').select('event_date,distance,point_count,verified').eq('user_id',id).gte('event_date',since).order('event_date',{ascending:true}),
    boss:()=>client.from('boss_users').select('user_id').eq('user_id',id).maybeSingle(),
  },s),signal),
  members:(signal)=>grouped('forma_sync_members',{},s=>independently({
    leaderboard:()=>client.rpc('current_leaderboard'),
    avatars:()=>client.from('forma_profile_avatars').select('user_id,avatar_path'),
    member_latest:()=>client.rpc('forma_member_latest_activity'),
  },s),signal),
  archive:(signal)=>read(()=>client.rpc('previous_season_top5'),signal),
  templates:(id,signal)=>read(()=>client.from('gym_templates').select('*').eq('user_id',id),signal),
 };
}
