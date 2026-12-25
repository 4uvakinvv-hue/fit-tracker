import {Capacitor,registerPlugin} from '@capacitor/core';
const Direct=registerPlugin('AppAutoUpdate');
export const directUpdater=Direct;
export function directUpdateAvailable(){
 return Capacitor.isNativePlatform()&&Capacitor.getPlatform()==='android'&&Capacitor.isPluginAvailable('AppAutoUpdate');
}
// App upgrades retain WebView storage and native persistent files. A draft or
// a queued write is not a running activity; never delete or acknowledge it here.
// Only the safe UI screen and storage availability are checked. The native
// installation guard independently prevents stopping an active GPS recording.
export function updateSafeToInstall(storage,screen){
 if(!['feed','about'].includes(screen)||!storage)return false;
 try{return Number.isInteger(storage.length)&&storage.length>=0;}catch{return false;}
}
export function normalizeDirectUpdateState(raw){
 if(!raw?.supported)return null;
 const state={supported:true,enabled:raw.enabled===true,wifi:raw.wifi===true,canInstall:raw.canInstall===true,phase:raw.phase,ready:false};
 if(state.enabled&&raw.ready===true&&Number.isInteger(raw.versionCode)&&raw.versionCode>0&&raw.versionCode<=2100000000&&typeof raw.versionName==='string'&&/^\d+\.\d+$/.test(raw.versionName)){
  return {...state,ready:true,versionCode:raw.versionCode,versionName:raw.versionName};
 }
 return state;
}
