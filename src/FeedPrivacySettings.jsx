import {useEffect,useRef,useState} from 'react';
import {supabase,requireRemoteSession} from './supabase.js';

// Never copy the receive-notification toggles into this sharing preference.
// The server owns the privacy flag; an unverified write never appears successful.
export default function FeedPrivacySettings({userId}){
  const [value,setValue]=useState(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
  const alive=useRef(false),saving=useRef(false);
  useEffect(()=>{
    alive.current=true;
    let active=true;
    const controller=new AbortController();
    setValue(null);setBusy(false);setNotice('');saving.current=false;
    async function load(){
      try{
        await requireRemoteSession(userId);
        if(!active)return;
        const {data,error}=await supabase.rpc('forma_get_feed_privacy').abortSignal(controller.signal);
        if(error||typeof data!=='boolean')throw error||new Error('Invalid privacy response');
        if(active)setValue(data);
      }catch(err){if(active)setNotice('Не удалось загрузить настройку. Открой профиль повторно с интернетом.');}
    }
    if(userId)void load();
    return ()=>{active=false;alive.current=false;controller.abort();};
  },[userId]);
  async function toggle(){
    if(value===null||saving.current)return;
    saving.current=true;
    setBusy(true);setNotice('');
    const next=!value;
    try{
      await requireRemoteSession(userId);
      const {data,error}=await supabase.rpc('forma_set_feed_privacy',{p_publish:next});
      if(error||data!==next)throw error||new Error('Privacy confirmation missing');
      if(alive.current){setValue(data);setNotice(data?'Публикация включена.':'Активности скрыты из общей ленты.');}
    }catch(err){if(alive.current)setNotice('Не удалось подтвердить изменение. Проверь интернет и повтори.');}
    finally{saving.current=false;if(alive.current)setBusy(false);}
  }
  return <section className="glass-card" style={{padding:16,marginBottom:12}}><h2>Конфиденциальность</h2>
    <div className="feed-setting-row"><span>Публиковать активности в ленте</span>
      <button type="button" role="switch" aria-label="Публиковать активности в ленте" aria-checked={value===true} className={value===true?'on':''} disabled={busy||value===null} onClick={toggle}>{busy?'Сохраняю…':value===null?'—':value?'Вкл':'Выкл'}</button>
    </div><p>При отключении другие участники не будут видеть твои активности, баллы за отдельные события и серии. Общий рейтинг и начисление баллов сохраняются.</p>
    <small>Настройка применяется на сервере. Уже загруженная на другом устройстве лента обновится при следующем подключении к интернету.</small>{notice&&<p role="status">{notice}</p>}
  </section>;
}
