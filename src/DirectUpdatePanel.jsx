import {useEffect,useRef,useState} from 'react';
import {directUpdater,directUpdateAvailable,normalizeDirectUpdateState,updateSafeToInstall} from './direct-update.js';
const phaseText={checking:'Проверяем подписанную версию…',downloading:'Скачиваем обновление в фоне…',current:'Установлена актуальная версия.',idle:'Ожидаем подходящего Wi‑Fi.',retry:'Не удалось скачать или проверить обновление. Повторим позже.','not-direct':'Автоскачивание начнёт работать, когда будет выпущена следующая прямая версия.',ready:'Обновление проверено.'};
export default function DirectUpdatePanel({screen}){
 const [state,setState]=useState(null),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const locked=useRef(false),active=useRef(true);
 useEffect(()=>{
  active.current=true;
  if(!directUpdateAvailable())return()=>{active.current=false;};
  let checking=false;
  async function check(){if(checking)return;checking=true;try{const next=normalizeDirectUpdateState(await directUpdater.getState());if(active.current)setState(next);}catch{}finally{checking=false;}}
  void check();
  const timer=setInterval(()=>{if(document.visibilityState!=='hidden')void check();},5000);
  window.addEventListener('forma-resume',check);window.addEventListener('focus',check);
  return()=>{active.current=false;clearInterval(timer);window.removeEventListener('forma-resume',check);window.removeEventListener('focus',check);if(locked.current)void directUpdater.cancelInstall().catch(()=>{});};
 },[]);
 async function invoke(fn){
  if(locked.current)return;locked.current=true;setBusy(true);setMessage('');
  try{const result=await fn();if(active.current&&result?.supported!==undefined)setState(normalizeDirectUpdateState(result));}
  catch(e){if(active.current)setMessage(e?.message||'Действие не выполнено. Попробуй позже.');}
  finally{locked.current=false;if(active.current)setBusy(false);}
 }
 if(!state)return null;
 function install(){
  if(!updateSafeToInstall(globalThis.localStorage,screen)){setMessage('Не удалось проверить состояние приложения. Открой раздел «О приложении» и попробуй снова. Данные не удаляются.');return;}
  if(!state.canInstall){void invoke(()=>directUpdater.openInstallPermission());return;}
  void invoke(()=>directUpdater.installVerified({safeToInstall:true,versionCode:state.versionCode}));
 }
 return <section className="glass-card feed-settings" aria-label="Автоскачивание FORMA">
  <header><strong>Обновления по Wi‑Fi</strong><button type="button" disabled={busy} onClick={()=>invoke(()=>directUpdater.setEnabled({enabled:!state.enabled}))}>{state.enabled?'Отключить':'Включить'}</button></header>
  <p>Если включить, FORMA будет сама скачивать официальную подписанную версию в фоне по нетарифицируемому Wi‑Fi. Тренировки и данные не изменяются.</p>
  {state.enabled&&<>
    <p role="status">{state.ready?'Версия '+state.versionName+' готова к установке.':phaseText[state.phase]||'Ожидаем проверки.'}</p>
    {!state.wifi&&!state.ready&&<small>Ожидаем Wi‑Fi; мобильные данные не расходуются.</small>}
    {state.ready?<button className="secondary-dark" type="button" disabled={busy} onClick={install}>{state.canInstall?'Установить обновление':'Разрешить установку в Android'}</button>:<button className="secondary-dark" type="button" disabled={busy} onClick={()=>invoke(()=>directUpdater.checkNow())}>Проверить и скачать</button>}
    {state.ready&&<small>Android покажет системное подтверждение. Приложение обновится поверх без удаления данных.</small>}
  </>}
  {message&&<p role="alert">{message}</p>}
  {busy&&<div role="status" aria-live="polite" style={{position:'fixed',inset:0,zIndex:99999,background:'rgba(0,0,0,.7)',display:'grid',placeItems:'center',color:'white',pointerEvents:'all'}}>Проверяем обновление…</div>}
 </section>;
}
