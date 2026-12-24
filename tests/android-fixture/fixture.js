import '../../src/platform-compat.js';
import {Capacitor,CapacitorHttp} from '@capacitor/core';
import {createClient} from '@supabase/supabase-js';
import {createAndroidTransport} from '../../src/android-transport.js';
import {createAuthenticatedTransport,createSessionAdmission} from '../../src/session-guard.js';
import {createSessionReader,createReadApi} from '../../src/sync-manager.js';
import {enqueue,queueItems,writeFeedCache,readFeedCache,drainOutbox} from '../../src/offline-store.js';
const origin='https://10.0.2.2:8443', publicKey='sb_publishable_fixture',owner='fixture-native-user',key='test-native-auth';
const jwt=label=>['eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9',btoa(JSON.stringify({sub:owner,role:'authenticated',label})).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_'),'fake-signature'].join('.');
const verify=(ok,message)=>{if(!ok)throw new Error(message);};
async function run(){
 verify(Capacitor.isNativePlatform()&&Capacitor.getPlatform()==='android','Not actual Android bridge');
 localStorage.setItem(key,JSON.stringify({access_token:jwt('old'),refresh_token:'fixture-refresh-old',expires_at:Math.floor(Date.now()/1000)-10,expires_in:3600,token_type:'bearer',user:{id:owner,aud:'authenticated',user_metadata:{}}}));
 writeFeedCache(localStorage,owner,[{id:'cached'}]);
 enqueue(localStorage,owner,{kind:'session',id:'w',row:{id:'w',date:'2026-12-22'}});
 let webCalls=0,nativeCalls=0;
 const native=createAndroidTransport({origin,isNative:()=>true,nativeRequest:req=>{nativeCalls++;return CapacitorHttp.request(req);},webFetch:()=>{webCalls++;throw new TypeError('WebView deliberately blocked');}});
 const client=createClient(origin,publicKey,{global:{fetch:createAuthenticatedTransport(native,{origin,publicKey,refreshTimeoutMs:20000})},auth:{storage:localStorage,storageKey:key,persistSession:true,autoRefreshToken:false,detectSessionInUrl:false}});
 try{
  const admit=createSessionAdmission(createSessionReader(client.auth),{timeoutMs:35000});
  const verified=await Promise.all([admit(owner),admit(owner),admit(owner)]);
  verify(verified.every(x=>x.access_token===jwt('new')),'Session not rotated');
  const core=await createReadApi(client).core(owner,'2026-01-01');verify(core.profile?.id===owner,'Core read failed');
  const feed=await client.rpc('feed_recent',{p_limit:30});verify(!feed.error&&feed.data?.[0]?.id==='fresh','Feed read failed');
  verify(readFeedCache(localStorage,owner).events[0].id==='cached','Cache lost');writeFeedCache(localStorage,owner,feed.data);
  const count=await drainOutbox(localStorage,owner,{upload:async item=>{const r=await client.from('sessions').upsert(item.row,{onConflict:'id'});if(r.error)throw r.error;return r.data;},ack:async()=>{}});
  verify(count===1&&queueItems(localStorage,owner).length===0,'Workout queue not acknowledged');
  const steps=await client.from('daily_steps').upsert({date:'2026-12-22',steps:5000},{onConflict:'date'});verify(!steps.error,'Steps write failed');
  const patch=await client.from('profiles').update({name:'fixture'}).eq('id',owner);verify(!patch.error,'PATCH failed');
  const result=await client.rpc('fixture_counts');verify(!result.error&&result.data.refresh===1&&result.data.workout===1&&result.data.steps===1&&result.data.patch===1,'Server count mismatch');
  verify(webCalls===0&&nativeCalls>=7,'Unexpected WebView fallback');
  verify(JSON.parse(localStorage.getItem(key)).refresh_token==='fixture-refresh-new','SDK did not persist rotated token');
  document.body.textContent='FORMA_NATIVE_FIXTURE_PASS';console.info('FORMA_NATIVE_FIXTURE_PASS');
 }finally{await client.auth.stopAutoRefresh();client.auth.broadcastChannel?.close();}
}
run().catch(e=>{document.body.textContent='FORMA_NATIVE_FIXTURE_FAIL';console.error('FORMA_NATIVE_FIXTURE_FAIL '+String(e?.message||e));});
