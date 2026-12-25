import {workoutPlanStatus} from './workout-sync.js';
// Device-only storage, isolated by account. No separate copy of auth tokens.
export const AUTH_STORAGE_KEY='sb-osxxmmutwehabkvylkki-auth-token';
const key=(user,part)=>'forma:offline:v1:'+user+':'+part;
const read=(storage,k)=>{try{return JSON.parse(storage.getItem(k));}catch{return null;}};
const write=(storage,k,data)=>storage.setItem(k,JSON.stringify(data));
export function readStoredSession(storage){
 const s=read(storage,AUTH_STORAGE_KEY);
 return s?.user?.id&&typeof s.access_token==='string'&&typeof s.refresh_token==='string'?s:null;
}
export function readSnapshot(storage,user){
 const s=read(storage,key(user,'snapshot'));return s?.userId===user?s:null;
}
export function writeSnapshot(storage,user,data){
 const compact=(data.sessions||[]).filter(s=>!s.pending_sync).map(s=>({...s,routePoints:[],route_points:null}));
 const snapshot={...data,userId:user,savedAt:new Date().toISOString(),sessions:compact};
 try{write(storage,key(user,'snapshot'),snapshot);return true;}
 catch{try{write(storage,key(user,'snapshot'),{...snapshot,sessions:compact.slice(-100)});return true;}catch{return false;}}
}
export function patchSnapshot(storage,user,patch){
 const before=readSnapshot(storage,user)||{profile:null,sessions:[],templates:{},schedule:{},dailySteps:[],expeditionDays:[]};
 return writeSnapshot(storage,user,{...before,...patch(before)});
}
// The account ID is the local namespace; never read another account's feed.
export function readFeedCache(storage,user,scope='all'){
 const saved=read(storage,key(user,scope==='followed'?'feed-followed':'feed'));
 return saved?.userId===user&&Array.isArray(saved.events)?{events:saved.events.slice(0,30),savedAt:saved.savedAt}:null;
}
export function writeFeedCache(storage,user,events,scope='all'){
 if(!user||!Array.isArray(events))return false;
 try{write(storage,key(user,scope==='followed'?'feed-followed':'feed'),{userId:user,events:events.slice(0,30),savedAt:new Date().toISOString()});return true;}catch{return false;}
}
export function readCoachCache(storage,user){
 const s=read(storage,key(user,'coach'));return s?.userId===user?s:null;
}
export function writeCoachCache(storage,user,data){
 try{write(storage,key(user,'coach'),{...data,userId:user,savedAt:new Date().toISOString()});return true;}catch{return false;}
}
export function clearCoachCache(storage,user){try{storage.removeItem(key(user,'coach'));}catch{}}
export function queueItems(storage,user){
 const prefix=key(user,'outbox:'),result=[];
 for(let i=0;i<storage.length;i++){
  const k=storage.key(i);if(!k?.startsWith(prefix))continue;
  const item=read(storage,k);
  if(item?.userId===user&&item.id&&['session','templates'].includes(item.kind))result.push(item);
 }
 return result.sort((a,b)=>a.queuedAt.localeCompare(b.queuedAt)||a.id.localeCompare(b.id));
}
export function enqueue(storage,user,item){
 if(!user||!item.id)throw Error('Missing local workout identifier');
 const k=key(user,'outbox:'+item.id),prior=read(storage,k);
 if(prior?.userId===user&&prior.kind==='session')return prior;
 const next={...item,userId:user,queuedAt:new Date().toISOString()};
 write(storage,k,next); // must succeed before draft can be cleared
 return next;
}
export function removeQueued(storage,user,item){
 const k=key(user,'outbox:'+item.id),current=read(storage,k);
 if(current?.userId===user&&current.queuedAt===item.queuedAt)storage.removeItem(k);
}
export function pendingCoachIds(storage,user){
 return queueItems(storage,user).filter(x=>x.kind==='session'&&x.row.coach_plan_id).map(x=>x.row.coach_plan_id);
}
export function overlaySessions(server,items,map){
 const byId=new Map(server.map(s=>[s.id,s]));
 for(const item of items.filter(x=>x.kind==='session')){
  if(!byId.has(item.row.id))byId.set(item.row.id,map({...item.row,created_at:item.queuedAt,rating_eligible:false,pending_rating_eligible:item.row.rating_eligible===true,pending_sync:true}));
 }
 return [...byId.values()].sort((a,b)=>String(a.date).localeCompare(String(b.date))||String(a.created_at||'').localeCompare(String(b.created_at||'')));
}
export function overlayTemplates(server,items){
 const result={...server};
 for(const item of items.filter(x=>x.kind==='templates'))for(const row of item.rows){
  const current=result[row.gym_group];
  if(current?.updatedAt&&Date.parse(current.updatedAt)>Date.parse(row.updated_at))continue;
  result[row.gym_group]={baseRows:row.base_rows,extraRows:row.extra_rows,updatedAt:row.updated_at};
 }
 return result;
}
export function overlaySchedule(server,items){
 const result={...server};
 for(const item of items.filter(x=>x.kind==='session')){
  const row=item.row,old=result[row.date];
  if(!old?.updatedAt||new Date(old.updatedAt).getTime()<=Date.parse(item.queuedAt))result[row.date]={type:row.type,status:workoutPlanStatus(row),customTitle:row.title||'',updatedAt:item.queuedAt};
 }
 return result;
}
export async function drainOutbox(storage,user,{canContinue=()=>true,upload,ack}){
 let count=0;
 const items=queueItems(storage,user);
 // A template failure must not block submission of actual workout results.
 const ordered=[...items.filter(x=>x.kind==='session'),...items.filter(x=>x.kind==='templates')];
 for(const item of ordered){
  if(!canContinue())break;
  const result=await upload(item);
  if(!canContinue())break;
  await ack(item,result);
  removeQueued(storage,user,item);count++;
 }
 return count;
}
