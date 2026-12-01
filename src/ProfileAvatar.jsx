import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {supabase} from './supabase.js';

const side=320;
const center={x:side/2,y:side/2};
const clamp=(value,min,max)=>Math.min(max,Math.max(min,value));
const initialCrop={zoom:1,x:0,y:0};

export function ProfileAvatar({person,className}){
 const url=person?.avatar_url;
 const [failedUrl,setFailedUrl]=useState(null);
 return <span className={className} aria-hidden="true">
  {url&&url!==failedUrl
    ?<img className="profile-avatar-image" src={url} alt="" onError={()=>setFailedUrl(url)}/>
    :person?.name?.trim()?.[0]?.toUpperCase()||'У'}
 </span>;
}

export function ProfileAvatarEditor({profile,onChanged}){
 const [bitmap,setBitmap]=useState(null);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [success,setSuccess]=useState('');
 const uid=profile?.id;
 useEffect(()=>()=>bitmap?.close(),[bitmap]);

 async function choose(event){
  const file=event.target.files?.[0];
  event.target.value='';
  if(!file||!uid)return;
  setError('');setSuccess('');
  if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>8*1024*1024){
   setError('Выбери JPG, PNG или WebP до 8 МБ.');return;
  }
  setBusy(true);
  try{setBitmap(await createImageBitmap(file));}
  catch{setError('Не удалось открыть фото. Попробуй другое изображение.');}
  finally{setBusy(false);}
 }

 async function save(canvas){
  setBusy(true);setError('');
  try{
   const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/webp',.86));
   if(!blob||blob.type!=='image/webp')throw Error('Браузер не смог подготовить аватар.');
   const path=uid+'/avatar-'+crypto.randomUUID()+'.webp';
   const storage=supabase.storage.from('forma-avatars');
   const {error:uploadError}=await storage.upload(path,blob,{contentType:'image/webp',upsert:false});
   if(uploadError)throw uploadError;
   const {error:saveError}=await supabase.from('forma_profile_avatars').upsert({user_id:uid,avatar_path:path,updated_at:new Date().toISOString()});
   if(saveError){void storage.remove([path]).catch(()=>{});throw saveError;}
   const {data}=storage.getPublicUrl(path);
   onChanged?.({avatar_path:path,avatar_url:data.publicUrl});
   if(profile.avatar_path)void storage.remove([profile.avatar_path]).catch(()=>{});
   setBitmap(null);setSuccess('Фото профиля обновлено.');
  }catch(err){setError(err.message||'Не удалось загрузить фото.');}
  finally{setBusy(false);}
 }

 return <section className="forma-avatar-editor glass-card">
  <ProfileAvatar person={profile} className="forma-avatar-display"/>
  <div>
   <strong>Фотография профиля</strong>
   <p>Показывается на главной и в списке участников</p>
   <label className="forma-avatar-upload">Изменить фото
    <input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy||!uid}
     aria-label="Изменить фотографию профиля" onChange={choose}/>
   </label>
   {error&&!bitmap&&<small role="alert" className="error-line">{error}</small>}
   {success&&<small role="status" className="success-line">{success}</small>}
  </div>
  {bitmap&&<AvatarCrop bitmap={bitmap} busy={busy} error={error} onSave={save} onCancel={()=>{setBitmap(null);setError('');}}/>}
 </section>;
}

function AvatarCrop({bitmap,busy,error,onSave,onCancel}){
 const dialog=useRef(null);
 const canvas=useRef(null);
 const pointers=useRef(new Map());
 const [crop,setCrop]=useState(initialCrop);
 const baseScale=side/Math.min(bitmap.width,bitmap.height);

 useEffect(()=>{dialog.current.showModal();},[]);
 useLayoutEffect(()=>{
  const ctx=canvas.current.getContext('2d');
  const width=bitmap.width*baseScale*crop.zoom;
  const height=bitmap.height*baseScale*crop.zoom;
  ctx.clearRect(0,0,side,side);
  ctx.drawImage(bitmap,(side-width)/2+crop.x,(side-height)/2+crop.y,width,height);
 },[bitmap,baseScale,crop]);

 function moveCrop(previous,from,to,factor){
  const zoom=clamp(previous.zoom*factor,1,5);
  const ratio=zoom/previous.zoom;
  const xLimit=Math.max(0,(bitmap.width*baseScale*zoom-side)/2);
  const yLimit=Math.max(0,(bitmap.height*baseScale*zoom-side)/2);
  return {
   zoom,
   x:clamp(to.x-center.x+(center.x+previous.x-from.x)*ratio,-xLimit,xLimit),
   y:clamp(to.y-center.y+(center.y+previous.y-from.y)*ratio,-yLimit,yLimit),
  };
 }

 function point(event){
  const rect=canvas.current.getBoundingClientRect();
  return {x:(event.clientX-rect.left)*side/rect.width,y:(event.clientY-rect.top)*side/rect.height};
 }
 function start(event){
  if(busy||event.button!==0||pointers.current.size>=2)return;
  event.currentTarget.setPointerCapture(event.pointerId);
  pointers.current.set(event.pointerId,point(event));
 }
 function move(event){
  if(busy||!pointers.current.has(event.pointerId))return;
  const before=gesture(pointers.current);
  pointers.current.set(event.pointerId,point(event));
  const after=gesture(pointers.current);
  const factor=before.distance>0&&after.distance>0?after.distance/before.distance:1;
  setCrop(current=>moveCrop(current,before.point,after.point,factor));
 }
 function end(event){pointers.current.delete(event.pointerId);}

 return <dialog ref={dialog} className="avatar-crop-dialog" aria-labelledby="avatar-crop-title"
  onCancel={event=>{event.preventDefault();if(!busy)onCancel();}}>
  <h2 id="avatar-crop-title">Как будет выглядеть аватар</h2>
  <canvas ref={canvas} className="avatar-crop-preview" width={side} height={side}
   aria-label="Круглый предпросмотр фотографии" onPointerDown={start} onPointerMove={move}
   onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}/>
  <p>Перетащи фото. Чтобы изменить масштаб, разведи два пальца или используй ползунок.</p>
  <label className="avatar-crop-scale">Масштаб
   <input type="range" min="1" max="5" step=".01" value={crop.zoom} disabled={busy}
    onChange={event=>{const zoom=Number(event.target.value);setCrop(current=>moveCrop(current,center,center,zoom/current.zoom));}}/>
  </label>
  {error&&<p role="alert" className="error-line">{error}</p>}
  <footer>
   <button type="button" className="secondary-dark" disabled={busy} onClick={onCancel}>Отмена</button>
   <button type="button" className="gradient-button" disabled={busy} onClick={()=>onSave(canvas.current)}>{busy?'Сохраняем…':'Сохранить фото'}</button>
  </footer>
 </dialog>;
}

function gesture(pointers){
 const [first,second]=pointers.values();
 if(!second)return {point:first,distance:0};
 return {
  point:{x:(first.x+second.x)/2,y:(first.y+second.y)/2},
  distance:Math.hypot(first.x-second.x,first.y-second.y),
 };
}
