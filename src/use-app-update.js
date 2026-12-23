import {useEffect,useRef,useState} from 'react';
import {Capacitor} from '@capacitor/core';
import {applyAppUpdateManifest,readCachedAppUpdate,acknowledgeAppUpdate} from './app-update.js';
import {loadNativeInstalledAppInfo,loadNativeAppUpdateManifest} from './app-update-native.js';

const CHECK_TTL=30*60*1000;
// A single native update check per account, shared by the badge and notification screen.
// No query to Supabase, no polling bursts, and no automatic installation.
export function useAppUpdate(userId,{onNewRelease,enabled=Capacitor.getPlatform()==='android'&&Capacitor.isNativePlatform(),getInstalled=loadNativeInstalledAppInfo,loadManifest=loadNativeAppUpdateManifest}={}){
 const [state,setState]=useState(null);
 const [checkState,setCheckState]=useState({userId:null,busy:false,error:''});
 const context=useRef(null),callback=useRef(onNewRelease);
 callback.current=onNewRelease;
 useEffect(()=>{
  if(!userId||!enabled){context.current=null;setState(null);return;}
  let active=true,busy=false,lastAttempt=0;
  const ctx={userId,installed:null,check:null};
  context.current=ctx;
  async function check(force=false){
   if(!active||busy)return;
   if(navigator.onLine===false){if(force)setCheckState({userId,busy:false,error:'Нет интернета. Обновление проверить не удалось.'});return;}
   if(!force&&Date.now()-lastAttempt<CHECK_TTL)return;
   busy=true;lastAttempt=Date.now();setCheckState({userId,busy:true,error:''});
   try{
    if(!ctx.installed)ctx.installed=await getInstalled();
    if(!active)return;
    const cached=readCachedAppUpdate(localStorage,userId,ctx.installed);
    if(cached)setState({...cached,userId});
    if(!force&&cached?.checkedAt&&Date.now()-Date.parse(cached.checkedAt)<CHECK_TTL)return;
    const manifest=await loadManifest();
    if(!active)return;
    const next=applyAppUpdateManifest(localStorage,userId,ctx.installed,manifest);
    if(next.refreshError)throw Error(next.refreshError);
    setState({...next,userId});
    const code=next.manifest?.versionCode;
    if(next.status==='available'&&next.unread&&Number.isInteger(code)){
      const key='forma:update-notification:v1:'+userId;
      try{
       if(localStorage.getItem(key)!==String(code)){localStorage.setItem(key,String(code));callback.current?.(next.manifest);}
      }catch{/* in-app notification is still visible */}
    }
   }catch{if(active)setCheckState({userId,busy:false,error:'Не удалось проверить актуальную версию. Попробуй позже.'});}
   finally{busy=false;if(active)setCheckState(prev=>prev.userId===userId?{...prev,busy:false}:prev);}
  }
  ctx.check=check;
  void (async()=>{
    try{
     ctx.installed=await getInstalled();if(!active)return;
     const cached=readCachedAppUpdate(localStorage,userId,ctx.installed);if(cached)setState({...cached,userId});
    }catch{}
    if(active)void check();
  })();
  const onResume=()=>{void check();};
  const timer=setInterval(()=>{if(document.visibilityState!=='hidden')void check();},CHECK_TTL);
  window.addEventListener('online',onResume);window.addEventListener('forma-resume',onResume);
  return()=>{active=false;clearInterval(timer);window.removeEventListener('online',onResume);window.removeEventListener('forma-resume',onResume);};
 },[userId,enabled,getInstalled,loadManifest]);
 const value=state?.userId===userId?state:null;
 function acknowledge(){
  const ctx=context.current,code=value?.manifest?.versionCode;
  if(!ctx||ctx.userId!==userId||!ctx.installed||!code)return;
  acknowledgeAppUpdate(localStorage,userId,ctx.installed,code);
  setState(prev=>prev?.userId===userId?{...prev,unread:false}:prev);
 }
 return {notice:value,acknowledge,check:()=>context.current?.check?.(true),checking:checkState.userId===userId&&checkState.busy,error:checkState.userId===userId?checkState.error:''};
}
