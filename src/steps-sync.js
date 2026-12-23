// Daily Health Connect totals are already deduplicated by Android. Never add
// overlapping sources or invent a zero for a day absent from the provider.
export function stepsDateKey(date=new Date()){
  return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
}
export function stepsReadStart(now,authorization){
  const start=new Date(now);
  if(authorization?.historyAccessAuthorized)start.setFullYear(start.getFullYear()-1);
  else start.setDate(start.getDate()-29);
  start.setHours(0,0,0,0);
  return start;
}
// SDK 8.11.4's Android day bucket is a fixed 24h duration. Across a
// daylight-saving/zone transition it may straddle a local midnight, so do not
// attribute such a bucket to a calendar day. The hourly fallback can cover
// exact non-overlapping hours; an unverifiable interval is omitted.
function numericStepValue(value){return typeof value==='number'||(typeof value==='string'&&value.trim()!=='');}
function parseStepSample(sample,now,kind){
  if(sample?.startDate==null)return null;
  const time=new Date(sample?.startDate),value=Number(sample?.value);
  if(!Number.isFinite(time.getTime())||!numericStepValue(sample?.value)||!Number.isFinite(value)||value<0||value>2147483647)return null;
  const date=stepsDateKey(time),today=stepsDateKey(now);
  if(date>today||time>now)return null;
  const end=sample.endDate==null?null:new Date(sample.endDate);
  if(end){
    if(!Number.isFinite(end.getTime())||end<=time||(end>now&&date!==today))return null;
    const lastInstant=new Date(end.getTime()-1);
    if(date!==stepsDateKey(lastInstant))return null;
    if(kind==='day'){
      if(time.getHours()!==0||time.getMinutes()!==0||time.getSeconds()!==0||time.getMilliseconds()!==0)return null;
      const after=new Date(time);after.setDate(after.getDate()+1);
      if(date!==today&&end.getTime()!==after.getTime())return null;
    }
  }
  return {date,key:time.getTime(),end:end?.getTime()??null,steps:Math.round(value)};
}
export function normalizeStepSamples(samples,now=new Date()){
  const byDate=new Map(),badDays=new Set();
  for(const sample of samples||[]){
    const parsed=parseStepSample(sample,now,'day');
    if(!parsed)continue;
    if(byDate.has(parsed.date)&&byDate.get(parsed.date)!==parsed.steps)badDays.add(parsed.date);
    else byDate.set(parsed.date,parsed.steps);
  }
  return [...byDate].filter(([date])=>!badDays.has(date)).sort(([a],[b])=>a.localeCompare(b)).map(([date,steps])=>({date,steps}));
}
export function stepsFreshness(rows,now=new Date()){
  const today=stepsDateKey(now),yesterdayDate=new Date(now);
  yesterdayDate.setDate(yesterdayDate.getDate()-1);
  const yesterday=stepsDateKey(yesterdayDate);
  const present=rows.filter(validStepRow);
  const latest=present.filter(x=>x.date<=today).map(x=>x.date).sort().at(-1)||null;
  return {latest,today:present.find(x=>x.date===today)?.steps??null,stale:!latest||latest<yesterday};
}
export function stepsStatusText(status,rows,now=new Date()){
  const {latest,stale}=stepsFreshness(rows,now);
  if(status==='permission')return 'Нет разрешения читать шаги. Нажми «Обновить шаги», чтобы разрешить доступ к системному источнику.';
  if(status==='offline')return 'Сохранённые шаги доступны. Новые данные отправятся при восстановлении связи.';
  if(status==='error')return 'Не удалось обновить шаги. Сохранённая история остаётся доступной.';
  if(status==='unavailable')return 'Системный источник недоступен. Проверь Health Connect или обновление сервисов Google Play. История сохранена.';
  if(status==='web')return 'Обновление шагов выполняется в Android-приложении Forma. Браузер показывает сохранённую историю.';
  if(stale)return latest?`Свежие шаги не поступили. Последний день: ${latest}. Проверь передачу шагов из своего шагомера в Health Connect.`:'Health Connect пока не передал шаги. Проверь разрешения и передачу данных из своего шагомера.';
  const source=rows.find(row=>row.date===latest)?.source;
  if(source==='android_step_counter')return 'Шаги получены из резервного системного источника. Health Connect имеет приоритет.';
  if(source==='manual_verified')return 'Шаги подтверждены вручную. Автоматический импорт не изменяет подтверждённое значение.';
  if(source==='health_connect')return 'Шаги получены из Health Connect. Отсутствие записи за день не означает 0 шагов.';
  return 'Шаги получены. Отсутствие записи за день не означает 0 шагов.';
}


