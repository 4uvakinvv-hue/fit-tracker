import {useEffect,useRef,useState} from 'react';
import {supabase} from './supabase.js';
import {challengeCatalog,challengeProgress,challengeCompanions,forma100Day,forma100Days} from './challenge-progress.js';
import {Forma100Join} from './Forma100.jsx';

const numbers=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2});
const stamp=new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
const fmtDate=date=>stamp.format(new Date(date));
const statusLabels={active:'В процессе',complete:'Пройден',failed:'Попытка завершена',stopped:'Участие прекращено'};
const attemptFields='id,challenge,mode,start_on,stopped_on,days,revision,created_at';
const programTitle='FORMA 100%';

export default function Challenges({userId,today,sessions,steps,program,onOpenProgram,onBack,photos}){
 const [attempts,setAttempts]=useState(null);
 const [tab,setTab]=useState('catalog');
 const [selected,setSelected]=useState(null);
 const [pending,setPending]=useState(false);
 const [error,setError]=useState('');
 const request=useRef(false);
 useEffect(()=>{
  let active=true;
  const refresh=async()=>{
   try{
    const rows=await getAttempts();
    if(active)setAttempts(rows);
   }catch{
    if(active)setError('Не удалось загрузить челленджи. Открой раздел ещё раз.');
   }
  };
  refresh();
  return ()=>{active=false;};
 },[userId]);
 async function getAttempts(){
  const {data,error}=await supabase.from('forma_challenge_attempts').select(attemptFields).eq('user_id',userId).order('created_at',{ascending:false});
  if(error)throw error;
  return data;
 }
 const views=(attempts??[]).flatMap(attempt=>{
  const challenge=challengeCatalog.find(item=>item.id===attempt.challenge);
  return challenge?[{challenge,attempt,progress:challengeProgress(challenge,attempt,today,sessions,steps)}]:[];
 });
 const baseline=program.baseline;
 const programDay=baseline?forma100Day(baseline.measured_on,today):null;
 const detail=views.find(view=>view.attempt.id===selected);
 const catalogEntry=challengeCatalog.find(item=>item.id===selected);

 async function mutate(operation){
  if(request.current)return;
  request.current=true;setPending(true);setError('');
  try{await operation();setAttempts(await getAttempts());}
  catch{setError('Не удалось сохранить изменение. Проверь соединение и обнови раздел.');}
  finally{request.current=false;setPending(false);}
 }
 function join(challenge,mode=null){
  const current=views.find(view=>view.challenge.id===challenge.id&&view.progress.status==='active');
  if(current){setSelected(current.attempt.id);return;}
  return mutate(async()=>{
   const id=crypto.randomUUID();
   const previous=attempts.find(attempt=>attempt.challenge===challenge.id);
   const {error}=await supabase.from('forma_challenge_attempts')
    .insert({id,challenge:challenge.id,mode,previous_id:previous?.id??null});
   if(error?.code==='23505'){
    const rows=await getAttempts();
    const latest=rows.find(attempt=>attempt.challenge===challenge.id);
    if(!latest)throw error;
    setSelected(latest.id);
   }else if(error)throw error;
   else setSelected(id);
   setTab('active');
  });
 }
 function change(attempt,patch){
  return mutate(async()=>{
   const {data,error}=await supabase.from('forma_challenge_attempts').update({...patch,revision:attempt.revision+1})
    .eq('id',attempt.id).eq('revision',attempt.revision).select('id').maybeSingle();
   if(error)throw error;
   if(!data){setAttempts(await getAttempts());throw Error('Attempt changed');}
  });
 }
 function showTab(next){setSelected(null);setTab(next);setError('');}
 const openProgram=()=>{setSelected(null);onOpenProgram();};

 return <main className="sub-screen challenges-screen">
  <header className="screen-back-row"><button type="button" className="back-button" aria-label="Назад" onClick={()=>selected?setSelected(null):onBack()}>‹</button><h1>{detail?.challenge.title??catalogEntry?.title??(selected?'FORMA 100%':'Челленджи')}</h1></header>
  {error&&<p role="alert">{error}</p>}
  {detail?<AttemptDetails key={detail.attempt.id} {...detail} today={today} pending={pending} onUpdate={change}/>
   :catalogEntry?<ChallengeJoin challenge={catalogEntry} pending={pending||!attempts} join={join}/>
   :selected==='forma100'?<section className="glass-card challenge-card">
     <p>Питание, вес и привычки с AI-куратором.</p>
     {program.loading?<p role="status">Загружаем программу…</p>
      :program.error?<button type="button" className="secondary-dark" onClick={()=>program.reload()}>Повторить загрузку</button>
      :baseline?<button type="button" className="gradient-button" onClick={openProgram}>Открыть «Сегодня»</button>
      :<Forma100Join onJoin={async weight=>{await program.join(weight);openProgram();}}/>}
    </section>
   :<>
    <div className="challenge-tabs" role="group" aria-label="Список челленджей">
     {[['active','Активные'],['catalog','Каталог'],['history','История']].map(([id,label])=><button type="button" className="secondary-dark" key={id} aria-pressed={tab===id} onClick={()=>showTab(id)}>{label}</button>)}
    </div>
    {tab==='catalog'?<>
     <button type="button" className="glass-card challenge-card challenge-tile" onClick={()=>setSelected('forma100')}>
      <strong>{programTitle}</strong><span>Питание и вес с AI-куратором</span>
      <small>{baseline?'Открыть программу':'98 дней'}</small>
     </button>
     {challengeCatalog.map(challenge=><button type="button" key={challenge.id} className="glass-card challenge-card challenge-tile" onClick={()=>setSelected(challenge.id)}>
      {photos[challenge.id]&&<img src={photos[challenge.id]} alt="" loading="lazy"/>}
      <strong>{challenge.title}</strong><span>{numbers.format(challenge.target)} {challenge.unit} · {challenge.duration} дней</span>
     </button>)}
    </>:<>
     {baseline&&((tab==='active'&&programDay<=forma100Days)||(tab==='history'&&programDay>forma100Days))&&
      <button type="button" className="glass-card challenge-card challenge-tile" onClick={openProgram}>
       <strong>{programTitle}</strong><span>{programDay<=forma100Days?'День '+programDay+' из '+forma100Days:'История программы'}</span>
      </button>}
     {views.filter(view=>tab==='active'?view.progress.status==='active':view.progress.status!=='active').map(view=><button type="button" key={view.attempt.id} className="glass-card challenge-card challenge-tile" onClick={()=>setSelected(view.attempt.id)}>
      <strong>{view.challenge.title}</strong>
      <span>{statusLabels[view.progress.status]} · {fmtDate(view.attempt.start_on)}</span>
      <progress value={view.progress.percent} max="100" aria-label="Прогресс"/>
      <small>{numbers.format(view.progress.total)} из {numbers.format(view.challenge.target)} {view.challenge.unit}</small>
     </button>)}
     {attempts&&!(baseline&&((tab==='active'&&programDay<=forma100Days)||(tab==='history'&&programDay>forma100Days)))&&
      !views.some(view=>tab==='active'?(view.progress.status==='active'):(view.progress.status!=='active'))&&
      <p className="soft-text">{tab==='active'?'Выбери челлендж в каталоге.':'Здесь появятся завершённые попытки.'}</p>}
    </>}
    {attempts===null&&!error&&<p role="status">Загружаем челленджи…</p>}
   </>}
 </main>;
}

