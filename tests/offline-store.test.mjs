import test from 'node:test';
import assert from 'node:assert/strict';
import {readStoredSession,AUTH_STORAGE_KEY,readSnapshot,writeSnapshot,readCoachCache,writeCoachCache,enqueue,queueItems,overlaySessions,overlayTemplates,pendingCoachIds,drainOutbox} from '../src/offline-store.js';
const storage=()=>{const m=new Map();return {get length(){return m.size;},key:i=>[...m.keys()][i],getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)};};
const row={id:'draft-1',user_id:'u1',date:'2026-12-05',type:'gym',coach_plan_id:'plan-1',rating_eligible:true,base_rows:[{weight:'42.5'}]};
test('previous SDK session is usable for local startup without creating a second token store',()=>{
 const s=storage();assert.equal(readStoredSession(s),null);
 s.setItem(AUTH_STORAGE_KEY,JSON.stringify({user:{id:'u1'},access_token:'sdk-token',refresh_token:'sdk-refresh'}));
 assert.equal(readStoredSession(s).user.id,'u1');assert.equal(s.length,1);
});
test('offline history and coach cache stay account scoped',()=>{
 const s=storage();writeSnapshot(s,'u1',{sessions:[{id:'one',routePoints:[1,2],date:'2026-12-04'}],templates:{},profile:{id:'u1'}});
 assert.equal(readSnapshot(s,'u2'),null);assert.equal(readSnapshot(s,'u1').sessions[0].routePoints.length,0);
 writeCoachCache(s,'u1',{access:true,latest:{id:'p1'}});assert.equal(readCoachCache(s,'u2'),null);assert.equal(readCoachCache(s,'u1').latest.id,'p1');
});
test('offline completion persists, retries exactly one id, and prevents duplicate coach save',async()=>{
 const s=storage();enqueue(s,'u1',{id:row.id,kind:'session',row});
 enqueue(s,'u1',{id:row.id,kind:'session',row:{...row,date:'2026-12-06'}});
 assert.equal(queueItems(s,'u1').length,1);assert.equal(queueItems(s,'u2').length,0);
 assert.deepEqual(pendingCoachIds(s,'u1'),['plan-1']);
 const local=overlaySessions([],queueItems(s,'u1'),v=>v)[0];
 assert.equal(local.rating_eligible,false);assert.equal(local.pending_sync,true);assert.equal(local.date,'2026-12-05');
 await assert.rejects(drainOutbox(s,'u1',{upload:async()=>{throw Error('offline');},ack:()=>{}}));
 assert.equal(queueItems(s,'u1').length,1);
 const remote=new Map();let calls=0;
 await drainOutbox(s,'u1',{upload:async item=>{calls++;remote.set(item.row.id,item.row);return item.row;},ack:()=>{}});
 assert.equal(remote.size,1);assert.equal(calls,1);assert.equal(queueItems(s,'u1').length,0);
});
test('storage failure blocks local completion; newer template is not overwritten locally',()=>{
 const s=storage();s.setItem=()=>{throw Error('quota');};
 assert.throws(()=>enqueue(s,'u1',{id:row.id,kind:'session',row}),/quota/);
 const newest={chest:{updatedAt:'2026-12-05T12:00:00Z',baseRows:[{weight:'100'}]}};
 const merged=overlayTemplates(newest,[{kind:'templates',rows:[{gym_group:'chest',updated_at:'2026-12-05T10:00:00Z',base_rows:[{weight:'50'}]}]}]);
 assert.equal(merged.chest.baseRows[0].weight,'100');
});
