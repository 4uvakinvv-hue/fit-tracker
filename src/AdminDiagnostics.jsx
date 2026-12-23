import React,{useEffect,useRef,useState} from 'react';
import {supabase} from './supabase.js';
import './admin-diagnostics.css';
const timestamp=value=>value?new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}).format(new Date(value)):'нет данных';
const count=value=>value===null||value===undefined?'нет диагностических данных':String(value);
const sourceNames={health_connect:'Health Connect',android_step_counter:'Датчик Android'};
const platformName={android:'Android',ios:'iOS',web:'Веб'};

export function summarizeDiagnostics(users) {
  const reports=users.flatMap(u=>u.reports||[]);
  const recentProblems=users.filter(u=>(u.reports||[]).some(r=>(r.failed||0)>0||(r.queue_count||0)>0));
  return {users:users.length,withReports:users.filter(u=>u.reports?.length).length,requests:reports.reduce((n,r)=>n+Number(r.requests||0),0),problems:recentProblems.length};
}

function Report({report:r}){
  const successful=r.requests?Math.max(0,r.requests-r.failed-Number(r.cancelled||0)):0;
  return <section className="glass-card admin-diagnostic-report">
    <strong>{platformName[r.platform]||r.platform} · {r.os} · версия {r.version||'не передана'}</strong>
    <dl>
      <dt>Последняя связь · отчёт</dt><dd>{timestamp(r.received_at)}</dd>
      <dt>Последний успешный запрос</dt><dd>{timestamp(r.last_ok_at)}</dd>
      <dt>Успешная синхронизация</dt><dd>{timestamp(r.last_sync_at)}</dd>
      <dt>Известная локальная очередь</dt><dd>{count(r.queue_count)}</dd>
      <dt>Запросов за {Math.round(r.span_seconds/60)} мин.</dt><dd>{r.requests}; без ошибок {successful}; отменено {r.cancelled||0}</dd>
      <dt>Ответ fetch · среднее / максимум</dt><dd>{r.requests?Math.round(r.total_ms/r.requests)+' / '+r.max_ms+' мс':'нет данных'}</dd>
      <dt>Ошибки авторизации</dt><dd>{r.auth_errors}</dd>
      <dt>Ошибки записи</dt><dd>{r.save_errors}</dd>
      <dt>Ошибки сети</dt><dd>{r.network_errors}</dd>
      <dt>Повторные попытки (очередь)</dt><dd>{r.retries}</dd>
      <dt>HTTP-статусы</dt><dd>{Object.entries(r.statuses||{}).map(([k,v])=>k+': '+v).join(', ')||'нет данных'}</dd>
    </dl>
  </section>;
}
export default function AdminDiagnostics(){
  const [open,setOpen]=useState(false),[users,setUsers]=useState([]),[status,setStatus]=useState('idle'),[expanded,setExpanded]=useState(null);
  const controller=useRef(null);
  useEffect(()=>()=>controller.current?.abort(),[]);
  async function load(){
    if(controller.current)return;
    const active=new AbortController();controller.current=active;setStatus('loading');
    try{
      const {data,error}=await supabase.rpc('forma_admin_diagnostics_v1').abortSignal(active.signal);
      if(active.signal.aborted)return;
      if(error||!Array.isArray(data))throw error||new Error('invalid response');
      setUsers(data);setStatus('ready');
    }catch{if(!active.signal.aborted){setUsers([]);setStatus('error');}}
    finally{if(controller.current===active)controller.current=null;}
  }
  const summary=summarizeDiagnostics(users);
  return <section className="glass-card admin-users-card admin-diagnostics">
    <button type="button" className="admin-users-toggle" onClick={()=>{setOpen(v=>!v);if(!open&&status==='idle')void load();}}><span><small>Админка</small><strong>Диагностика работы</strong></span><b>{open?'⌃':'⌄'}</b></button>
    {open&&<div className="admin-users-body">
      <header><span>{status==='ready'?summary.users+' пользователей':'Состояние системы'}</span><button type="button" onClick={load} disabled={status==='loading'}>{status==='loading'?'Загружаю…':'Обновить'}</button></header>
      {status==='error'&&<p className="error-line">Диагностика временно недоступна или доступ не подтверждён сервером.</p>}
      {status==='ready'&&<><p>Данные устройств: {summary.withReports} из {summary.users}. С ошибками или очередью: {summary.problems}. Запросов в последних отчётах: {summary.requests}.</p>
        <small>Последний полученный отчёт по каждой платформе за отдельный период. Более старые отчёты и устройства без отчётов не означают, что ошибок нет. Источник отчёта — устройство, а не серверный журнал.</small>
        <div className="admin-users-list">{users.map(u=><article key={u.id}>
          <div className="admin-user-main"><strong>{u.name||'Без имени'}</strong><small>Вход: {timestamp(u.last_sign_in_at)} · последняя тренировка получена: {timestamp(u.last_workout_received_at)}</small>
            <small>Последняя запись шагов: {timestamp(u.last_steps_received_at)}</small>
            <button type="button" className="secondary-dark" aria-expanded={expanded===u.id} onClick={()=>setExpanded(v=>v===u.id?null:u.id)}>{expanded===u.id?'Свернуть':'Подробнее'}</button></div>
          {expanded===u.id&&<div className="admin-diagnostic-detail">
            {u.reports?.length?u.reports.map(r=><Report key={r.platform} report={r}/>):<p>Нет диагностических данных устройства.</p>}
            <details><summary>Источники шагов · последние 14 дней</summary>{u.steps?.length?<ul>{u.steps.map(s=><li key={s.date}>{s.date} · {sourceNames[s.source]||'другой источник'} · {timestamp(s.updated_at)}</li>)}</ul>:<p>Нет записей за этот период.</p>}</details>
          </div>}
        </article>)}</div></>}
    </div>}
  </section>;
}
