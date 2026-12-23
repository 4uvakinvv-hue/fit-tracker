import {useEffect,useRef,useState} from 'react';
import {supabase} from './supabase.js';
import {shiftDay} from './challenge-progress.js';

const baselineFields='measured_on,weight_kg,source';

export function useForma100(userId){
 const [state,setState]=useState(null);
 async function reload(active=()=>true){
  if(!userId||navigator.onLine===false)return;
  const {data,error}=await supabase.from('forma100_baselines').select(baselineFields).eq('user_id',userId).maybeSingle();
  if(active())setState({userId,baseline:data,error});
 }
 useEffect(()=>{
  let active=true,busy=false;
  const refresh=async()=>{if(busy||navigator.onLine===false)return;busy=true;
    try{await reload(()=>active);}catch{if(active)setState(prev=>prev?.userId===userId?{...prev,error:true}:{userId,error:true});}
    finally{busy=false;}
  };
  if(navigator.onLine===false)setState(prev=>prev?.userId===userId?prev:{userId,error:true});
  void refresh();window.addEventListener('online',refresh);
  return ()=>{active=false;window.removeEventListener('online',refresh);};
 },[userId]);
 async function join(weight){
  const {error}=await supabase.from('forma100_baselines').insert({weight_kg:weight});
  if(error&&error.code!=='23505')throw error;
  await reload();
 }
 const current=state?.userId===userId?state:null;
 return {baseline:current?.baseline??null,loading:!!userId&&!current,error:current?.error,reload,join};
}

export function Forma100Join({onJoin}){
 const [pending,setPending]=useState(false);
 const [error,setError]=useState(false);
 async function submit(event){
  event.preventDefault();
  if(pending)return;
  const weight=Number(new FormData(event.currentTarget).get('weight'));
  if(!Number.isFinite(weight)||weight<=0||weight>500)return;
  setPending(true);setError(false);
  try{await onJoin(weight);}catch{setError(true);}
  finally{setPending(false);}
 }
 return <form className="challenge-controls" onSubmit={submit}>
  <p>Перед началом укажи стартовый вес. Первый этап программы длится 14 дней.</p>
  <label>Стартовый вес, кг<input name="weight" type="number" step="0.01" min="0.01" max="500" required/></label>
  {error&&<p role="alert">Не удалось вступить. Проверь соединение и повтори.</p>}
  <button type="submit" className="gradient-button" disabled={pending}>{pending?'Подключаем…':'Вступить в FORMA 100%'}</button>
 </form>;
}

export default function Forma100({userId,baseline,name,today,onBack}){
 const frame=useRef(null);
 const [channel]=useState(()=>crypto.randomUUID());
 useEffect(()=>{
  let active=true;
  async function load(){
   const [program,activity,steps,report,fatsecret]=await Promise.all([
    supabase.rpc('forma100_state'),
    supabase.from('sessions').select('date,type,confirmed').eq('user_id',userId).eq('confirmed',true).gte('date',shiftDay(today,-13)).lte('date',today),
    supabase.from('daily_steps').select('date,steps,updated_at').eq('user_id',userId).gte('date',shiftDay(today,-13)).lte('date',today),
    supabase.from('forma100_daily_reports').select('report_day,program_day,participants,curator_text,curator_source,input_status,generated_at,ai_at').eq('user_id',userId).lt('report_day',today).lte('program_day',98).order('report_day',{ascending:false}).limit(98),
    supabase.functions.invoke('fatsecret',{body:{action:'status'}}),
   ]);
   if(program.error)throw program.error;
   return {connected:true,userId,name,baseline,program:program.data,steps:steps.data,sessions:activity.data,
    reports:report.data,reportsUnavailable:!!report.error,days:fatsecret.data?.snapshot?.days??[],
    fatsecretConnected:!!fatsecret.data?.connected,lastSyncedAt:fatsecret.data?.lastSyncedAt};
  }
  async function handle(event){
   const {action,input,forma100}=event.data??{};
   if(event.origin!=='null'||event.source!==frame.current?.contentWindow||forma100!==channel)return;
   if(!['read','write','meals'].includes(action))return;
   let result;
   try{
    if(action==='read')result=await load();
    if(action==='write'){
     const {p_action,p_input}=input??{};
     if(!['habit','settings','message','target'].includes(p_action))return;
     const {error}=await supabase.rpc('forma100_write',{p_action,p_input});
     if(error)throw error;
     const program=await supabase.rpc('forma100_state');
     result={program:program.data};
    }
    if(action==='meals'){
     const {data,error}=await supabase.functions.invoke('forma100-diary',{body:{date:input}});
     if(error)throw error;
     result=data;
    }
   }catch{
    result={error:'Не удалось получить или сохранить данные. Повтори попытку.'};
   }
   if(active&&event.source===frame.current?.contentWindow)event.source.postMessage({forma100:channel,action,result},'*');
  }
  window.addEventListener('message',handle);
  return ()=>{active=false;window.removeEventListener('message',handle);};
 },[userId,baseline,name,today,channel]);
 const src=import.meta.env.BASE_URL+'forma100/index.html?'+new URLSearchParams({channel,origin:location.origin});
 return <main className="forma100-screen">
  <button type="button" className="back-button" aria-label="Назад" onClick={onBack}>‹</button>
  <iframe ref={frame} title="FORMA 100% — Сегодня" src={src} sandbox="allow-scripts allow-modals allow-forms" />
 </main>;
}
