import {normalizeStepSamples,stepsReadStart,stepsDateKey,stepsFreshness,selectStepRows} from './steps-sync.js';
const timeout=(ms,label)=>Object.assign(new Error(label+' timeout'),{code:'STEP_TIMEOUT'});
export async function stepDeadline(fn,ms=12000,label='provider'){
 let timer;
 try{return await Promise.race([Promise.resolve().then(fn),new Promise((_,reject)=>{timer=setTimeout(()=>reject(timeout(ms,label)),ms);})]);}
 finally{clearTimeout(timer);}
}
// Source selection is based on actual runtime capabilities and observations,
// never a device-brand blacklist. A permission denial or read failure is not
// permission to silently use a different collector.
export async function readSystemSteps({health,recording,owner,now=new Date(),manual=false,fullHistory=false,deadline=stepDeadline}){
 const limit=(fn,name,ms=12000)=>deadline(fn,ms,name);
 const result={mode:'none',status:'unavailable',daily:[],fallback:[],history:false,checkedAt:now.toISOString(),reason:null,fullHistory};
 let availability;
 try{availability=await limit(()=>health.isAvailable(),'Health Connect availability');}
 catch(error){return {...result,status:'error',reason:error.code||'availability_error'};}
 if(availability?.available){
  const flags={read:['steps'],write:[],requestHistoryAccess:true};
  let auth;
  try{
   auth=await limit(()=>health.checkAuthorization(flags),'Health Connect permissions');
   if(manual&&(!auth?.readAuthorized?.includes('steps')||auth?.historyAccessAvailable&&!auth?.historyAccessAuthorized))
      auth=await limit(()=>health.requestAuthorization(flags),'Health Connect permission dialog',90000);
  }catch(error){return {...result,mode:'health_connect',status:'error',reason:error.code||'permission_error'};}
  if(!auth?.readAuthorized?.includes('steps'))return {...result,mode:'health_connect',status:'permission'};
  result.history=!!auth.historyAccessAuthorized;
  let start=stepsReadStart(now,auth);
  if(!fullHistory){const recent=new Date(now);recent.setDate(recent.getDate()-29);recent.setHours(0,0,0,0);if(recent>start)start=recent;}
  try{
   const response=await limit(()=>health.queryAggregated({dataType:'steps',startDate:start.toISOString(),endDate:now.toISOString(),bucket:'day',aggregation:'sum'}),'Health Connect daily aggregate');
   if(!Array.isArray(response?.samples))throw Error('Missing aggregate samples');
   result.daily=normalizeStepSamples(response.samples,now);
   result.mode='health_connect';result.status=result.daily.length?'ready':'stale';
   if(!stepsFreshness(result.daily,now).stale){
    // HC has fresh data. Never query or sum a competing source in this case.
    if(recording)void limit(()=>recording.stop({userId:owner}),'Recording stop').catch(()=>{});
    return result;
   }
   // HC works but has no fresh observation (common on earlier Android). Try
   // Google-owned on-device recording, not our own sensor accumulation.
  }catch(error){return {...result,mode:'health_connect',status:'error',reason:error.code||'aggregate_error'};}
 }
 if(!recording)return {...result,reason:availability?.reason||'no_recording'};
 try{
  let caps=await limit(()=>recording.capability(),'Recording capability');
  if(!caps?.available)return {...result,reason:caps?.reason||availability?.reason||'no_system_provider'};
  if(!caps.granted&&manual){
   await limit(()=>recording.requestPermission(),'Activity permission dialog',90000);
   caps=await limit(()=>recording.capability(),'Recording permission check');
  }
  if(!caps.granted)return {...result,mode:'google_recording',status:'permission'};
  const data=await limit(()=>recording.readDaily({userId:owner}),'Google Recording daily aggregate',20000);
  if(!Array.isArray(data?.samples))throw Error('Missing Recording samples');
  result.fallback=normalizeStepSamples(data.samples,now);
  result.mode='google_recording';result.status=result.fallback.length?'ready':'stale';
  result.reason=data.reason||null;
  return result;
 }catch(error){return {...result,mode:'google_recording',status:'error',reason:error.code||'recording_error'};}
}
const cacheKey=owner=>'forma:steps-pending:v3:'+owner;
const validRow=r=>r&&/^\d{4}-\d{2}-\d{2}$/.test(r.date)&&Number.isSafeInteger(r.steps)&&r.steps>=0&&r.steps<=2147483647&&['health_connect','android_step_counter'].includes(r.source)&&Number.isFinite(Date.parse(r.updated_at));
export function readPendingSteps(storage,owner){
 try{const parsed=JSON.parse(storage.getItem(cacheKey(owner)));return parsed?.owner===owner&&Array.isArray(parsed.rows)?parsed.rows.filter(validRow):[];}catch{return [];}
}
// Never sum sources; HC wins per day; newer same-source replaces older, and a
// manual server verification is never replaced. Preserve pending observation
// timestamps so delayed upload can't masquerade as a newly measured result.
export function combinePendingSteps(previous,observations){
 const rows=new Map(previous.filter(validRow).map(r=>[r.date,r]));
 for(const r of observations.filter(validRow)){
  const old=rows.get(r.date);
  if(!old||old.source!=='health_connect'&&r.source==='health_connect'||old.source===r.source&&Date.parse(old.updated_at)<=Date.parse(r.updated_at))rows.set(r.date,r);
 }
 return [...rows.values()].sort((a,b)=>a.date.localeCompare(b.date)).slice(-400);
}
export function queueStepObservations(storage,owner,provider,stored){
 const candidates=selectStepRows(provider.daily,[],provider.fallback,stored);
 const next=combinePendingSteps(readPendingSteps(storage,owner),candidates.map(r=>({...r,updated_at:provider.checkedAt})));
 storage.setItem(cacheKey(owner),JSON.stringify({owner,rows:next}));
 return next;
}
export function pendingStepUploads(pending,stored){
 const accepted=new Map(stored.map(r=>[r.date,r]));
 return pending.filter(r=>{
  const old=accepted.get(r.date);
  if(!old)return true;
  if(old.source==='manual_verified'||old.source==='health_connect'&&r.source!=='health_connect')return false;
  if(old.source===r.source&&Date.parse(old.updated_at)>Date.parse(r.updated_at))return false;
  return old.steps!==r.steps||old.source!==r.source;
 });
}
export function displayStepRows(stored,pending){
 const rows=new Map(stored.map(r=>[r.date,r]));
 for(const r of pendingStepUploads(pending,stored))rows.set(r.date,{...r,pending_sync:true});
 return [...rows.values()].sort((a,b)=>a.date.localeCompare(b.date));
}
export function acknowledgeSteps(storage,owner,sent,confirmed){
 const matched=new Map(confirmed.map(r=>[r.date,r]));
 const sentByDay=new Map(sent.map(r=>[r.date,r]));
 const remaining=readPendingSteps(storage,owner).filter(r=>{
  const s=sentByDay.get(r.date);if(!s||s.updated_at!==r.updated_at||s.source!==r.source||s.steps!==r.steps)return true;
  // A response containing authoritative row acknowledges even if server
  // correctly chose a newer/manual source. Never discard an unacknowledged date.
  return !matched.has(r.date);
 });
 storage.setItem(cacheKey(owner),JSON.stringify({owner,rows:remaining}));
 return remaining;
}
