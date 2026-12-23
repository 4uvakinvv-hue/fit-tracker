import test from 'node:test';
import assert from 'node:assert/strict';
import {boundedRead,createSyncManager,createSessionReader,createReadApi,classifySyncError,networkNotice} from '../src/sync-manager.js';
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};

test('coalesces overlapping launch, focus and resume requests; respects TTL',async()=>{
 let now=1000,calls=0;
 const gate=deferred(),m=createSyncManager({now:()=>now});m.setOwner('u');
 const task=()=>{calls++;return gate.promise;};
 const a=m.run('core',task,{ttlMs:1000}),b=m.run('core',task,{ttlMs:1000}),c=m.run('core',task,{ttlMs:1000});
 assert.equal(a,b);assert.equal(b,c);gate.resolve('fresh');
 assert.equal((await a).value,'fresh');assert.equal(calls,1);
 now+=999;assert.equal((await m.run('core',task,{ttlMs:1000})).cached,true);assert.equal(calls,1);
 now+=1;await m.run('core',task,{ttlMs:1000});assert.equal(calls,2);
});
test('a mutation waits for one trailing read instead of racing a stale snapshot',async()=>{
 const gate=deferred(),m=createSyncManager();m.setOwner('u');let calls=0;
 const a=m.run('core',()=>{calls++;return gate.promise;});
 const b=m.run('core',()=>{calls++;return 'new';},{force:true,afterCurrent:true});
 const c=m.run('core',()=>{calls++;return 'also';},{force:true,afterCurrent:true});
 assert.equal(b,c);gate.resolve('old');await a;assert.equal((await b).value,'new');assert.equal(calls,2);
});
test('account change cancels old read and suppresses trailing request',async()=>{
 const gate=deferred(),m=createSyncManager();m.setOwner('u1');let oldWrites=0,follow=0;
 const a=m.run('core',async({current})=>{await gate.promise;if(current())oldWrites++;});
 const b=m.run('core',()=>{follow++;},{afterCurrent:true});
 await Promise.resolve();m.setOwner('u2');gate.resolve();
 assert.equal((await a).cancelled,true);assert.equal((await b).cancelled,true);
 assert.equal(oldWrites,0);assert.equal(follow,0);assert.equal((await m.run('core',()=>42)).value,42);
});
test('offline skips network; backoff grows and reconnect succeeds with one request',async()=>{
 let online=false,now=0,calls=0;
 const m=createSyncManager({isOnline:()=>online,now:()=>now});m.setOwner('u');
 const task=()=>{calls++;throw Object.assign(Error('server'),{status:503});};
 assert.equal((await m.run('core',task)).offline,true);assert.equal(calls,0);
 online=true;assert.equal((await m.run('core',task)).ok,false);
 now=2999;assert.equal((await m.run('core',task)).backoff,true);assert.equal(calls,1);
 now=3000;await m.run('core',task);now=8999;assert.equal((await m.run('core',task)).backoff,true);assert.equal(calls,2);
 online=false;assert.equal((await m.run('core',task)).offline,true);online=true;
 assert.equal((await m.run('core',()=>7,{force:true})).value,7);
});
test('cancelled reads do not apply after cached local mutation',async()=>{
 const gate=deferred(),m=createSyncManager();m.setOwner('u');let writes=0;
 const running=m.run('core',async({current})=>{await gate.promise;if(current())writes++;});
 await Promise.resolve();m.invalidate('core',{cancel:true});gate.resolve();assert.equal((await running).cancelled,true);assert.equal(writes,0);
 assert.equal((await m.run('core',()=>9)).value,9);
});
test('a slow optional read cannot block or erase a successful core read',async()=>{
 const m=createSyncManager();m.setOwner('u');let aborted=false;
 const slow=m.run('archive',({signal})=>boundedRead(s=>{s.addEventListener('abort',()=>{aborted=true;});return new Promise(()=>{});},{signal,timeoutMs:20}));
 assert.equal((await m.run('core',()=>({profile:'ok'}))).value.profile,'ok');
 const result=await slow;assert.equal(result.ok,false);assert.equal(aborted,true);
 assert.equal((await m.run('core',()=>{throw Error('should cache');},{ttlMs:10000})).cached,true);
 assert.equal(classifySyncError(result.error),'server');
});
test('authentication checks are single-flight and never force token refresh',async()=>{
 const gate=deferred();let calls=0;
 const read=createSessionReader({getSession(){calls++;return gate.promise;}});
 const a=read(),b=read();assert.equal(a,b);gate.resolve({data:{session:{user:{id:'u'}}}});
 assert.equal((await a).data.session.user.id,'u');assert.equal(calls,1);await read();assert.equal(calls,2);
});
test('connection statuses distinguish offline, auth, partial and server failures',()=>{
 assert.equal(classifySyncError(Error('x'),false),'offline');
 assert.equal(classifySyncError({code:'refresh_token_already_used',status:400}),'auth');
 assert.equal(classifySyncError({status:503}),'server');
 assert.equal(classifySyncError({status:422}),'partial');
 assert.match(networkNotice('partial'),/Часть данных/);assert.notEqual(networkNotice('server'),networkNotice('offline'));
});
test('two primary RPC calls on current schema; missing RPC fallback attempted once per session',async()=>{
 let requests=[],old=false;
 const q=(name,data)=>{const chain={select:()=>chain,eq:()=>chain,order:()=>chain,gte:()=>chain,single:()=>chain,maybeSingle:()=>chain,abortSignal:async()=>{requests.push(name);return data;}};return chain;};
 const api=createReadApi({rpc:(name,args)=>q(name,name==='forma_sync_core'&&old?{error:{code:'PGRST202'}}:{data:{profile:{id:'u'},leaderboard:[]}}),from:name=>q(name,{data:[]})});
 await Promise.all([api.core('u','2026-01-01'),api.members()]);assert.deepEqual(requests,['forma_sync_core','forma_sync_members']);
 old=true;requests=[];await api.core('u','2026-01-01');assert.equal(requests.length,7);assert.equal(requests[0],'forma_sync_core');
 requests=[];await api.core('u','2026-01-01');assert.equal(requests.length,6);assert.ok(!requests.includes('forma_sync_core'));
});
test('RPC authorization/availability error never falls back to extra queries',async()=>{
 let calls=0;const api=createReadApi({rpc:()=>({abortSignal:async()=>({status:401,error:{message:'JWT expired'}})}),from:()=>{calls++;throw Error('should not query');}});
 await assert.rejects(api.core('u','2026-01-01'),e=>classifySyncError(e)==='auth');assert.equal(calls,0);
});

test('session revision accompanies the core RPC only when full in-memory history is known',async()=>{
 const calls=[];const api=createReadApi({rpc:(name,args)=>({abortSignal:async()=>{calls.push({name,args});return {data:{sessions:null,sessions_revision:'abc'}};}})});
 await api.core('u','2026-01-01',undefined,'abc');await api.core('u','2026-01-01');
 assert.deepEqual(calls.map(x=>x.args),[{p_since:'2026-01-01',p_sessions_revision:'abc'},{p_since:'2026-01-01'}]);
});