function ChallengeJoin({challenge,pending,join}){
 const [mode,setMode]=useState('strict');
 return <section className="glass-card challenge-card">
  <p>{numbers.format(challenge.target)} {challenge.unit} · {challenge.duration} дней.</p>
  {challenge.id==='sobriety'&&<fieldset>
   <legend>Режим</legend>
   <label><input type="radio" name="sobriety" checked={mode==='strict'} onChange={()=>setMode('strict')}/> Строгий</label>
   <label><input type="radio" name="sobriety" checked={mode==='adaptive'} onChange={()=>setMode('adaptive')}/> Адаптивный</label>
   <p>{mode==='strict'?'День употребления завершает попытку.':'Каждый день употребления добавляет 7 дней. Три таких дня за 30 дней завершают попытку.'}</p>
   <p className="soft-text">При алкогольной зависимости обсуди отказ от алкоголя с врачом.</p>
  </fieldset>}
  <button type="button" className="gradient-button" disabled={pending} onClick={()=>join(challenge,challenge.id==='sobriety'?mode:null)}>Вступить</button>
 </section>;
}

function AttemptDetails({challenge,attempt,progress,today,pending,onUpdate}){
 const manual=challenge.id==='sobriety'||challenge.id==='vegetables';
 const [date,setDate]=useState(today<progress.finish?today:progress.finish);
 const [confirmStop,setConfirmStop]=useState(false);
 function mark(status){
  if(!date||!progress.daily.has(date))return;
  onUpdate(attempt,{days:{...attempt.days,[date]:status}});
 }
 const delta=progress.total-progress.expected;
 const canConfirmPast=[...progress.daily.entries()].some(([day,value])=>day<today&&value===null);
 return <section className="glass-card challenge-card">
  <p>{fmtDate(attempt.start_on)} — {fmtDate(progress.finish)} · {statusLabels[progress.status]}</p>
  <progress value={progress.percent} max="100" aria-label="Прогресс"/>
  <strong>{numbers.format(progress.total)} из {numbers.format(challenge.target)} {challenge.unit}</strong>
  <span>День {progress.day} из {progress.duration} · {numbers.format(progress.percent)}%</span>
  {!manual&&(challenge.id==='steps'&&!progress.daily.size
   ?<p>Шаги за период ещё не получены. Проверь синхронизацию в разделе шагов FORMA.</p>
   :<p>План на конец вчерашнего дня — {numbers.format(progress.expected)}. {delta===0?'По плану.':delta>0?'Опережение — '+numbers.format(delta)+'.':'До плана — '+numbers.format(-delta)+'.'} {progress.pace!==null&&progress.status==='active'?'Осталось в среднем '+numbers.format(progress.pace)+' в день.':''}</p>)}
  {manual&&<>
   <p>Текущая серия — {progress.series}. Самая длинная — {progress.longest}. Без отметки — {progress.missing}.</p>
   {challenge.id==='sobriety'&&<p>Дней употребления за 30 дней — {progress.lapseWindow}. Продление — {progress.extension} дн.</p>}
   {progress.status!=='stopped'&&<div className="challenge-controls">
    <label>Дата отметки<input type="date" min={attempt.start_on} max={today<progress.finish?today:progress.finish} value={date} onChange={event=>setDate(event.target.value)}/></label>
    <div className="challenge-tabs">
     <button type="button" className="secondary-dark" disabled={pending||!progress.daily.has(date)} onClick={()=>mark('yes')}>{challenge.id==='sobriety'?'День без алкоголя':'Овощи были'}</button>
     <button type="button" className="secondary-dark" disabled={pending||!progress.daily.has(date)} onClick={()=>mark('miss')}>{challenge.id==='sobriety'?'Отметить употребление':'Отметить пропуск'}</button>
    </div>
    <button type="button" className="secondary-dark" disabled={pending||!canConfirmPast} onClick={()=>{
     const days={...attempt.days};
     for(const [day,value] of progress.daily)if(value===null&&day<today)days[day]='yes';
     onUpdate(attempt,{days});
    }}>{challenge.id==='sobriety'?'Подтвердить прошедшие дни без алкоголя':'Подтвердить овощи за прошедшие дни'}</button>
   </div>}
  </>}
  {!manual&&<div className="challenge-comparison">
   <label>План <progress value={progress.expected} max={challenge.target}/></label>
   <label>Факт <progress value={Math.min(progress.total,challenge.target)} max={challenge.target}/></label>
  </div>}
  <details><summary>Участники</summary>
   <ul className="challenge-days">
    <li><span>Твой прогресс</span><span>{numbers.format(progress.percent)}%</span></li>
    {challengeCompanions(challenge,attempt,today).slice(0,9).map(member=>
      <li key={member.name}><span>{member.name} · виртуальный участник</span><span>{member.progress}%</span></li>)}
   </ul>
  </details>
  <details><summary>История по дням</summary>
   <ul className="challenge-days">{[...progress.daily.entries()].reverse().map(([day,value])=>
    <li key={day}><span>{fmtDate(day)}</span><span>{manual?(value==='yes'?'Подтверждён':value==='miss'?'Пропуск':'Без отметки'):numbers.format(value)+' '+challenge.unit}</span></li>)}</ul>
  </details>
  {progress.status==='active'&&(confirmStop
   ?<div className="challenge-tabs"><button type="button" className="secondary-dark" onClick={()=>setConfirmStop(false)}>Отмена</button>
      <button type="button" className="secondary-dark" disabled={pending} onClick={()=>onUpdate(attempt,{stopped_on:today})}>Подтвердить выход</button></div>
   :<button type="button" className="secondary-dark" onClick={()=>setConfirmStop(true)}>Прекратить участие</button>)}
 </section>;
}
