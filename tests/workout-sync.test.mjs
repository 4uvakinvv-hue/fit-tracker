import test from 'node:test';
import assert from 'node:assert/strict';
import {uploadWorkout,workoutPlanStatus,mapSavedPlan} from '../src/workout-sync.js';
import {enqueue,queueItems,drainOutbox,overlaySchedule} from '../src/offline-store.js';
const storage=()=>{const m=new Map();return {get length(){return m.size;},key:i=>[...m.keys()][i],getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)};};
const row={id:'fixture',user_id:'user-a',date:'2026-12-22',type:'gym',confirmed:true};
const plan={user_id:row.user_id,date:row.date,type:row.type,status:'completed',updated_at:'2026-12-22T13:00:00Z'};
test('server acknowledgement lost after insert, retry uses same id and does not clear local queue',async()=>{
 const s=storage();enqueue(s,row.user_id,{id:row.id,kind:'session',row});let attempts=0;const rows=new Map();
 const client={rpc:async(name,args)=>{assert.equal(name,'forma_save_workout');assert.equal(args.p_row.id,row.id);rows.set(row.id,args.p_row);if(++attempts===1)throw Error('response lost');return {data:{row,plan}};}};
 const drain=()=>drainOutbox(s,row.user_id,{upload:item=>uploadWorkout(client,item,row.user_id),ack:async()=>{}});
 await assert.rejects(drain(),/response lost/);assert.equal(queueItems(s,row.user_id).length,1);
 await drain();assert.equal(queueItems(s,row.user_id).length,0);assert.equal(rows.size,1);assert.equal(attempts,2);
});
test('partial response or wrong identity never confirms queue',async()=>{
 const item={row,queuedAt:'2026-12-22T13:00:00Z'};
 await assert.rejects(uploadWorkout({rpc:async()=>({data:{row}})},item,row.user_id),/подтвердить/);
 await assert.rejects(uploadWorkout({rpc:async()=>({data:{row:{...row,user_id:'other'},plan}})},item,row.user_id),/подтвердить/);
 await assert.rejects(uploadWorkout({rpc:async()=>({data:{row,plan}})},item,'other'),/account_changed/);
});
test('short walks keep planned calendar state and valid workouts completed',()=>{
 const walk={...row,type:'walk',steps:9999};assert.equal(workoutPlanStatus(walk),'planned');
 assert.equal(workoutPlanStatus({...walk,steps:10000}),'completed');
 assert.equal(overlaySchedule({},[{kind:'session',row:walk,queuedAt:'2026-12-22T13:00:00Z'}])[row.date].status,'planned');
 assert.deepEqual(mapSavedPlan(plan),{type:'gym',status:'completed',customTitle:'',updatedAt:plan.updated_at});
});
test('local acknowledgement failure preserves queue for next retry',async()=>{
 const s=storage();enqueue(s,row.user_id,{id:row.id,kind:'session',row});
 await assert.rejects(drainOutbox(s,row.user_id,{upload:async()=>({row,plan}),ack:async()=>{throw Error('disk full');}}),/disk full/);
 assert.equal(queueItems(s,row.user_id).length,1);
});
test('outbox retry increases intervals, does not block another user, manual retry bypasses backoff',async()=>{
 const {createWorkoutRetryGate}=await import('../src/workout-sync.js');
 let now=0;const gate=createWorkoutRetryGate(()=>now);
 assert.equal(gate.ready('a'),true);gate.fail('a');assert.equal(gate.ready('a'),false);assert.equal(gate.ready('b'),true);
 assert.equal(gate.ready('a',true),true);now=5000;assert.equal(gate.ready('a'),true);gate.fail('a');now=10000;assert.equal(gate.ready('a'),false);
 now=15000;assert.equal(gate.ready('a'),true);gate.success('a');assert.equal(gate.ready('a'),true);
});
