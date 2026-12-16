import {useEffect,useRef,useState} from 'react';
import {supabase} from './supabase.js';
import {restCue,generalNotes,supersetGroup,recentResultsByExercise} from './coach-presentation.js';
import {draftKey,readDraft,writeDraft,normalizeResults,validateResults,todayMoscow,restoreCoachDraft} from './gym-drafts.js';
import {bodyweightMode,workoutVolume,failureType,formatPreviousDate} from './coach-volume.js';
import {exerciseTechnique} from './exercise-technique.js';
import GymResultFields,{GymApproachToggle} from './GymResultFields.jsx';
import {cachedCoachBundle,fetchCoachBundle} from './coach-offline.js';
export default function TrainerWorkout({userId,onClose,onSave,onSaved,onSync}){
 const [plan,setPlan]=useState(null),[data,setData]=useState(null),[loading,setLoading]=useState(true),[error,setError]=useState(''),[saving,setSaving]=useState(false),[notice,setNotice]=useState(''),[completed,setCompleted]=useState(false);
 const [intakeNeeded,setIntakeNeeded]=useState(false),[reload,setReload]=useState(0);
 const [plans,setPlans]=useState(null),[expanded,setExpanded]=useState(false);
 const [bodyWeight,setBodyWeight]=useState(''),[previousByExercise,setPreviousByExercise]=useState({});
 const current=useRef(null),busy=useRef(false),preferredPlanId=useRef(null);
 const refreshAfterSync=useRef(false);
 const repairing=useRef(false);
 const [checking,setChecking]=useState(false);
 const [recommendationsOpen,setRecommendationsOpen]=useState(false),[openComments,setOpenComments]=useState({});
 const pointer=`forma:coach-workout-current:${userId}`;
 function showPlan(row,isCompleted=false){
  const key=draftKey(userId,'coach','plan',row.id);
  const draft=readDraft(localStorage,key);
  const next=restoreCoachDraft(draft,row);
  current.current={key,data:next};
  setPlan(row);setData(next);setCompleted(isCompleted);
  setExpanded(next.baseRows.some(item=>Array.isArray(item.approaches)));
  setOpenComments({});setRecommendationsOpen(false);
  setNotice(draft&&!isCompleted?'Черновик восстановлен.':'Результаты сохраняются автоматически на этом устройстве.');
 }

 useEffect(()=>{
  let active=true;
  const apply=(bundle,fromCache=false)=>{
   if(!active||busy.current||!bundle)return;
   if(!bundle.access){
    setPlan(null);setData(null);setPlans(null);current.current=null;setIntakeNeeded(false);
    setError('Сначала открой доступ к тренеру через «Заказать тренера».');setLoading(false);return;
   }
   const latest=bundle.latest,previousPlan=bundle.previousPlan,completedIds=new Set(bundle.completedIds||[]);
   const previousDraft=previousPlan&&!completedIds.has(previousPlan.id)?previousPlan:null;
   if(previousPlan&&completedIds.has(previousPlan.id)&&readPointer()?.planId===previousPlan.id)localStorage.removeItem(pointer);
   setPlans({latest,previousDraft,completedIds});setIntakeNeeded(false);
   setBodyWeight(bundle.bodyWeight||'');setPreviousByExercise(bundle.previousByExercise||{});
   if(!latest&&!previousPlan){
    setPlan(null);setData(null);current.current=null;
    setIntakeNeeded(!fromCache&&!bundle.intake);
    setNotice(fromCache?'Новый план ещё не загружен. Подключись к интернету.':bundle.intake?.status==='review'?'Анкета получена. Тренировка требует дополнительной проверки.':bundle.intake?'Анкета получена. Следующая тренировка ещё готовится.':'');
   }else{
    const openId=current.current?.data?.planId;
    const selected=[previousDraft,latest,previousPlan].find(p=>p&&p.id===(preferredPlanId.current||openId)&&!completedIds.has(p.id));
    const next=selected??previousDraft??latest??previousPlan;
    // Do not unmount or reset a live editor when a background refresh finishes.
    if(!current.current||!openId||openId!==next.id){
     if(!current.current||!openId||completedIds.has(openId))showPlan(next,completedIds.has(next.id));
     else setCompleted(completedIds.has(openId));
    }else setCompleted(completedIds.has(openId));
    if(fromCache)setNotice('План загружен на устройство. Можно тренироваться без интернета.');
   }
   setError('');setLoading(false);
  };
  const cached=cachedCoachBundle(userId);
  if(cached?.access)apply(cached,true);
  if(navigator.onLine===false){
   if(!cached?.access){setError('План ещё не скачан. Для первой загрузки нужен интернет.');setLoading(false);}
   return()=>{active=false;};
  }
  const afterPending=refreshAfterSync.current;
  refreshAfterSync.current=false;
  fetchCoachBundle(userId,localStorage,{afterPending}).then(bundle=>apply(bundle)).catch(()=>{
   if(!active)return;
   if(!current.current&&!cached?.access)setError('Не удалось загрузить тренировку. Нужен интернет для первой загрузки.');
   else setNotice('Нет связи. Используем последнюю сохранённую тренировку.');
   setLoading(false);
  });
  return()=>{active=false;};
 },[userId,reload]);

 function refresh(){
  if(loading||busy.current)return;
  setError('');
  if(!current.current)setLoading(true);
  setReload(value=>value+1);
 }
 async function repairAndRefresh(){
  if(repairing.current||busy.current)return;
  if(navigator.onLine===false){
   setError('Для проверки назначения нужна связь с сервером.');
   return;
  }
  repairing.current=true;
  setChecking(true);
  setError('');
  try{
   await onSync?.();
   const {data:result,error:repairError}=await supabase.rpc('refresh_my_coach_plan');
   if(repairError)throw repairError;
   const bundle=await fetchCoachBundle(userId,localStorage,{afterPending:true});
   const latest=bundle.latest;
   if(latest&&latest.id!==current.current?.data?.planId&&!bundle.completedIds.includes(latest.id)){
    if(current.current&&bundle.completedIds.includes(current.current.data.planId))showPlan(latest);
   }
   refreshAfterSync.current=true;
   setReload(value=>value+1);
   if(result==='pending_review')setNotice('Новый план пока не выдан. Требуется проверка назначения.');
  }catch{
   setError('Не удалось проверить следующее назначение. Можно повторить проверку.');
  }finally{
   repairing.current=false;
   setChecking(false);
  }
 }
 useEffect(()=>{
  function onVisible(){if(document.visibilityState==='visible'&&!document.activeElement?.matches?.('input,textarea'))refresh();}
  function onGymSynced(){refreshAfterSync.current=true;setReload(value=>value+1);}
  document.addEventListener('visibilitychange',onVisible);
  window.addEventListener('online',onVisible);
  window.addEventListener('forma:gym-synced',onGymSynced);
  return ()=>{
   document.removeEventListener('visibilitychange',onVisible);
   window.removeEventListener('online',onVisible);
   window.removeEventListener('forma:gym-synced',onGymSynced);
  };
 },[loading]);

 function readPointer(){
  try{return JSON.parse(localStorage.getItem(pointer));}catch{return null;}
 }
 function switchPlan(row){
  preferredPlanId.current=row.id;
  showPlan(row);
 }
 function persist(next){
  current.current={...current.current,data:next};
  setData(next);
  try{
   writeDraft(localStorage,current.current.key,next);
   const otherDraft=plans?.previousDraft;
   if(!otherDraft||otherDraft.id===plan.id){
    localStorage.setItem(pointer,JSON.stringify({key:current.current.key,planId:plan.id}));
   }
   setNotice('Черновик сохранён. В историю попадёт после завершения тренировки.');
   setError('');
  }catch{setError('Не удалось сохранить черновик на устройстве. Не закрывай экран до завершения тренировки.');}
 }
 function update(i,field,value){
  if(busy.current)return;
  persist({...current.current.data,baseRows:current.current.data.baseRows.map((row,index)=>index===i?{...row,[field]:value}:row)});
 }
 function updateWishes(value){persist({...current.current.data,wishes:value});}

 async function finish(){
  if(busy.current||loading||completed)return;
  const snapshot=current.current.data;
  const invalid=validateResults(snapshot.baseRows);
  if(invalid){setError(invalid);return;}
  if(snapshot.baseRows.some(row=>bodyweightMode(row.exercise)!=='external'&&!(Number(String(row.bodyWeight||bodyWeight).replace(',','.'))>0))){
   setError('Укажи собственный вес для подтягиваний, брусьев и гравитрона.');return;
  }
  const wishes=String(snapshot.wishes||'').trim();
  const baseRows=normalizeResults(snapshot.baseRows.map((row,index)=>({
   ...summarizeCoachResult(row),
   ...(bodyweightMode(row.exercise)!=='external'?{bodyWeight:String(row.bodyWeight||bodyWeight).replace(',','.')}:{}),
   ...(index===0?{userWishes:wishes}:{}),
  })));
  const date=snapshot.date??todayMoscow();
  busy.current=true;setSaving(true);setError('');
  try{
   current.current={...current.current,data:{...snapshot,date}};
   writeDraft(localStorage,current.current.key,{...snapshot,date});
   await onSave({draftId:snapshot.id,trainerPlanId:plan.id,type:'gym',date,gymGroup:'custom',title:plan.title,baseRows,extraRows:[],coachFeedback:wishes});
   localStorage.removeItem(current.current.key);
   if(readPointer()?.planId===plan.id)localStorage.removeItem(pointer);
   setPlans(state=>({
    ...state,
    previousDraft:state.previousDraft?.id===plan.id?null:state.previousDraft,
    completedIds:new Set([...state.completedIds,plan.id]),
   }));
   setCompleted(true);setNotice('Тренировка сохранена на устройстве.');onSaved?.();
  }catch(error){setError(error.message||'Не удалось сохранить. Черновик остаётся на устройстве.');}
  finally{busy.current=false;setSaving(false);}
 }
 const latest=plans?.latest;
 const previous=plans?.previousDraft;
 const newPlan=latest&&latest.id!==plan?.id&&!plans.completedIds.has(latest.id)?latest:null;
 const oldDraft=previous&&previous.id!==plan?.id?previous:null;
 const locked=saving||(!plan&&loading);
 const volume=data?workoutVolume(data.baseRows.map(row=>({...row,bodyWeight:row.bodyWeight||bodyWeight}))):null;
 return <main className="sub-screen coach-workout-screen" aria-labelledby="coach-workout-title">
  <div className="screen-back-row coach-screen-header"><button className="back-button" aria-label="Назад" onClick={onClose}>‹</button><strong id="coach-workout-title">Тренировка от тренера</strong></div>
  <div className="coach-plan-actions">
   {newPlan&&<button type="button" className="gradient-button" disabled={locked} onClick={()=>switchPlan(newPlan)}>
    Открыть новый план <small>{newPlan.title}</small>
   </button>}
   {oldDraft&&<button type="button" className="secondary-dark" disabled={locked} onClick={()=>switchPlan(oldDraft)}>Вернуться к черновику</button>}
   <button type="button" className="secondary-dark" disabled={locked||checking} onClick={repairAndRefresh}>{loading||checking?'Проверяем планы…':'Обновить планы'}</button>
  </div>
  {loading&&!plan&&<p>Загружаем тренировку…</p>}{error&&<p className="error-line" role="alert">{error}</p>}
  {plan&&data&&<>
   {plan.notes&&<><button className="coach-recommendations-toggle" aria-expanded={recommendationsOpen} aria-controls="coach-general-notes" onClick={()=>setRecommendationsOpen(v=>!v)}>Общие рекомендации от тренера<span>{recommendationsOpen?'⌃':'⌄'}</span></button>{recommendationsOpen&&<div id="coach-general-notes" className="coach-general-notes">{generalNotes(plan.notes)}</div>}</>}
   <div className="coach-workout-heading"><h2>{plan.title}</h2>{completed&&<p className="success-line">Тренировка уже сохранена.</p>}</div>
   <div className="coach-volume-summary" aria-live="polite">
     <span>Тоннаж тренировки:</span>
     <strong>{volume==null?'Укажи собственный вес':Math.round(volume).toLocaleString('ru-RU')+' кг'}</strong>
   </div>
   <p className="coach-saving-hint" role="status">{notice}</p>
   {!completed&&<GymApproachToggle expanded={expanded} onChange={setExpanded} disabled={locked}/>}
   {data.baseRows.map((r,i)=>{const superset=supersetGroup(data.baseRows,i),history=previousByExercise[String(r.exercise||'').trim().toLowerCase()]||[];return <article className={`coach-exercise-card coach-exercise-compact${superset?' coach-superset':''}${superset&&!superset.last?' coach-superset-continues':''}${superset&&!superset.first?' coach-superset-continued':''}`} key={i}>
    <header><span>{i+1}</span><h3>{r.exercise}</h3></header>
    {superset&&<p className="coach-superset-badge">Суперсет {superset.label} · {superset.position}/{superset.size}</p>}
    <p className="coach-target">{r.targetSets} × {r.targetReps} · {r.targetWeight==null?'вес подобрать':`${r.targetWeight} кг${r.weightBasis==='per_hand'?' на руку':''}`}{r.targetRir?' · запас '+r.targetRir:''}</p>
    {history.length>0&&<div className="coach-last-results"><span>{history.length===1?'Прошлая:':'Прошлые:'}</span><div>{history.map((p,n)=><p className="coach-last-result" key={n}>{formatPreviousDate(p.date)} · {p.sets} × {p.reps} · {p.weight!==''?p.weight+' кг':'разные веса'}</p>)}</div></div>}
    {failureType(r,plan)&&<details className="coach-failure-compact" style={{fontSize:12,margin:'5px 0',padding:'5px 8px',borderRadius:8,background:'#fee2e2',color:'#991b1b'}}><summary style={{cursor:'pointer',display:'flex',justifyContent:'space-between'}}><strong>{failureType(r,plan)==='technical'?'Технический отказ':'Полный отказ'}</strong><span>Подробнее ⌄</span></summary><p style={{margin:'8px 0 0'}}>{failureType(r,plan)==='technical'?'Заверши подход, когда следующее повторение уже нельзя выполнить с правильной техникой. Сохраняй контроль веса и траектории.':'Работай до невозможности выполнить следующее повторение самостоятельно. Предельное усилие не означает потерю контроля: заранее обеспечь безопасное завершение подхода, особенно без страхующего.'}</p></details>}
    <div className="coach-card-info">
     {superset&&!superset.last?<small className="coach-superset-rest">Без отдыха → упражнение {superset.nextNumber}</small>:restCue(r)&&<small>{restCue(r)}</small>}
     <details className="coach-technique-details"><summary>Техника и нюансы</summary>
      <p><strong>Что за упражнение:</strong> {exerciseTechnique(r.exercise).what}</p><p><strong>Как выполнять:</strong> {exerciseTechnique(r.exercise).how}</p><p><strong>Нюансы:</strong> {exerciseTechnique(r.exercise).tips}</p>
      {r.coachNote&&<p><strong>Указания тренера:</strong> {r.coachNote}</p>}
     </details>
    </div>
    {!completed&&<>
     <GymResultFields row={r} expanded={expanded} onExpand={()=>setExpanded(true)} disabled={locked} coach
      onChange={(field,value)=>update(i,field,value)}/>
     <button className={`exercise-note-button coach-comment-button ${r.comment?'has-note':''}`} type="button"
      aria-label={`${r.exercise}: комментарий`} aria-expanded={!!openComments[i]} disabled={locked}
      onClick={()=>setOpenComments(v=>({...v,[i]:!v[i]}))}>▤</button>
     {bodyweightMode(r.exercise)!=='external'&&<label className="coach-body-weight" style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:8,fontSize:12,marginTop:6}}><span>Собственный вес, кг</span><input type="number" inputMode="decimal" min="1" max="500" step="0.1" style={{width:88,padding:7,borderRadius:8}} value={r.bodyWeight??bodyWeight} disabled={locked} onChange={e=>update(i,'bodyWeight',e.target.value)}/></label>}
     {openComments[i]&&<div className="coach-comment-editor"><textarea aria-label={`${r.exercise}: текст комментария`} value={r.comment||''} disabled={locked} onChange={e=>update(i,'comment',e.target.value)} placeholder="Комментарий, если есть что отметить"/><button type="button" onClick={()=>setOpenComments(v=>({...v,[i]:false}))}>Готово</button></div>}
    </>}
   </article>;})}
   {!completed&&<section className="coach-wishes-box" style={{display:"grid",gap:8,margin:"16px 0",padding:14,border:"1px solid #cfd9dd",borderRadius:14}}><label htmlFor="coach-wishes-input">Пожелания к следующей тренировке</label><textarea id="coach-wishes-input" className="coach-wishes-input" style={{width:"100%",minHeight:90,boxSizing:"border-box",padding:10,borderRadius:10,fontSize:15,resize:"vertical"}} aria-label="Пожелания к следующей тренировке" value={data.wishes||''} disabled={locked} onChange={e=>updateWishes(e.target.value)} placeholder="Какие упражнения не понравились? Что хочется заменить или на какие мышцы сделать акцент?" maxLength={1500}/><small>Сохранится вместе с результатами. При отсутствии тревожных симптомов следующий план будет подготовлен автоматически; важные ограничения потребуют дополнительной проверки.</small></section>}
   {!completed&&<div className="coach-save-footer"><button className="gradient-button" disabled={locked} onClick={finish}>{saving?'Сохраняем…':'Сохранить тренировку'}</button></div>}
  </>}
  {!plan&&!loading&&intakeNeeded&&<CoachIntake userId={userId} onReady={()=>{setIntakeNeeded(false);refresh();}}/>}
  {!plan&&!loading&&!!notice&&<p role="status">{notice}</p>}
 </main>;
}


