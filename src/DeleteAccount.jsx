import {useRef,useState} from 'react';
import {supabase,createReauthenticationClient} from './supabase.js';
import {DELETE_CONFIRMATION} from './delete-account.js';

export default function DeleteAccount({email,userId,onDeleted}){
 const dialog=useRef(null),busy=useRef(false);
 const [phrase,setPhrase]=useState(''),[password,setPassword]=useState(''),[phase,setPhase]=useState('idle'),[error,setError]=useState('');
 function open(){setPhrase('');setPassword('');setError('');dialog.current.showModal();}
 async function submit(event){
  event.preventDefault();
  if(busy.current||!password||phrase.trim().toUpperCase()!==DELETE_CONFIRMATION)return;
  busy.current=true;setPhase('pending');setError('');
  const reauth=createReauthenticationClient();
  let result,verified=false;
  try{
   const {data,error:authError}=await reauth.auth.signInWithPassword({email,password});
   setPassword('');
   verified=!authError&&data.user?.id===userId&&!!data.session?.access_token;
   if(verified)result=await supabase.functions.invoke('delete-account',{
    headers:{Authorization:'Bearer '+data.session.access_token},body:{confirmation:DELETE_CONFIRMATION}
   });
  }catch{/* show a retryable error below */}
  if(result?.data?.ok!==true||result.error){
   void reauth.auth.signOut({scope:'local'}).catch(()=>{});
   setPassword('');
   const code=result?.error?.context?.status;
   setError(!verified?'Не удалось подтвердить пароль. Проверь пароль и подключение.':code===401?'Сессия истекла. Повтори подтверждение.':code===403?'Не удалось подтвердить право на удаление аккаунта.':'Не удалось подтвердить удаление. Проверь интернет и повтори.');
   busy.current=false;setPhase('idle');return;
  }
  dialog.current?.close();onDeleted();
 }
 return <section className="glass-card" style={{padding:16,marginBottom:12}}>
  <h2>Удаление аккаунта</h2>
  <p>Профиль и данные твоего аккаунта в FORMA будут удалены без возможности восстановления.</p>
  <button type="button" className="secondary-button" onClick={open}>Удалить аккаунт</button>
  <dialog ref={dialog} className="glass-card" style={{width:'min(90%,420px)',padding:20,background:'#191f2a',color:'#fff'}} aria-labelledby="delete-account-heading"
   onCancel={e=>{if(busy.current)e.preventDefault();}}>
   <form onSubmit={submit}>
    <h2 id="delete-account-heading">Удалить аккаунт FORMA?</h2>
    <p>Ты потеряешь тренировки, историю, челленджи и данные профиля. Это действие нельзя отменить.</p>
    <label>Для подтверждения введи «УДАЛИТЬ»
     <input style={{display:'block',width:'100%'}} value={phrase} onChange={e=>setPhrase(e.target.value)} autoComplete="off" disabled={phase==='pending'}/>
    </label>
    <label style={{display:'block',marginTop:12}}>Текущий пароль
     <input style={{display:'block',width:'100%'}} type="password" value={password} onChange={e=>setPassword(e.target.value)} autoComplete="current-password" disabled={phase==='pending'}/>
    </label>
    {error&&<p role="alert" className="error-line">{error}</p>}
    <div style={{display:'flex',gap:12,marginTop:16}}>
     <button type="button" className="secondary-button" onClick={()=>dialog.current.close()} disabled={phase==='pending'}>Отмена</button>
     <button type="submit" className="secondary-button" disabled={phase==='pending'||!password||phrase.trim().toUpperCase()!==DELETE_CONFIRMATION}>
      {phase==='pending'?'Удаляем…':'Удалить навсегда'}
     </button>
    </div>
   </form>
  </dialog>
 </section>;
}
