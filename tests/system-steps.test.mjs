import test from 'node:test';
import assert from 'node:assert/strict';
import {readSystemSteps,stepDeadline,queueStepObservations,readPendingSteps,pendingStepUploads,displayStepRows,acknowledgeSteps} from '../src/system-steps.js';
const now=new Date(2026,11,23,12),day='2026-12-23',owner='user-a';
const sample=(value)=>({startDate:new Date(2026,11,23,0).toISOString(),endDate:now.toISOString(),value});
const provider=(samples=[sample(6718)])=>({isAvailable:async()=>({available:true}),checkAuthorization:async()=>({readAuthorized:['steps']}),queryAggregated:async()=>({samples})});
const fallback=(value=25000)=>({capability:async()=>({available:true,granted:true}),readDaily:async()=>({samples:[sample(value)]}),stop:async()=>{}});
const read=(health,recording,extra={})=>readSystemSteps({health,recording,owner,now,...extra});
const storage=()=>{const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v)};};
test('fresh Health Connect system aggregate wins; fallback never queried even with higher count',async()=>{
 let reads=0;const g=fallback();g.readDaily=async()=>{reads++;return {samples:[sample(25000)]}};
 const result=await read(provider(),g);
 assert.equal(result.mode,'health_connect');assert.deepEqual(result.daily,[{date:day,steps:6718}]);assert.equal(reads,0);
 const s=storage();assert.equal(queueStepObservations(s,owner,result,[])[0].steps,6718);
});
test('older supported Android / missing HC automatically uses Google recording without double counting',async()=>{
 const result=await read({isAvailable:async()=>({available:false})},fallback(8404));
 assert.equal(result.mode,'google_recording');assert.equal(result.fallback[0].steps,8404);
 const s=storage();const rows=queueStepObservations(s,owner,result,[]);
 assert.equal(rows.length,1);assert.equal(rows[0].source,'android_step_counter');
 const empty=await read(provider([]),fallback(8404));
 assert.equal(empty.mode,'google_recording');assert.equal(empty.fallback[0].steps,8404);
});
test('no provider and revoked permission keep history, not zero; deny HC not bypassed',async()=>{
 let queried=0;const g=fallback();g.readDaily=async()=>{queried++;return {samples:[]}};
 const result=await read({...provider(),checkAuthorization:async()=>({readAuthorized:[]})},g);
 assert.equal(result.status,'permission');assert.equal(queried,0);
 const unavailable=await read({isAvailable:async()=>({available:false})},{capability:async()=>({available:false})});
 assert.equal(unavailable.status,'unavailable');
 const s=storage(),stored=[{date:day,steps:1234,source:'health_connect'}];
 assert.deepEqual(queueStepObservations(s,owner,unavailable,stored),[]);assert.deepEqual(displayStepRows(stored,[]),stored);
});
test('hung system provider times out without fallback; retry succeeds',async()=>{
 let reads=0;const g=fallback();g.readDaily=async()=>{reads++;return {samples:[]}};
 const response=await read({...provider(),queryAggregated:()=>new Promise(()=>{})},g,{deadline:(fn,_ms,label)=>stepDeadline(fn,20,label)});
 assert.equal(response.status,'error');assert.equal(response.reason,'STEP_TIMEOUT');assert.equal(reads,0);
 const recovery=await read(provider(),g);assert.equal(recovery.status,'ready');
});
test('explicit zero only if observed; never sum sources or overwrite a manual day',async()=>{
 const result=await read(provider([sample(0)]),fallback(21000));
 assert.deepEqual(result.daily,[{date:day,steps:0}]);
 const s=storage(),manual=[{date:day,steps:1234,source:'manual_verified'}];
 assert.deepEqual(queueStepObservations(s,owner,result,manual),[]);
});
test('offline result persists through restart, appears pending, same day source replaced; server ack removes only matching entries',async()=>{
 const s=storage(),stored=[{date:day,steps:25000,source:'android_step_counter',updated_at:'2026-12-23T00:00:00Z'}];
 const result=await read(provider(),fallback());
 const rows=queueStepObservations(s,owner,result,stored);
 assert.equal(rows[0].steps,6718);assert.equal(readPendingSteps(s,'other').length,0);
 assert.equal(displayStepRows(stored,readPendingSteps(s,owner))[0].pending_sync,true);
 assert.equal(pendingStepUploads(rows,stored).length,1);
 assert.equal(acknowledgeSteps(s,owner,rows,[]).length,1);
 assert.equal(acknowledgeSteps(s,owner,rows,rows).length,0);
 assert.equal(pendingStepUploads(readPendingSteps(s,owner),rows).length,0);
});
test('newer server observation and manual corrections block stale queue writes; exact account pending isolation',()=>{
 const s=storage(),p={daily:[{date:day,steps:6000}],fallback:[],checkedAt:'2026-12-23T08:00:00Z'};
 const rows=queueStepObservations(s,owner,p,[]);
 assert.deepEqual(pendingStepUploads(rows,[{date:day,steps:7500,source:'health_connect',updated_at:'2026-12-23T09:00:00Z'}]),[]);
 assert.deepEqual(pendingStepUploads(rows,[{date:day,steps:7500,source:'manual_verified'}]),[]);
});

test('new observed same-as-server value supersedes a queued obsolete count',()=>{
 const s=storage(),prior={daily:[{date:day,steps:17000}],fallback:[],checkedAt:'2026-12-23T08:00:00Z'};
 const stored=[{date:day,steps:6700,source:'health_connect',updated_at:'2026-12-23T07:00:00Z'}];
 queueStepObservations(s,owner,prior,stored);
 const next=queueStepObservations(s,owner,{...prior,daily:[{date:day,steps:6700}],checkedAt:'2026-12-23T09:00:00Z'},stored);
 assert.deepEqual(pendingStepUploads(next,stored),[]);
});
