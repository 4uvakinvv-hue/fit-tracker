// One atomic server transaction; an ambiguous/network response is never an acknowledgement.
export function workoutPlanStatus(row) {
  return row.type==='walk' && Number(row.steps||0)<10000?'planned':'completed';
}
export async function uploadWorkout(supabase,item,userId) {
  if(item?.row?.user_id!==userId || !item.row.id)throw Error('account_changed');
  const args={p_row:item.row,p_queued_at:item.queuedAt};
  if(item.expeditionDays?.length)args.p_expedition_days=item.expeditionDays;
  if(item.emitGpsFinish===true)args.p_emit_gps_finish=true;
  const {data,error}=await supabase.rpc('forma_save_workout',args);
  if(error)throw error;
  if(data?.row?.id!==item.row.id || data.row.user_id!==userId ||
     data.row.date!==item.row.date || data.row.type!==item.row.type ||
     !data.plan || data.plan.user_id!==userId || data.plan.date!==item.row.date)
    throw Error('Не удалось подтвердить полное сохранение тренировки');
  return data;
}
export function mapSavedPlan(plan) {
  return {type:plan.type,status:plan.status,customTitle:plan.custom_title||'',updatedAt:plan.updated_at};
}

// Bounded exponential retry scheduling per signed-in account. Explicit manual
// retry or network recovery may retry immediately; background polls cannot.
export function createWorkoutRetryGate(now=Date.now){
 const failures=new Map();
 return {
  ready:(id,force=false)=>force||!(failures.get(id)?.nextAt>now()),
  fail:id=>{const n=(failures.get(id)?.count||0)+1;failures.set(id,{count:n,nextAt:now()+Math.min(120000,5000*2**Math.min(5,n-1))});},
  success:id=>failures.delete(id)
 };
}
