// Device-reported technical health, never request bodies, URLs, credentials or user content.
const INTERVAL_MS = 10 * 60_000;
const MAX_BACKOFF_MS = 60 * 60_000;
const MAX_COUNTER = 100_000;
const MAX_LATENCY_MS = 120_000;
const capped = (value, limit=MAX_COUNTER) => Math.min(limit, Math.max(0, Math.round(value)));
const countKeys = ['requests','failed','cancelled','auth_errors','save_errors','network_errors','retries','total_ms','max_ms'];
const platformValues = new Set(['android','ios','web']);
const osValues = new Set(['android','ios','windows','macos','linux','unknown']);
const blank = () => ({requests:0, failed:0, cancelled:0, auth_errors:0, save_errors:0, network_errors:0,
  retries:0, total_ms:0, max_ms:0, statuses:{}});
const clampDuration = value => capped(Number.isFinite(value)?value:0, MAX_LATENCY_MS);
const merge = (a,b) => {
  const out=blank();
  for(const key of countKeys) out[key]=key==='max_ms'?Math.max(a[key],b[key]):capped(a[key]+b[key],key==='total_ms'?MAX_LATENCY_MS*MAX_COUNTER:MAX_COUNTER);
  for(const counts of [a.statuses,b.statuses])for(const [k,v] of Object.entries(counts))out.statuses[k]=capped((out.statuses[k]||0)+v);
  return out;
};

// Only coarse OS classification. The raw User-Agent is never persisted or sent.
export function diagnosticDevice(platform, userAgent='') {
  const ua=String(userAgent);
  const detected=/(Android)/i.test(ua)?'android':/(iPhone|iPad|iPod)/i.test(ua)?'ios':/Windows/i.test(ua)?'windows':/Macintosh|Mac OS/i.test(ua)?'macos':/Linux/i.test(ua)?'linux':'unknown';
  const p=platformValues.has(platform)?platform:'web';
  return {platform:p,os:p==='web'?detected:p};
}

// Use the pathname transiently to classify; do not retain it or its query fragment.
function classify(input, init) {
  let path;
  try {path=new URL(typeof input==='string'||input instanceof URL?String(input):input.url).pathname;} catch{return null;}
  if(/\/rpc\/forma_(report|admin)_diagnostics_v1\/?$/.test(path))return null;
  const method=String(init?.method||input?.method||'GET').toUpperCase();
  const auth=/^\/auth\/v1(?:\/|$)/.test(path);
  const save=/^\/rest\/v1\/(sessions|plans|daily_steps|gym_templates)(?:\/|$)/.test(path)&&!['GET','HEAD'].includes(method)
    || /^\/rest\/v1\/rpc\/(forma_(?:save|sync_daily_steps|write|upsert|commit).*)\/?$/.test(path);
  return {auth,save};
}

