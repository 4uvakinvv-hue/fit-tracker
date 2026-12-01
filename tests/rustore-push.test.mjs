import test from 'node:test';
import assert from 'node:assert/strict';
import {sendRuStorePush,makeRuStoreMessage} from '../supabase/functions/_shared/rustore-push.js';
const params={projectId:'forma-project',serviceToken:'test-service-secret',deviceToken:'test-device-token',notificationId:'n1'};
test('provider configuration is required; no network call without keys',async()=>{
  assert.deepEqual(await sendRuStorePush({...params,serviceToken:'',request:()=>{throw new Error('unexpected network call')}}),{status:'not_configured'});
  assert.deepEqual(await sendRuStorePush({...params,projectId:'../wrong'}),{status:'not_configured'});
});
test('RuStore request uses fixed HTTPS endpoint and minimal payload',async()=>{
  const result=await sendRuStorePush({...params,request:async(url,options)=>{
    assert.equal(url,'https://vkpns.rustore.ru/v1/projects/forma-project/messages:send');
    assert.equal(options.headers.Authorization,'Bearer test-service-secret');
    assert.equal(options.redirect,'error');
    const body=JSON.parse(options.body);
    assert.deepEqual(body,makeRuStoreMessage('test-device-token','n1'));
    assert.equal(body.message.data.kind,'admin');
    assert.equal(body.message.android.ttl,'3600s');
    assert.doesNotMatch(JSON.stringify(body),/test-service-secret|email|weight|member_name/);
    return {ok:true,status:200};
  }});
  assert.deepEqual(result,{status:'accepted'});
});
test('provider acceptance is not a delivery receipt and errors have explicit retry semantics',async()=>{
  for(const [code,status] of [[404,'invalid_token'],[403,'configuration_error'],[401,'configuration_error'],[429,'retry'],[503,'retry'],[400,'rejected']]){
    assert.deepEqual(await sendRuStorePush({...params,request:async()=>({ok:false,status:code})}),{status});
  }
  assert.deepEqual(await sendRuStorePush({...params,request:async()=>{throw new Error('network')}}),{status:'retry'});
});
