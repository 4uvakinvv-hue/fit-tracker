export function validSubscription(s){
 if(!s||typeof s.endpoint!=='string'||s.endpoint.length>2048)return false;
 try{
  const u=new URL(s.endpoint);
  if(u.origin!=='https://fcm.googleapis.com'||u.username||u.password||u.search||u.hash||!/^\/fcm\/send\/[A-Za-z0-9:_-]+$/.test(u.pathname))return false;
 }catch{return false;}
 return typeof s.keys?.p256dh==='string'&&/^[A-Za-z0-9_-]{87}$/.test(s.keys.p256dh)
   &&typeof s.keys?.auth==='string'&&/^[A-Za-z0-9_-]{22}$/.test(s.keys.auth);
}
export function pushPayload(id){
 return {kind:'forma-admin',id:id==='test'?'test':String(id),test:id==='test'};
}
export function pushOutcome(status){
 if(status>=200&&status<300)return 'accepted';
 if(status===404||status===410)return 'invalid';
 if(status===429||status===401||status===403||status>=500)return 'retry';
 return 'rejected';
}
