import {Capacitor,registerPlugin} from '@capacitor/core';
const Direct=registerPlugin('AppAutoUpdate');
export const directUpdater=Direct;
export function directUpdateAvailable(){
 return Capacitor.isNativePlatform()&&Capacitor.getPlatform()==='android'&&Capacitor.isPluginAvailable('AppAutoUpdate');
}
// Deliberately conservative: block updates across ALL local account drafts and
// queued workouts, not merely the currently selected profile. Fail closed if
// storage is unavailable or malformed. Never delete or acknowledge a draft.
export function updateSafeToInstall(storage,screen){
 if(!['feed','about'].includes(screen)||!storage)return false;
 try{
  for(let i=0;i<storage.length;i++){
   const k=storage.key(i);
   if(!k)continue;
   if(k.startsWith('forma:gym-draft:v1:')||/^forma:offline:v1:[^:]+:outbox:/.test(k))return false;
   if(k==='forma-expedition-v110'&&JSON.parse(storage.getItem(k))!==null)return false;
   if(k==='forma-gps-pending-v21'){
    const rows=JSON.parse(storage.getItem(k));
    if(!Array.isArray(rows)||rows.length)return false;
   }
  }
  return true;
 }catch{return false;}
}
export function normalizeDirectUpdateState(raw){
 if(!raw?.supported)return null;
 const state={supported:true,enabled:raw.enabled===true,wifi:raw.wifi===true,canInstall:raw.canInstall===true,phase:raw.phase,ready:false};
 if(state.enabled&&raw.ready===true&&Number.isInteger(raw.versionCode)&&raw.versionCode>0&&raw.versionCode<=2100000000&&typeof raw.versionName==='string'&&/^\d+\.\d+$/.test(raw.versionName)){
  return {...state,ready:true,versionCode:raw.versionCode,versionName:raw.versionName};
 }
 return state;
}