export function createDiagnostics({now=()=>Date.now(),isOnline=()=>typeof navigator==='undefined'||navigator.onLine!==false,storage=()=>{try{return globalThis.localStorage;}catch{return null;}}}={}) {
  const storageKey=(user,platform)=>'forma:diagnostics:next:'+user+':'+platform;
  const getNext=(user,platform)=>{
    try{
      const raw=storage()?.getItem(storageKey(user,platform));
      const value=Number(raw);
      return value>now()&&value<=now()+MAX_BACKOFF_MS?value:null;
    }catch{return null;}
  };
  const saveNext=(ctx,value)=>{
    try{storage()?.setItem(storageKey(ctx.userId,ctx.platform),String(value));}catch{/* telemetry is optional */}
  };
  let state=null, generation=0;
  function setContext(userId,meta={}) {
    if(userId===state?.userId)return;
    ++generation;
    if(!userId){state=null;return;}
    const platform=platformValues.has(meta.platform)?meta.platform:'web';
    const os=osValues.has(meta.os)?meta.os:'unknown';
    const version=/^\d{1,4}\.\d{1,4}$/.test(meta.version||'')?meta.version:null;
    state={userId,platform,os,version,counts:blank(),started:now(),lastOk:null,lastSync:null,queue:null,
      running:false,nextAttempt:getNext(userId,platform),backoff:INTERVAL_MS};
  }
  function markSync(userId, {queueCount,confirmed=false}={}) {
    if(state?.userId!==userId)return;
    if(Number.isInteger(queueCount)&&queueCount>=0)state.queue=capped(queueCount,10000);
    if(confirmed)state.lastSync=now();
  }
  function markRetry(userId) {
    if(state?.userId===userId)state.counts.retries=capped(state.counts.retries+1);
  }
  function makeFetch(baseFetch) {
    return async (input,init)=>{
      const captured=state, stamp=generation, group=captured?classify(input,init):null;
      const start=now();
      let status=null,networkError=false,cancelled=false;
      try {
        const response=await baseFetch(input,init);
        status=Number(response?.status)||null;
        return response;
      } catch(error) {
        cancelled=error?.name==='AbortError';networkError=!cancelled;
        throw error;
      } finally {
        if(group&&captured===state&&stamp===generation){
          const c=state.counts, elapsed=clampDuration(now()-start);
          c.requests=capped(c.requests+1);
          c.total_ms=capped(c.total_ms+elapsed,MAX_COUNTER*MAX_LATENCY_MS);
          c.max_ms=Math.max(c.max_ms,elapsed);
          if(status>=100&&status<=599)c.statuses[status]=capped((c.statuses[status]||0)+1);
          if(cancelled)c.cancelled=capped(c.cancelled+1);
          const failure=networkError||status>=400;
          if(failure){
            c.failed=capped(c.failed+1);
            if(networkError)c.network_errors=capped(c.network_errors+1);
            if(group.auth||status===401||status===403)c.auth_errors=capped(c.auth_errors+1);
            if(group.save)c.save_errors=capped(c.save_errors+1);
          }else if(status>=200&&status<400){state.lastOk=now();}
        }
      }
    };
  }
  async function flush(userId,send) {
    const current=state;
    if(!current||current.userId!==userId||current.running||!isOnline())return false;
    const time=now();
    const deadline=Math.max(current.nextAttempt||0,getNext(current.userId,current.platform)||0);
    if(time<deadline)return false;
    if(!current.counts.requests&&!current.counts.retries&&current.queue===null)return false;
    // Rotate counters before awaiting so concurrently completed requests belong to the next window.
    const counts=current.counts,started=current.started;
    current.counts=blank();current.started=time;current.running=true;
    // Persist only the next permitted attempt, preventing launch/reload storms.
    saveNext(current,time+INTERVAL_MS);
    const stamp=generation;
    const asIso=value=>Number.isFinite(value)?new Date(value).toISOString():null;
    const report={version:current.version,platform:current.platform,os:current.os,
      span_seconds:capped((time-started)/1000,7*86400),
      last_ok_at:asIso(current.lastOk),last_sync_at:asIso(current.lastSync),queue_count:current.queue,
      ...counts};
    let success=false;
    try {
      // Send expected account explicitly only for server-side cross-account race guard.
      success=await send(userId,report)===true;
      return success;
    } catch {return false;}
    finally {
      if(state===current&&stamp===generation){
        if(!success){
          current.counts=merge(counts,current.counts);current.started=started;
          current.nextAttempt=now()+current.backoff;
          current.backoff=Math.min(current.backoff*2,MAX_BACKOFF_MS);
        }else{
          current.backoff=INTERVAL_MS;current.nextAttempt=now()+INTERVAL_MS;
        }
        saveNext(current,current.nextAttempt);current.running=false;
      }
    }
  }
  return {setContext,markSync,markRetry,makeFetch,flush};
}

export const diagnostics=createDiagnostics();
