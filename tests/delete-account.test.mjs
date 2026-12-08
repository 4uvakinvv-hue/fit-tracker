import test from 'node:test';
import assert from 'node:assert/strict';
import {createDeleteAccountHandler} from '../supabase/functions/delete-account/handler.js';
import {clearDeletedAccountStorage,DELETE_CONFIRMATION} from '../src/delete-account.js';
import {AUTH_STORAGE_KEY} from '../src/offline-store.js';

const uid='11111111-2222-4333-8444-555555555555';
const other='66666666-7777-4888-8999-aaaaaaaaaaaa';
const owner='633aadd5-14b9-470e-aa38-2ad4fb1dcf92';
const avatar='avatar-12345678-2222-4333-8444-555555555555.webp';
const confirm={confirmation:DELETE_CONFIRMATION};
const now=1800000000;
const token=(sub=uid,timestamp=now-10)=>
 'Bearer header.'+Buffer.from(JSON.stringify({sub,role:'authenticated',amr:[{method:'password',timestamp}]})).toString('base64url')+'.signature';
const request=(body=confirm,origin='https://localhost',method='POST',auth=token(),include=true)=>
 new Request('https://example.test/functions/v1/delete-account',{method,headers:{Origin:origin,...include&&{Authorization:auth}},...method==='POST'&&{body:JSON.stringify(body)}});
const respond=(body,status=200)=>Response.json(body,{status});
function harness(stub){
 const calls=[];
 const handler=createDeleteAccountHandler(key=>({SUPABASE_URL:'https://example.test',SUPABASE_SERVICE_ROLE_KEY:'server-secret',SUPABASE_ANON_KEY:'test-public'})[key],async(url,opt)=>{
  const path=new URL(url).pathname;
  calls.push({path,method:opt.method||'GET',headers:opt.headers,body:opt.body&&JSON.parse(opt.body)});
  return stub(path,opt,calls.length);
 },()=>now);
 return {calls,handler};
}
test('ordinary user removes their own avatar(s) then hard-deletes their own user only',async()=>{
 const {calls,handler}=harness((path,_,n)=>{
  if(path==='/auth/v1/user')return respond({id:uid});
  if(path.startsWith('/rest/v1/profiles'))return respond([{id:uid}]);
  if(path.includes('/list/'))return respond(n===3?[{name:avatar}]:[]);
  if(path==='/storage/v1/object/forma-avatars')return respond([]);
  if(path==='/auth/v1/admin/users/'+uid)return respond({});
  assert.fail('Unexpected path '+path);
 });
 const response=await handler(request());
 assert.equal(response.status,200);
 assert.deepEqual(await response.json(),{ok:true});
 assert.equal(response.headers.get('access-control-allow-origin'),'https://localhost');
 assert.deepEqual(calls.map(x=>[x.path,x.method]),[
  ['/auth/v1/user','GET'],['/rest/v1/profiles','GET'],['/storage/v1/object/list/forma-avatars','POST'],['/storage/v1/object/forma-avatars','DELETE'],
  ['/storage/v1/object/list/forma-avatars','POST'],['/auth/v1/admin/users/'+uid,'DELETE'],
 ]);
 assert.equal(calls[0].headers.Authorization,token());
 assert.equal(calls[0].headers.apikey,'test-public');
 assert.equal(calls[5].headers.Authorization,'Bearer server-secret');
 assert.deepEqual(calls[3].body,{prefixes:[uid+'/'+avatar]});
 assert.equal(calls[5].body,undefined);
});
test('rejects unknown origins, wrong method, bad/missing confirm and targets supplied by caller without reaching dependencies',async()=>{
 const {calls,handler}=harness(()=>assert.fail('unexpected upstream call'));
 for(const [req,status] of [
  [request(confirm,'https://other.example'),403],
  [request(confirm,'https://localhost','GET'),405],
  [request({confirmation:'нет'}),400],
  [request({confirmation:DELETE_CONFIRMATION,user_id:other}),400],
  [request(null),400],
  [request(confirm,'https://localhost','POST','Bearer broken token'),401],
  [request(confirm,'https://localhost','POST','',false),401],
 ]) assert.equal((await handler(req)).status,status);
 assert.equal(calls.length,0);
 const preflight=await handler(request(confirm,'https://4uvakinvv-hue.github.io','OPTIONS'));
 assert.equal(preflight.status,204);
 assert.equal(preflight.headers.get('access-control-allow-origin'),'https://4uvakinvv-hue.github.io');
});
test('expired JWT, anonymous account and protected project owner never reach storage or deletion',async()=>{
 for(const [who,status] of [
  [respond({},401),401],
  [respond({id:uid,is_anonymous:true}),401],
  [respond({id:owner}),403],
 ]) {
  const {calls,handler}=harness(()=>who);
  assert.equal((await handler(request())).status,status);
  assert.equal(calls.length,1);
 }
});
test('rejects stale auth, mismatched subject and users without a Forma profile',async()=>{
 for(const bearer of [token(uid,now-301),token(other),token(uid,now+31)]){
  const {calls,handler}=harness(()=>respond({id:uid}));
  assert.equal((await handler(request(confirm,'https://localhost','POST',bearer))).status,403);
  assert.equal(calls.length,1);
 }
 const {calls,handler}=harness(path=>path==='/auth/v1/user'?respond({id:uid}):respond([]));
 assert.equal((await handler(request())).status,403);
 assert.equal(calls.length,2);
});
test('refuses traversal or failed storage; never reports auth deletion on upstream refusal',async()=>{
 for(const [list,remove,expectCalls] of [
  [()=>respond([{name:'../'+other+'/'+avatar}]),()=>assert.fail(),3],
  [()=>respond({},503),()=>assert.fail(),3],
  [()=>respond([{name:avatar}]),()=>respond({},500),4],
  [()=>respond([]),()=>respond({},500),4],
 ]){
  const {calls,handler}=harness((path)=>path==='/auth/v1/user'?respond({id:uid}):path.startsWith('/rest/v1/profiles')?respond([{id:uid}]):path.includes('/list/')?list():remove());
  const res=await handler(request());
  assert.equal(res.status,502);
  assert.equal(calls.length,expectCalls);
  assert.notEqual((await res.json()).ok,true);
 }
});
test('purges only deleted account caches, pointers and auth, retaining other local accounts',()=>{
 const values=new Map([
  ['forma:offline:v1:'+uid+':outbox:draft','a'],
  ['forma:gym-draft:v1:'+uid+':manual:date:custom','b'],
  ['forma:gym-selection:'+uid,'c'],
  ['forma:favorites:'+uid,'d'],
  ['forma:coach-workout-current:'+uid,'e'],
  ['forma:offline:v1:'+other+':snapshot','f'],
  ['unrelated:'+uid,'g'],[AUTH_STORAGE_KEY,JSON.stringify({user:{id:uid}})],[AUTH_STORAGE_KEY+'-code-verifier','h']
 ]);
 const storage={get length(){return values.size;},key:i=>Array.from(values.keys())[i],getItem:k=>values.get(k),removeItem:k=>values.delete(k)};
 clearDeletedAccountStorage(storage,uid);
 assert.deepEqual(Array.from(values.values()),['f','g']);
 values.set(AUTH_STORAGE_KEY,JSON.stringify({user:{id:other}}));
 clearDeletedAccountStorage(storage,uid);
 assert.equal(JSON.parse(values.get(AUTH_STORAGE_KEY)).user.id,other);
});
