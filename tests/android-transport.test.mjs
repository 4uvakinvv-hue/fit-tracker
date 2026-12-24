import test from 'node:test';
import assert from 'node:assert/strict';
import {createClient} from '@supabase/supabase-js';
import {createAndroidTransport} from '../src/android-transport.js';
import {createAuthenticatedTransport,createSessionAdmission} from '../src/session-guard.js';
import {createSessionReader,createReadApi,classifySyncError} from '../src/sync-manager.js';
import {enqueue,queueItems,writeFeedCache,readFeedCache,drainOutbox} from '../src/offline-store.js';
const origin='https://mock-forma.invalid',publicKey='sb_publishable_fake_key',owner='test-owner';
const route=origin+'/rest/v1/rpc/forma_sync_core';
const h={apikey:publicKey,authorization:'Bearer test-token','content-type':'application/json','x-supabase-api-version':'2024-01-01',cookie:'do-not-forward'};
const response=(url,data,status=200,headers={'content-type':'application/json'})=>({url,status,headers,data});
const options={method:'POST',headers:h,body:'{}'};
const mockWeb=async()=>{throw new TypeError('WebView blocked');};
function make(nativeRequest,webFetch=mockWeb,extra={}){return createAndroidTransport({origin,isNative:()=>true,nativeRequest,webFetch,nativeDeadlineMs:120,webDeadlineMs:50,...extra});}
const storage=()=>{const m=new Map();return {get length(){return m.size;},key:i=>[...m.keys()][i],getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)};};
const jwt=label=>['eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9',Buffer.from(JSON.stringify({sub:owner,role:'authenticated',label})).toString('base64url'),'fake-signature'].join('.');
const session=(label)=>({access_token:jwt(label),refresh_token:'mock-refresh-'+label,expires_at:Math.floor(Date.now()/1000)+3600,expires_in:3600,token_type:'bearer',user:{id:owner,aud:'authenticated',user_metadata:{}}});
test('native is primary for Android auth, reads, workouts/steps writes and preserves response headers',async()=>{
 const requests=[];const f=make(async r=>{requests.push(r);return response(r.url,{ok:true},200,{'Content-Type':'application/json','Content-Range':'0-0/1'});});
 for(const path of ['/auth/v1/token?grant_type=password','/auth/v1/token?grant_type=refresh_token','/rest/v1/rpc/forma_sync_core','/rest/v1/sessions','/rest/v1/daily_steps']){
   const res=await f(origin+path,options);assert.equal(res.status,200);assert.deepEqual(await res.json(),{ok:true});assert.equal(res.headers.get('content-range'),'0-0/1');
 }
 assert.equal(requests.length,5);for(const r of requests){assert.equal(r.disableRedirects,true);assert.equal(r.headers.cookie,undefined);assert.equal(r.headers['x-supabase-api-version'],'2024-01-01');assert.deepEqual(r.data,{});}
});
test('native transport never replays password, refresh, writes, or definitive HTTP errors',async()=>{
 let native=0,web=0;const f=make(async()=>{native++;throw new Error('network');},async()=>{web++;throw new Error('web');});
 for(const path of ['/auth/v1/token?grant_type=password','/auth/v1/token?grant_type=refresh_token','/rest/v1/sessions','/rest/v1/rpc/feed_mark_seen'])await assert.rejects(f(origin+path,options));
 assert.equal(native,4);assert.equal(web,0);
 const d=make(async r=>response(r.url,{code:'session_not_found'},401),async()=>{web++;});assert.equal((await d(route,options)).status,401);assert.equal(web,0);
});
test('only allowlisted reads fall back after transport exception; no cross-origin credentials or redirects',async()=>{
 let web=0,native=0;const f=make(async()=>{native++;throw new Error('network');},async()=>{web++;return new Response('{}');});
 assert.equal((await f(route,options)).status,200);assert.equal(web,1);assert.equal(native,1);
 await f('https://unrelated.invalid/data',options);assert.equal(native,1);
 const redirect=make(async r=>response(r.url,{ok:false},302));await assert.rejects(redirect(origin+'/rest/v1/sessions',options));
});
test('native supports JSON scalar and HEAD/204 responses',async()=>{
 const f=make(async r=>response(r.url,r.method==='HEAD'?null:'sample',r.method==='HEAD'?204:200));
 assert.equal(await (await f(route,options)).json(),'sample');
 assert.equal(await (await f(origin+'/rest/v1/sessions',{method:'HEAD',headers:h})).text(),'');
});
test('SDK end-to-end: expired session, WebView down, concurrent resume/manual/worker, cached feed and queued workout',async()=>{
 const s=storage(),key='audit-auth-native';
 const old=session('old');s.setItem(key,JSON.stringify({...old,expires_at:Math.floor(Date.now()/1000)-10}));
 writeFeedCache(s,owner,[{id:'cached'}]);enqueue(s,owner,{kind:'session',id:'w',row:{id:'w',date:'2026-12-22'}});
 let refreshes=0,writes=0,web=0;const calls=[];
 const native=async req=>{
  const u=new URL(req.url);calls.push(u.pathname);
  if(u.pathname==='/auth/v1/token'){refreshes++;assert.equal(req.data.refresh_token,old.refresh_token);return response(req.url,session('new'));}
  assert.equal(req.headers.authorization,'Bearer '+jwt('new'));
  if(u.pathname==='/rest/v1/rpc/forma_sync_core')return response(req.url,{profile:{id:owner},sessions:[],daily_steps:[]});
  if(u.pathname==='/rest/v1/rpc/feed_recent')return response(req.url,[{id:'fresh'}]);
  if(u.pathname==='/rest/v1/sessions'){writes++;return response(req.url,[],201);}
  throw Error('unexpected fixture path');
 };
 const client=createClient(origin,publicKey,{global:{fetch:createAuthenticatedTransport(make(native,async()=>{web++;return mockWeb();}),{origin,publicKey})},auth:{storage:s,storageKey:key,persistSession:true,autoRefreshToken:false,detectSessionInUrl:false}});
 const admit=createSessionAdmission(createSessionReader(client.auth));
 try{
  const verified=await Promise.all([admit(owner),admit(owner),admit(owner)]);assert.ok(verified.every(x=>x.access_token===jwt('new')));assert.equal(refreshes,1);
  assert.equal((await createReadApi(client).core(owner,'2026-01-01')).profile.id,owner);
  const feed=await client.rpc('feed_recent',{p_limit:30});assert.equal(feed.error,null);assert.deepEqual(readFeedCache(s,owner).events,[{id:'cached'}]);writeFeedCache(s,owner,feed.data);
  const count=await drainOutbox(s,owner,{upload:async item=>{const r=await client.from('sessions').upsert(item.row,{onConflict:'id'});if(r.error)throw r.error;return r.data;},ack:async()=>{}});
  assert.equal(count,1);assert.equal(writes,1);assert.equal(queueItems(s,owner).length,0);assert.equal(web,0);
  assert.deepEqual(readFeedCache(s,owner).events,[{id:'fresh'}]);
 }finally{await client.auth.stopAutoRefresh();client.auth.broadcastChannel?.close();}
});
test('SDK lost refresh response: next SDK attempts recover same rotated child, not a second application refresh',async()=>{
 const s=storage(),key='audit-auth-lost';
 const old=session('old'),child=session('child');s.setItem(key,JSON.stringify({...old,expires_at:Math.floor(Date.now()/1000)-10}));
 let native=0,web=0,rotations=0;
 const fetch=make(async req=>{
   native++;assert.equal(req.data.refresh_token,old.refresh_token);
   if(native===1){rotations++;throw new TypeError('response lost after server rotation');}
   // GoTrue allows the parent of the active refresh token to recover the active child.
   return response(req.url,child);
 },async()=>{web++;throw new TypeError('WebView blocked');});
 const client=createClient(origin,publicKey,{global:{fetch:createAuthenticatedTransport(fetch,{origin,publicKey})},auth:{storage:s,storageKey:key,persistSession:true,autoRefreshToken:false,detectSessionInUrl:false}});
 try{
  const admit=createSessionAdmission(createSessionReader(client.auth),{timeoutMs:8000});
  const result=await Promise.all([admit(owner),admit(owner),admit(owner)]);
  assert.ok(result.every(x=>x.access_token===child.access_token));assert.equal(rotations,1);assert.equal(native,2);assert.equal(web,1);
  assert.equal(JSON.parse(s.getItem(key)).refresh_token,child.refresh_token);
 }finally{await client.auth.stopAutoRefresh();client.auth.broadcastChannel?.close();}
});
test('transport failure is not invalid credentials; offline data and pending item retained',async()=>{
 const s=storage();writeFeedCache(s,owner,[{id:'cached'}]);enqueue(s,owner,{kind:'session',id:'w',row:{id:'w'}});
 const transient=createSessionAdmission(async()=>({data:null,error:{name:'AuthRetryableFetchError',status:0}}));
 await assert.rejects(transient(owner),e=>classifySyncError(e,true)==='server');
 const denied=createSessionAdmission(async()=>({data:null,error:{name:'AuthApiError',status:400,code:'refresh_token_not_found'}}));
 await assert.rejects(denied(owner),e=>classifySyncError(e,true)==='auth');
 assert.equal(queueItems(s,owner).length,1);assert.deepEqual(readFeedCache(s,owner).events,[{id:'cached'}]);
});