export function sumStepSamplesByDate(samples,now=new Date()){
  const buckets=new Map(),byDate=new Map(),badDays=new Set();
  for(const sample of samples||[]){
    const parsed=parseStepSample(sample,now,'hour');
    if(!parsed)continue;
    const previous=buckets.get(parsed.key);
    if(previous&&(previous.end!==parsed.end||previous.steps!==parsed.steps)){
      // Conflicting duplicate buckets cannot be reconciled by guessing.
      badDays.add(parsed.date);
      continue;
    }
    buckets.set(parsed.key,parsed);
  }
  let previous=null;
  for(const row of [...buckets.values()].sort((a,b)=>a.key-b.key)){
    if(previous?.date===row.date&&previous.end!=null&&row.key<previous.end)badDays.add(row.date);
    previous=row;
    byDate.set(row.date,(byDate.get(row.date)||0)+row.steps);
  }
  return [...byDate].filter(([date,steps])=>!badDays.has(date)&&steps<=2147483647).sort(([a],[b])=>a.localeCompare(b)).map(([date,steps])=>({date,steps}));
}

export function mergeStepRows(...groups){
  const byDate=new Map();
  for(const rows of groups){
    for(const row of rows||[]){
      if(!validStepRow(row))continue;
      const value=Number(row.steps);
      byDate.set(row.date,Math.max(Math.round(value),byDate.get(row.date)||0));
    }
  }
  return [...byDate].sort(([a],[b])=>a.localeCompare(b)).map(([date,steps])=>({date,steps}));
}

export function nextHourly55(now=new Date()){
  const next=new Date(now);
  next.setSeconds(0,0);
  if(now.getMinutes()<55)next.setMinutes(55);
  else{
    next.setHours(next.getHours()+1);
    next.setMinutes(55);
  }
  return next;
}

function validStepRow(row){
  if(typeof row?.date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(row.date)||!numericStepValue(row.steps))return false;
  const date=new Date(row.date+'T00:00:00Z');
  return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===row.date&&
    Number.isInteger(Number(row.steps))&&Number(row.steps)>=0&&Number(row.steps)<=2147483647;
}

// V2 native rows are persisted observations scoped to the current account.
// No fallback coercion of null to zero, nor trust in legacy un-timestamped
// snapshots, which cannot prove whether a count belongs to this day.
export function nativeStepRows(snapshot,now=new Date()){
  const today=stepsDateKey(now),byDate=new Map();
  for(const row of Array.isArray(snapshot?.rows)?snapshot.rows:[]){
    if(!validStepRow(row)||row.date>today)continue;
    const steps=Number(row.steps);
    byDate.set(row.date,Math.max(steps,byDate.get(row.date)??0));
  }
  return [...byDate].sort(([a],[b])=>a.localeCompare(b)).map(([date,steps])=>({date,steps,source:'android_step_counter'}));
}

export function selectStepRows(daily=[],hourly=[],sensor=[],stored=[]){
  const byDate=new Map(),previous=new Map(stored.filter(validStepRow).map(row=>[row.date,row]));
  for(const row of sensor.filter(validStepRow)){
    const old=previous.get(row.date);
    // A native estimate cannot replace an already-saved HC day; after an
    // app upgrade / partial capture it also cannot safely lower a known count.
    if(old?.source==='manual_verified'||old?.source==='health_connect'||(old&&Number(old.steps)>Number(row.steps)))continue;
    byDate.set(row.date,{date:row.date,steps:Number(row.steps),source:'android_step_counter'});
  }
  for(const row of hourly.filter(validStepRow)){
    const old=previous.get(row.date);
    // An hourly fallback can be an incomplete view of a previously saved HC
    // day. Only an authoritative daily aggregation may lower that HC total.
    if(old?.source==='manual_verified'||(old?.source==='health_connect'&&Number(old.steps)>Number(row.steps)))continue;
    byDate.set(row.date,{date:row.date,steps:Number(row.steps),source:'health_connect'});
  }
  for(const row of daily.filter(validStepRow)){
    if(previous.get(row.date)?.source==='manual_verified')continue;
    // An explicit daily result (including zero) can correct inflation from
    // either source. Missing results do not overwrite existing history.
    byDate.set(row.date,{date:row.date,steps:Number(row.steps),source:'health_connect'});
  }
  return [...byDate.values()].sort((a,b)=>a.date.localeCompare(b.date));
}

export function changedStepRows(stored=[],candidates=[]){
  const previous=new Map(stored.filter(validStepRow).map(row=>[row.date,row]));
  return candidates.filter(validStepRow).filter(row=>{
    const old=previous.get(row.date);
    return !old||Number(old.steps)!==Number(row.steps)||(old.source||'')!==(row.source||'');
  });
}
