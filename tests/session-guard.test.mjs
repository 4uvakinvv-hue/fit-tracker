import test from 'node:test';
import assert from 'node:assert/strict';
import {createClient} from '@supabase/supabase-js';
import {createReadTransport} from '../src/read-transport.js';
import {createAuthenticatedTransport,createSessionAdmission} from '../src/session-guard.js';
import {createReadApi,createSessionReader} from '../src/sync-manager.js';
import {readFeedCache,writeFeedCache,enqueue,queueItems,overlaySessions} from '../src/offline-store.js';
const origin='https://mock-forma.invalid', publicKey='sb_publishable_fake_test_key', owner='test-owner', storageKey='audit-auth';
const storage=()=>{const m=new Map();return {get length(){return m.size;},key:i=>[...m.keys()][i],getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)};};
const makeJwt=label=>['eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9',Buffer.from(JSON.stringify({sub:owner,role:'authenticated',label})).toString('base64url'),'fake-signature'].join('.');
const makeSession=(label,expires_at)=>({access_token:makeJwt(label),refresh_token:'mock-refresh-'+label,expires_at,expires_in:3600,token_type:'bearer',user:{id:owner,aud:'authenticated',user_metadata:{}}});
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json'}});
test('real SDK transient auth failure: preflight and fallback guard prevent anonymous REST traffic; restored session uses rotated JWT',async()=>{
 const realNow=Date.now;let time=realNow(),online=true,webBroken=false,refreshCalls=0,nativeCalls=0,restCalls=[];
 Date.now=()=>time;
 const s=storage(),original=makeSession('initial',Math.floor(time/1000)+3600);
 s.setItem(storageKey,JSON.stringify(original));
 const nativeRequest=async req=>{nativeCalls++;return {url:req.url,status:200,data:{profile:{id:owner}},headers:{}};};
 const webFetch=async(input,init)=>{
   const url=new URL(String(input));
   if(url.pathname==='/auth/v1/token'){
     refreshCalls++;
     if(!online){time+=31000;return json({message:'temporary network failure'},503);}
     return json(makeSession('rotated',Math.floor(time/1000)+3600));
   }
   if(url.pathname.startsWith('/rest/v1/')){
      const auth=new Headers(init.headers).get('authorization');restCalls.push(auth);
      if(webBroken)throw new TypeError('Failed to fetch');
      if(auth==='Bearer '+publicKey)return json({code:'42501',message:'permission denied'},401);
      return json({profile:{id:owner},sessions:[],daily_steps:[]});
   }
   throw new Error('Unexpected mocked route '+url.pathname);
 };
 const transport=createAuthenticatedTransport(createReadTransport({webFetch,nativeRequest,origin,isNative:()=>true,webDeadlineMs:60,nativeDeadlineMs:60}),{origin,publicKey});
 const client=createClient(origin,publicKey,{global:{fetch:transport},auth:{storage:s,storageKey,persistSession:true,autoRefreshToken:false,detectSessionInUrl:false}});
 const api=createReadApi(client),admission=createSessionAdmission(createSessionReader(client.auth));
 try{
   assert.equal((await api.core(owner,'2026-01-01')).profile.id,owner);
   const cached=JSON.parse(s.getItem(storageKey));cached.expires_at=Math.floor(time/1000)-10;s.setItem(storageKey,JSON.stringify(cached));
   online=false;
   await assert.rejects(admission(owner),e=>e.code==='SESSION_UNAVAILABLE');
   assert.ok(s.getItem(storageKey),'refresh credential retained on temporary error');
   online=true;
   // Immediate reconnect before the SDK cooldown expires must not hit protected REST.
   await assert.rejects(admission(owner),e=>e.code==='SESSION_UNAVAILABLE');
   await assert.rejects(api.core(owner,'2026-01-01'),e=>e.code==='SESSION_UNAVAILABLE');
   webBroken=true;
   await assert.rejects(api.core(owner,'2026-01-01'),e=>e.code==='SESSION_UNAVAILABLE');
   assert.equal(restCalls.length,1);assert.equal(nativeCalls,0);
   time+=61000;
   assert.equal((await admission(owner)).access_token,makeJwt('rotated'));
   assert.equal((await api.core(owner,'2026-01-01')).profile.id,owner);
   assert.equal(restCalls.at(-1),'Bearer '+makeJwt('rotated'));assert.equal(refreshCalls,2);
   assert.equal(nativeCalls,1); // only with valid authenticated JWT
   s.removeItem(storageKey);
   await assert.rejects(admission(owner),e=>e.code==='SESSION_UNAVAILABLE');
   await assert.rejects(api.core(owner,'2026-01-01'),e=>e.code==='SESSION_UNAVAILABLE');
   assert.equal(restCalls.length,2);assert.equal(nativeCalls,1);
 }finally{Date.now=realNow;await client.auth.stopAutoRefresh();}
});
test('single-flight and bounded auth admission never accepts wrong/expired owner or replicates tokens',async()=>{
 let finish,calls=0;
 const read=createSessionReader({getSession(){calls++;return new Promise(resolve=>{finish=resolve;});}});
 const admit=createSessionAdmission(read,{timeoutMs:10,now:()=>1000});
 const a=admit(owner),b=admit(owner);
 await assert.rejects(a,e=>e.code==='SESSION_UNAVAILABLE');
 await assert.rejects(b,e=>e.code==='SESSION_UNAVAILABLE');
 assert.equal(calls,1);
 const pending=admit('another-user');
 finish({data:{session:makeSession('ok',3600)}});
 await assert.rejects(pending,e=>e.code==='SESSION_UNAVAILABLE');
 assert.equal(calls,1);
});
test('feed cache is account-scoped and capped to 30; no missing data becomes fake empty',()=>{
 const s=storage(),rows=Array.from({length:35},(_,i)=>({id:i}));
 assert.equal(readFeedCache(s,owner),null);
 assert.ok(writeFeedCache(s,owner,rows));
 assert.deepEqual(readFeedCache(s,owner).events,rows.slice(0,30));
 assert.equal(readFeedCache(s,'another'),null);
 assert.equal(writeFeedCache(s,owner,null),false);
 assert.equal(readFeedCache(s,owner).events.length,30);
 assert.ok(writeFeedCache(s,owner,[])); // authoritative empty server success
 assert.deepEqual(readFeedCache(s,owner).events,[]);
});
test('pending workout retains the original activity date and eligibility for display only',()=>{
 const s=storage();enqueue(s,owner,{kind:'session',id:'w',row:{id:'w',date:'2026-12-22',rating_eligible:true,confirmed:true}});
 const row=overlaySessions([],queueItems(s,owner),x=>x)[0];
 assert.equal(row.date,'2026-12-22');assert.equal(row.pending_rating_eligible,true);
 assert.equal(row.rating_eligible,false);assert.equal(row.pending_sync,true);
});
test('a hanging token-refresh network call is aborted, never replayed by transport',async()=>{
 let calls=0,signal;
 const f=createAuthenticatedTransport((_,init)=>{calls++;signal=init.signal;return new Promise(()=>{});},{origin,publicKey,refreshTimeoutMs:5});
 await assert.rejects(f(origin+'/auth/v1/token?grant_type=refresh_token',{method:'POST'}),/network timeout/);
 assert.equal(calls,1);assert.equal(signal.aborted,true);
});
