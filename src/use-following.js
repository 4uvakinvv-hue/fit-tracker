import {useEffect,useRef,useState} from 'react';
import {supabase,requireRemoteSession} from './supabase.js';
const inflight=new Map();
const normalize=data=>{if(!Array.isArray(data)||data.some(id=>typeof id!=='string'))throw Error('Invalid following response');return [...new Set(data)];};
export function fetchFollowing(userId){
 if(!userId)return Promise.resolve([]);
 if(inflight.has(userId))return inflight.get(userId);
 const task=(async()=>{await requireRemoteSession(userId);const {data,error}=await supabase.rpc('forma_list_following');if(error)throw error;return normalize(data);})();
 inflight.set(userId,task);
 void task.finally(()=>{if(inflight.get(userId)===task)inflight.delete(userId);}).catch(()=>{});
 return task;
}
export function useFollowing(userId){
 const [view,setView]=useState({userId:null,ids:[],ready:false,error:'',busy:false});
 const lock=useRef(false),epoch=useRef(0);
 useEffect(()=>{
  let active=true;const generation=++epoch.current;lock.current=false;
  setView({userId,ids:[],ready:false,error:'',busy:false});
  async function load(){if(lock.current)return;try{const ids=await fetchFollowing(userId);if(active&&epoch.current===generation&&!lock.current)setView({userId,ids,ready:true,error:'',busy:false});}catch{if(active&&epoch.current===generation)setView(v=>({...v,error:'Не удалось загрузить подписки.'}));}}
  if(userId)void load();
  const changed=e=>{if(e.detail?.userId===userId&&Array.isArray(e.detail.ids)){setView({userId,ids:e.detail.ids,ready:true,error:'',busy:false});}};
  window.addEventListener('forma:following-changed',changed);window.addEventListener('forma-resume',load);window.addEventListener('online',load);
  return()=>{active=false;++epoch.current;window.removeEventListener('forma:following-changed',changed);window.removeEventListener('forma-resume',load);window.removeEventListener('online',load);};
 },[userId]);
 async function change(actorId,enabled,all=false){
  if(!userId||(!all&&actorId===userId)||lock.current||!view.ready)return;
  const generation=epoch.current;lock.current=true;setView(v=>({...v,busy:true,error:''}));
  try{await requireRemoteSession(userId);const {data,error}=all?await supabase.rpc('forma_unfollow_all'):await supabase.rpc('forma_set_follow',{p_actor:actorId,p_enabled:enabled});if(error)throw error;const ids=normalize(data);if(all?ids.length!==0:ids.includes(actorId)!==enabled)throw Error('Following confirmation missing');if(generation===epoch.current){setView({userId,ids,ready:true,error:'',busy:false});window.dispatchEvent(new CustomEvent('forma:following-changed',{detail:{userId,ids}}));}}
  catch{if(generation===epoch.current)setView(v=>({...v,busy:false,error:'Не удалось изменить подписку. Попробуй ещё раз.'}));}
  finally{if(generation===epoch.current)lock.current=false;}
 }
 return {...(view.userId===userId?view:{userId,ids:[],ready:false,error:'',busy:false}),toggle:(actorId,enabled)=>change(actorId,enabled),unfollowAll:()=>change(null,false,true)};
}
