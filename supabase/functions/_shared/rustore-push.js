// RuStore HTTP push transport. Only imported by trusted server-side code.
// Neither the service token nor the registration token may be logged.
export function makeRuStoreMessage(deviceToken,notificationId) {
  if(typeof deviceToken!=='string'||!deviceToken.trim())throw new Error('device_token_required');
  return {message:{token:deviceToken,notification:{title:'FORMA',body:'Новое личное уведомление. Открой приложение.'},data:{kind:'admin',notification_id:String(notificationId)},android:{ttl:'3600s'}}};
}

export async function sendRuStorePush({projectId,serviceToken,deviceToken,notificationId,request=fetch}) {
  if(typeof projectId!=='string'||!/^[A-Za-z0-9_-]+$/.test(projectId)||typeof serviceToken!=='string'||!serviceToken.trim())return {status:'not_configured'};
  const url='https://vkpns.rustore.ru/v1/projects/'+encodeURIComponent(projectId)+'/messages:send';
  try {
    const response=await request(url,{method:'POST',headers:{Authorization:'Bearer '+serviceToken,'Content-Type':'application/json'},body:JSON.stringify(makeRuStoreMessage(deviceToken,notificationId)),signal:AbortSignal.timeout(10000),redirect:'error'});
    if(response.ok)return {status:'accepted'};
    if(response.status===404)return {status:'invalid_token'};
    if(response.status===401||response.status===403)return {status:'configuration_error'};
    if(response.status===429||response.status>=500)return {status:'retry'};
    return {status:'rejected'};
  }catch{return {status:'retry'};}
}
