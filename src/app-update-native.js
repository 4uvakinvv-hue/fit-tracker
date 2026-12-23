import {Capacitor,CapacitorHttp,registerPlugin} from '@capacitor/core';
import {fetchAppUpdateManifest} from './app-update.js';

export const AppUpdateInfo=registerPlugin('AppUpdateInfo');

export async function loadNativeInstalledAppInfo(){
  if(!Capacitor.isNativePlatform()||Capacitor.getPlatform()!=='android')return null;
  return AppUpdateInfo.getInstalledInfo();
}

export async function loadNativeAppUpdateManifest(){
  if(!Capacitor.isNativePlatform()||Capacitor.getPlatform()!=='android')throw new Error('update-transport-unavailable');
  // Explicit native HTTP avoids a browser CORS failure on GitHub's redirect.
  // Never send Supabase credentials, cookies from app logic, or account ID.
  return fetchAppUpdateManifest(url=>CapacitorHttp.get({
    url,disableRedirects:true,connectTimeout:5000,readTimeout:5000,
    responseType:'text',headers:{Accept:'application/json','Cache-Control':'no-cache'}
  }));
}