// Keep legacy fields accurate for history and the current server progression algorithm.
function summarizeCoachResult(row){
 if(!row.approaches?.length)return row;
 const reps=row.approaches.map(set=>Number(String(set.reps).replace(',','.')));
 const weights=new Set(row.approaches.map(set=>Number(String(set.weight).replace(',','.'))));
 const average=reps.reduce((sum,value)=>sum+value,0)/reps.length;
 return {...row,reps:String(Number(average.toFixed(2))),weight:weights.size===1?String([...weights][0]):''};
}

function CoachIntake({userId,onReady}){
 const [age,setAge]=useState(''),[sex,setSex]=useState('unspecified'),[experience,setExperience]=useState('some');
 const [goal,setGoal]=useState('hypertrophy'),[frequency,setFrequency]=useState('3');
 const [limitations,setLimitations]=useState(''),[preferences,setPreferences]=useState('');
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 async function submit(e){
  e.preventDefault();
  const years=Number(age);
  if(!Number.isInteger(years)||years<18||years>100){setError('Укажи возраст от 18 лет.');return;}
  if(!limitations){setError('Отметь ограничения по здоровью.');return;}
  setBusy(true);setError('');
  try{
   const {error:dbError}=await supabase.from('coach_intakes').insert({
    user_id:userId,age_years:years,sex,experience,goal,sessions_per_week:Number(frequency),
    limitations,preferences:preferences.trim().slice(0,1200),
   });
   if(dbError)throw dbError;
   onReady();
  }catch(err){setError(err.code==='23505'?'Анкета уже отправлена. Открой тренировку ещё раз.':err.message||'Не получилось отправить анкету.');}
  finally{setBusy(false);}
 }
 return <form className="coach-intake-form" aria-label="Первичная анкета тренеру" onSubmit={submit} style={{display:'grid',gap:14,padding:'14px 0'}}>
  <h2 style={{margin:0}}>Анкета перед первой тренировкой</h2>
  <p className="soft-text">Один раз ответь на несколько вопросов. После отправки Forma подготовит стартовый план без угаданных рабочих весов.</p>
  <label>Возраст <input type="number" min="18" max="100" required value={age} onChange={e=>setAge(e.target.value)} placeholder="Возраст, лет"/></label>
  <label>Пол <select value={sex} onChange={e=>setSex(e.target.value)}><option value="unspecified">Не указывать</option><option value="female">Женский</option><option value="male">Мужской</option></select></label>
  <label>Опыт <select value={experience} onChange={e=>setExperience(e.target.value)}><option value="beginner">Начинающий</option><option value="some">Занимался раньше, был перерыв</option><option value="experienced">Опытный, тренируюсь регулярно</option></select></label>
  <label>Главная цель <select value={goal} onChange={e=>setGoal(e.target.value)}><option value="hypertrophy">Рост мышц</option><option value="glutes">Ягодицы и ноги</option><option value="strength">Сила</option><option value="fat_loss">Снижение жира с сохранением мышц</option><option value="fitness">Общая физическая форма</option></select></label>
  <label>Тренировок в неделю <select value={frequency} onChange={e=>setFrequency(e.target.value)}><option value="1">1</option><option value="2">2</option><option value="3">3</option><option value="4">4</option><option value="5">5</option><option value="6">6</option></select></label>
  <fieldset style={{border:"1px solid #aab5bd",borderRadius:12,padding:12}}>
    <legend>Есть травмы, боли или медицинские ограничения?</legend>
    <label style={{display:"block"}}><input type="radio" name="coach-health" checked={limitations==='none'} onChange={()=>setLimitations('none')}/> Нет</label>
    <label style={{display:"block",marginTop:8}}><input type="radio" name="coach-health" checked={limitations==='needs_review'} onChange={()=>setLimitations('needs_review')}/> Да, нужна адаптация плана</label>
    {limitations==='needs_review'&&<p className="soft-text">Анкета сохранится, а план будет ожидать проверки специалистом. Не тренируйся через боль.</p>}
  </fieldset>
  <label>Пожелания (необязательно)<textarea rows={3} maxLength={1200} value={preferences} onChange={e=>setPreferences(e.target.value)} placeholder="Какие мышцы в приоритете, какие упражнения нравятся или не подходят"/></label>
  {error&&<p role="alert" className="error-line">{error}</p>}
  <button type="submit" className="gradient-button" disabled={busy}>{busy?'Отправляем…':'Отправить и подготовить тренировку'}</button>
 </form>;
}
