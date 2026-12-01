import {Capacitor} from '@capacitor/core';
import {supabase} from './supabase.js';
import {validSubscription} from '../supabase/functions/forma-web-push/shared.js';

export function webPushSupported(){
 return !Capacitor.isNativePlatform()&&typeof window!=='undefined'&&window.isSecureContext&&'serviceWorker' in navigator&&'PushManager' in window&&'Notification' in window;
}
const OWNER_KEY='forma:web-push-owner';
async function registration(){
 return await Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>setTimeout(()=>reject(new Error('service_worker_timeout')),8000))]);
}
async function call(action,subscription){
 const {data,error}=await supabase.functions.invoke('forma-web-push',{body:{action,...(subscription?{subscription}: {})}});
 if(error||data?.error)throw new Error(data?.error||'push_service_unavailable');
 return data;
}
function urlKey(key){
 const s=key.replace(/-/g,'+').replace(/_/g,'/');
 return Uint8Array.from(atob(s.padEnd(Math.ceil(s.length/4)*4,'=')),c=>c.charCodeAt(0));
}
function sameKey(subscription,key){
 const value=subscription.options?.applicationServerKey;
 if(!value)return false;
 const a=new Uint8Array(value),b=urlKey(key);
 return a.length===b.length&&a.every((v,i)=>v===b[i]);
}
export async function enableAdminWebPush(userId){
 if(!webPushSupported())throw new Error('unsupported_browser');
 if(await Notification.requestPermission()!=='granted')throw new Error('permission_denied');
 const reg=await registration(),{publicKey}=await call('key');
 let sub=await reg.pushManager.getSubscription();
 if(sub&&(!sameKey(sub,publicKey)||localStorage.getItem(OWNER_KEY)!==userId)){
  await sub.unsubscribe();sub=null;
 }
 if(!sub)sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:urlKey(publicKey)});
 const serialized=sub.toJSON();
 if(!validSubscription(serialized)){await sub.unsubscribe();throw new Error('use_chrome_android');}
 const result=await call('register',serialized);
 if(!result.active)throw new Error('registration_failed');
 localStorage.setItem(OWNER_KEY,userId);
 return result;
}
export async function isAdminWebPushActive(userId){
 if(!webPushSupported()||Notification.permission!=='granted'||localStorage.getItem(OWNER_KEY)!==userId)return false;
 try{
  const sub=await (await registration()).pushManager.getSubscription();
  if(!sub||!validSubscription(sub.toJSON()))return false;
  return !!(await call('status',sub.toJSON())).active;
 }catch{return false;}
}
export async function disableAdminWebPush(){
 if(!webPushSupported())return;
 try{
  const sub=await (await registration()).pushManager.getSubscription();
  if(sub){
   try{await call('disable',sub.toJSON());}catch{}
   if(!await sub.unsubscribe())throw new Error('unsubscribe_failed');
  }
 }finally{localStorage.removeItem(OWNER_KEY);}
}
export async function clearOtherAdminWebPush(userId){
 if(!webPushSupported())return;
 const owner=localStorage.getItem(OWNER_KEY);
 if(owner&&owner!==userId){try{await disableAdminWebPush();}catch{}}
}
