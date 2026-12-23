import test from 'node:test';
import assert from 'node:assert/strict';
import {createReadTransport} from '../src/read-transport.js';
const origin='https://test.supabase.co',url=origin+'/rest/v1/rpc/forma_sync_core';
const headers={authorization:'Bearer test-token',apikey:'test-key','content-type':'application/json',cookie:'test-cookie'};
const opts={method:'POST',headers,body:'{"p_since":"2026-01-01"}'};
const response=()=>new Response('{"ok":true}',{status:200,headers:{'content-type':'application/json'}});
function make(webFetch,nativeRequest,extra={}){
 return createReadTransport({webFetch,nativeRequest,origin,isNative:()=>true,webDeadlineMs:15,nativeDeadlineMs:30,...extra});
}
test('healthy WebView uses no native request',async()=>{
 let native=0;const f=make(async()=>response(),async()=>{native++});
 assert.deepEqual(await (await f(url,opts)).json(),{ok:true});assert.equal(native,0);
});
test('failed read tries native HTTPS once, same auth and body, no cookies',async()=>{
 let n=0;const f=make(async()=>{throw new TypeError('Failed to fetch')},async req=>{
  n++;assert.equal(req.url,url);assert.equal(req.headers.authorization,headers.authorization);
  assert.equal(req.headers.apikey,headers.apikey);assert.equal(req.headers.cookie,undefined);
  assert.deepEqual(req.data,{p_since:'2026-01-01'});assert.equal(req.disableRedirects,true);
  return {url,status:200,headers:{'content-type':'application/json'},data:{from:'native'}};
 });
 assert.deepEqual(await (await f(url,opts)).json(),{from:'native'});assert.equal(n,1);
});
test('headers received but body stalls: time limit falls back',async()=>{
 let n=0;const f=make(async()=>new Response(new ReadableStream({start(){}}),{status:200}),async()=>{n++;return {url,status:200,data:{ok:true},headers:{}};});
 assert.deepEqual(await (await f(url,opts)).json(),{ok:true});assert.equal(n,1);
});
test('fetch timeout falls back without repeating mutation',async()=>{
 let n=0;const f=make(async()=>new Promise(()=>{}),async()=>{n++;return {url,status:200,headers:{},data:{ok:true}}});
 assert.equal((await f(url,opts)).status,200);assert.equal(n,1);
});
test('401 and 403 are not replayed',async()=>{
 for(const status of [401,403]){let n=0;const f=make(async()=>new Response('error',{status}),async()=>{n++});assert.equal((await f(url,opts)).status,status);assert.equal(n,0);}
});
test('never retries token refresh, write RPC, mutation table, external origin, or web',async()=>{
 const paths=[origin+'/auth/v1/token?grant_type=refresh_token',origin+'/rest/v1/rpc/forma_save_workout',origin+'/rest/v1/sessions','https://other.invalid/rest/v1/rpc/forma_sync_core'];
 for(const u of paths){let n=0;const f=make(async()=>{throw Error('offline')},async()=>{n++});await assert.rejects(f(u,opts));assert.equal(n,0);}
 let n=0;const f=make(async()=>{throw Error('offline')},async()=>{n++},{isNative:()=>false});
 await assert.rejects(f(url,opts));assert.equal(n,0);
});
test('without an existing auth header, do not call native',async()=>{
 let n=0;const f=make(async()=>{throw Error('offline')},async()=>{n++});await assert.rejects(f(url,{...opts,headers:{apikey:'test-key'}}));assert.equal(n,0);
});
test('same origin GET table read can fall back',async()=>{
 let n=0;const endpoint=origin+'/rest/v1/daily_steps?select=date%2Csteps';
 const f=make(async()=>{throw Error('failed')},async req=>{n++;assert.equal(req.url,endpoint);assert.equal(req.method,'GET');assert.equal(req.data,undefined);return {url:endpoint,status:200,data:[],headers:{'content-range':'0-0/*'}}});
 const res=await f(endpoint,{headers});assert.equal(res.status,200);assert.equal(res.headers.get('content-range'),'0-0/*');assert.equal(n,1);
});
test('a caller abort cancels the read and avoids native replay',async()=>{
 const ac=new AbortController();let n=0;
 const f=make(async()=>new Promise(()=>{}),async()=>{n++});
 const pending=f(url,{...opts,signal:ac.signal});ac.abort();await assert.rejects(pending,{name:'AbortError'});assert.equal(n,0);
});
test('native read response from another origin is rejected',async()=>{
 const f=make(async()=>{throw Error('failure')},async()=>({url:'https://other.invalid/',status:200,data:{}}));
 await assert.rejects(f(url,opts),/Unexpected read origin/);
});
test('native timeout does not leave the caller hanging',async()=>{
 const f=make(async()=>{throw Error('failure')},async()=>new Promise(()=>{}));
 await assert.rejects(f(url,opts),{code:'SYNC_TIMEOUT'});
});
