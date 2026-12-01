export const forma100Days = 98;
const dayMs = 86400000;

export const challengeCatalog = [
 {id:'gym', title:'Железный год', target:150, duration:365, unit:'тренировок'},
 {id:'steps', title:'Миллион шагов', target:1000000, duration:100, unit:'шагов'},
 {id:'bike', title:'Веломарафон', target:1000, duration:180, unit:'км'},
 {id:'sobriety', title:'90 дней трезвости', target:90, duration:90, unit:'дней'},
 {id:'vegetables', title:'Зелёная привычка', target:30, duration:30, unit:'дней'},
];

export function shiftDay(day, offset){
 return new Date(Date.parse(day)+offset*dayMs).toISOString().slice(0,10);
}

export function daysBetween(start, end){
 return Math.round((Date.parse(end)-Date.parse(start))/dayMs);
}

export function challengeProgress(challenge, attempt, today, sessions, steps){
 const elapsed=Math.max(0,daysBetween(attempt.start_on,today)+1);
 const manual=challenge.id==='sobriety'||challenge.id==='vegetables';
 const end=attempt.stopped_on && attempt.stopped_on<today ? attempt.stopped_on : today;
 const dates=Object.entries(attempt.days??{}).filter(([date])=>date>=attempt.start_on&&date<=end).sort();
 const lapses=challenge.id==='sobriety' ? dates.filter(([,status])=>status==='miss').map(([date])=>date) : [];
 let duration=challenge.duration, failure=null, total=0, series=0, longest=0;
 for(const [index,date] of lapses.entries()){
  if(date>shiftDay(attempt.start_on,duration-1))break;
  if(attempt.mode==='strict'||(index>=2&&daysBetween(lapses[index-2],date)<30)){failure=date;break;}
  duration+=7;
 }
 const finish=shiftDay(attempt.start_on,duration-1);
 const through=[end,finish,failure].filter(Boolean).sort()[0];
 const daily=new Map();
 if(manual){
  for(let date=attempt.start_on;date<=through;date=shiftDay(date,1)){
   const status=attempt.days?.[date];
   daily.set(date,status??null);
   if(status==='yes'){total++;series++;longest=Math.max(longest,series);}
   else series=0;
  }
 }else{
  const source=challenge.id==='steps'
   ? steps.map(entry=>({key:entry.date,date:entry.date,amount:Number(entry.steps)}))
   : sessions.filter(entry=>entry.confirmed!==false&&entry.type===challenge.id)
     .map(entry=>({key:entry.id,date:entry.date,amount:challenge.id==='bike'?Number(entry.distance):1}));
  const unique=new Set();
  for(const item of source){
   if(!item.key||unique.has(item.key)||item.date<attempt.start_on||item.date>through||!Number.isFinite(item.amount))continue;
   unique.add(item.key);
   daily.set(item.date,(daily.get(item.date)??0)+Math.max(0,item.amount));
  }
  total=[...daily.values()].reduce((sum,amount)=>sum+amount,0);
 }
 const confirmed=[...daily.values()].filter(status=>status==='yes'||status==='miss').length;
 const passed=manual
  ? today>=finish&&confirmed===duration&&(challenge.id==='sobriety'?total>=challenge.target:total===duration)
  : total>=challenge.target;
 const status=attempt.stopped_on?'stopped':failure?'failed':passed?'complete'
  :today>finish&&(!manual||confirmed===duration)?'failed':'active';
 const completedDays=Math.min(duration,Math.max(0,daysBetween(attempt.start_on,end)));
 const expected=challenge.target*completedDays/duration;
 const remaining=Math.max(0,duration-completedDays);
 return {total,status,duration,finish,day:Math.min(duration,elapsed),expected,remaining,series,longest,daily,
  pace:remaining?Math.max(0,challenge.target-total)/remaining:null,
  lapses:lapses.filter(date=>date<=through).length,
  extension:duration-challenge.duration, lapseWindow:lapses.filter(date=>date<=through&&daysBetween(date,end)<30).length,
  missing:manual?[...daily.values()].filter(status=>status===null).length:0,
  percent:Math.min(100,total/challenge.target*100)};
}

export function favoriteActivities(userId,storage){
 if(!userId)return [];
 try{
  const value=JSON.parse(storage.getItem('forma:favorites:'+userId));
  return Array.isArray(value)?value:['gym'];
 }catch{return ['gym'];}
}

export function forma100Day(start,today){
 return Math.max(0,daysBetween(start,today)+1);
}


const virtualNames=['Алексей','Игорь','Максим','Лена','Илья','Марина','Роман','Ника','Денис','Веста'];

export function challengeCompanions(challenge,attempt,today){
 const days=Math.max(0,Math.min(challenge.duration,daysBetween(attempt.start_on,today)+1));
 return virtualNames.map((name,index)=>{
  let completed=0;
  for(let offset=0;offset<days;offset++){
   const date=shiftDay(attempt.start_on,offset);
   const variation=Math.abs(Math.sin((Date.parse(date)/dayMs+1)*(index+2)*7.13));
   if(variation<0.92-index/19)completed+=0.7+variation/2;
  }
  return {name,progress:Math.min(100,Math.round(completed/challenge.duration*100))};
 });
}
