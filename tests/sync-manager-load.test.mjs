import test from 'node:test';
import assert from 'node:assert/strict';
import {createSyncManager} from '../src/sync-manager.js';
for(const users of [10,100,500,1000]){
 test('synthetic '+users+' clients with overlapping lifecycle events use exactly two initial RPCs per account',async()=>{
   let calls=0;
   const start=performance.now();
   const managers=Array.from({length:users},(_,i)=>{const manager=createSyncManager();manager.setOwner('fixture-'+i);return manager});
   const request=async()=>{calls++;await Promise.resolve();return true;};
   const refresh=m=>Promise.all([m.run('core',request,{ttlMs:120000}),m.run('members',request,{ttlMs:180000})]);
   const burst=()=>Promise.all(managers.flatMap(m=>[refresh(m),refresh(m),refresh(m),refresh(m)]));
   await burst();assert.equal(calls,users*2);
   await burst();assert.equal(calls,users*2);
   // Clients are synthetic; the backend here is only a controllable request stub.
   assert.ok(performance.now()-start>=0);
 });
}
