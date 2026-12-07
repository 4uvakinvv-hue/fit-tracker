import {supabase} from './supabase.js';
import {draftKey,readDraft} from './gym-drafts.js';
import {recentResultsByExercise} from './coach-presentation.js';
import {readCoachCache,writeCoachCache,clearCoachCache,pendingCoachIds,readSnapshot} from './offline-store.js';
const running=new Map();
function localCompletedIds(storage,userId){
 return [...pendingCoachIds(storage,userId),...(readSnapshot(storage,userId)?.sessions||[]).filter(s=>s.confirmed!==false&&s.coach_plan_id).map(s=>s.coach_plan_id)];
}
export function cachedCoachBundle(userId,storage=localStorage){
 const cached=readCoachCache(storage,userId);
 if(!cached?.access)return cached;
 return {...cached,completedIds:[...new Set([...(cached.completedIds||[]),...localCompletedIds(storage,userId)])]};
}
export function fetchCoachBundle(userId,storage=localStorage,{afterPending=false}={}){
 const pending=running.get(userId);
 if(pending){
  if(!afterPending)return pending;
  return pending.catch(()=>{}).then(()=>fetchCoachBundle(userId,storage));
 }
 const task=(async()=>{
  const {data:access,error:accessError}=await supabase.functions.invoke('trainer-access',{body:{action:'status'}});
  if(accessError)throw accessError;
  if(!access?.active){
   clearCoachCache(storage,userId);
   return {access:false,latest:null,previousPlan:null,completedIds:[]};
  }
  let pointer;try{pointer=JSON.parse(storage.getItem('forma:coach-workout-current:'+userId));}catch{}
  const previousId=pointer?.planId&&readDraft(storage,draftKey(userId,'coach','plan',pointer.planId))?pointer.planId:null;
  const [latestResult,previousResult]=await Promise.all([
   supabase.from('coach_workout_plans').select('*').eq('user_id',userId).eq('status','published').order('created_at',{ascending:false}).order('id',{ascending:false}).limit(1).maybeSingle(),
   previousId?supabase.from('coach_workout_plans').select('*').eq('user_id',userId).eq('id',previousId).maybeSingle():null,
  ]);
  if(latestResult.error||previousResult?.error)throw latestResult.error||previousResult.error;
  const latest=latestResult.data,previousPlan=previousResult?.data||null,ids=[...new Set([latest?.id,previousPlan?.id].filter(Boolean))];
  let bundle;
  if(!ids.length){
   const intake=await supabase.from('coach_intakes').select('status').eq('user_id',userId).maybeSingle();
   if(intake.error)throw intake.error;
   bundle={access:true,latest:null,previousPlan:null,completedIds:[],intake:intake.data||null};
  }else{
   const [completion,profileResult,historyResult]=await Promise.all([
    supabase.from('sessions').select('coach_plan_id').eq('user_id',userId).in('coach_plan_id',ids).eq('confirmed',true),
    supabase.from('profiles').select('body_weight_kg').eq('id',userId).maybeSingle(),
    supabase.from('sessions').select('date,base_rows,extra_rows').eq('user_id',userId).eq('type','gym').eq('confirmed',true).order('date',{ascending:false}).order('created_at',{ascending:false}).limit(100),
   ]);
   if(completion.error||profileResult.error||historyResult.error)throw completion.error||profileResult.error||historyResult.error;
   bundle={access:true,latest,previousPlan,completedIds:(completion.data||[]).map(r=>r.coach_plan_id),bodyWeight:profileResult.data?.body_weight_kg==null?'':String(profileResult.data.body_weight_kg),previousByExercise:recentResultsByExercise(historyResult.data,3)};
  }
  writeCoachCache(storage,userId,bundle);
  return {...bundle,completedIds:[...new Set([...bundle.completedIds,...localCompletedIds(storage,userId)])]};
 })().finally(()=>running.delete(userId));
 running.set(userId,task);
 return task;
}
