import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {build} from 'esbuild';
import {mkdir,rm} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const dom=new JSDOM('<div id="root"></div>',{url:'http://localhost/'});
for(const key of ['window','document','localStorage','HTMLElement','HTMLInputElement','Event','MouseEvent'])globalThis[key]=dom.window[key];
Object.defineProperty(globalThis,'navigator',{value:dom.window.navigator,configurable:true});
globalThis.IS_REACT_ACT_ENVIRONMENT=true;
globalThis.BroadcastChannel=undefined;
const React=await import('react'),{createRoot}=await import('react-dom/client');
await mkdir('.gym-test-build',{recursive:true});
await build({entryPoints:['src/GymTraining.jsx','src/TrainerWorkout.jsx'],outdir:'.gym-test-build',bundle:true,format:'esm',platform:'node',jsx:'automatic',external:['react','react-dom','@supabase/supabase-js'],plugins:[{name:'shared-supabase',setup(b){b.onResolve({filter:/supabase\.js$/},()=>({path:process.cwd()+'/src/supabase.js',external:true}));}}],outExtension:{'.js':'.mjs'}});
const {default:Gym}=await import(pathToFileURL(process.cwd()+'/.gym-test-build/GymTraining.mjs'));
const {default:Coach}=await import(pathToFileURL(process.cwd()+'/.gym-test-build/TrainerWorkout.mjs'));
const {supabase}=await import('../src/supabase.js');
const click=async el=>React.act(async()=>el.dispatchEvent(new MouseEvent('click',{bubbles:true})));
async function input(el,value){await React.act(async()=>{const proto=el.tagName==='TEXTAREA'?dom.window.HTMLTextAreaElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(el,value);el.dispatchEvent(new Event('input',{bubbles:true}));});}
const button=text=>[...document.querySelectorAll('button')].find(x=>x.textContent.includes(text));
let root;
const props={userId:'test-user',dateKey:'2026-10-12',setDateKey(){},sessions:[],gymTemplates:{chest:{baseRows:[{exercise:'Жим штанги лёжа',sets:'3',reps:'10',weight:'50'}]}},onSaveTemplate:async()=>{},onBack(){},onHistory(){},onSave:async()=>{},onTrainerRequest(){},onTrainerWorkout(){}};
async function mount(p=props){root=createRoot(document.getElementById('root'));await React.act(async()=>root.render(React.createElement(Gym,p)));}
async function unmount(){await React.act(async()=>root.unmount());}
test('manual draft survives unmount, reload and external template refresh',async()=>{
 localStorage.clear();await mount();const field=()=>document.querySelector('input[aria-label="Жим штанги лёжа: вес"]');await input(field(),'62,5');assert.equal(field().value,'62,5');
 await React.act(async()=>root.render(React.createElement(Gym,{...props,gymTemplates:{chest:{baseRows:[{exercise:'Жим штанги лёжа',weight:'100'}]}}})));assert.equal(field().value,'62,5');
 await unmount();await mount();assert.equal(field().value,'62,5');
 await click(button('Тренировка 2'));await click(button('Тренировка 1'));assert.equal(field().value,'62,5');
 await click(document.querySelector('.exercise-select-button'));await input(document.querySelector('.exercise-search'),'жим гантелей');assert.ok([...document.querySelectorAll('.exercise-picker-list button')].some(b=>b.textContent.includes('отрицательным')));await click(button('отрицательным'));assert.ok(document.querySelector('.exercise-select-button').textContent.includes('отрицательным'));
 await unmount();await mount();assert.ok(document.querySelector('.exercise-select-button').textContent.includes('отрицательным'));await unmount();
});
test('save retains failed drafts and prevents simultaneous double completion',async()=>{
 localStorage.clear();let attempts=0,resolve;const p={...props,onSave:async()=>{attempts++;await new Promise(r=>{resolve=r})}};await mount(p);await input(document.querySelector('input[aria-label="Жим штанги лёжа: вес"]'),'61');
 await click(button('Сохранить тренировку'));await click(button('Сохраняем'));assert.equal(attempts,1);assert.ok([...Array(localStorage.length)].map((_,i)=>localStorage.key(i)).some(k=>k.includes('gym-draft')));
 await React.act(async()=>resolve());assert.equal([...Array(localStorage.length)].map((_,i)=>localStorage.key(i)).filter(k=>k.includes('gym-draft')).length,0);await unmount();
 await mount({...props,onSave:async()=>{throw Error('offline')}});await input(document.querySelector('input[aria-label="Жим штанги лёжа: вес"]'),'63');await click(button('Сохранить тренировку'));assert.ok(document.querySelector('[role="alert"]').textContent.includes('offline'));await unmount();await mount();assert.equal(document.querySelector('input[aria-label="Жим штанги лёжа: вес"]').value,'63');await unmount();
});
test('manual nine-movement eight-block template renders, restores and saves every row',async()=>{
 localStorage.clear();
 const rows=Array.from({length:9},(_,index)=>({exercise:`Movement ${index+1}`,sets:'3',reps:'10',weight:'10',comment:''}));
 rows[6].superset='A';
 rows[7].superset='A';
 let saved;
 const template={baseRows:rows.slice(0,3),extraRows:rows.slice(3)};
 const customProps={...props,gymTemplates:{chest:template},onSave:async payload=>{saved=payload;}};
 await mount(customProps);
 assert.equal(document.querySelectorAll('.exercise-row-wrap').length,9);
 assert.equal(document.querySelectorAll('.coach-superset-badge').length,2);
 assert.equal(document.querySelector('.forma-legacy-overflow'),null);
 await input(document.querySelector('input[aria-label="Movement 9: вес"]'),'12,5');
 await unmount();
 await mount(customProps);
 assert.equal(document.querySelector('input[aria-label="Movement 9: вес"]').value,'12,5');
 await click(button('Сохранить тренировку'));
 assert.equal(saved.baseRows.length+saved.extraRows.length,9);
 assert.equal(saved.extraRows[5].weight,'12.5');
 assert.equal(saved.extraRows[3].superset,'A');
 assert.equal(saved.extraRows[4].superset,'A');
 await unmount();
});
test('manual nine unrelated movements remain editable and cannot bypass the block limit',async()=>{
 localStorage.clear();
 const rows=Array.from({length:9},(_,index)=>({exercise:`Single ${index+1}`,sets:'3',reps:'10',weight:'10'}));
 let saves=0;
 await mount({...props,gymTemplates:{chest:{baseRows:rows.slice(0,3),extraRows:rows.slice(3)}},onSave:async()=>{saves++;}});
 assert.ok(document.querySelector('.forma-legacy-overflow'));
 await click(button('Сохранить тренировку'));
 assert.equal(saves,0);
 assert.ok(document.querySelector('[role="alert"]').textContent.includes('8 блоков'));
 await unmount();
});
// Supabase is bundled as a separate client in Coach; intercept its browser transport instead of asserting an invented live session.
test('coach screen prefills suggestions, collapses notes and preserves edited results',async()=>{
 localStorage.clear();
 const plan={id:'00000000-0000-4000-8000-000000000001',title:'Тренировка',notes:'Разминка и общее правило восстановления',exercises:[{exercise:'Тяга с упором',sets:2,reps:'10–12',weight:25,comment:'Опора грудью'}]};
 const original=globalThis.fetch;
 globalThis.fetch=async(url,opts)=>{const u=String(url);if(u.includes('/functions/v1/trainer-access'))return Response.json({active:true});if(u.includes('coach_workout_plans'))return Response.json(plan);if(u.includes('/sessions'))return Response.json([]);return Response.json({});};
 root=createRoot(document.getElementById('root'));await React.act(async()=>{root.render(React.createElement(Coach,{userId:'test-user',onClose(){},onSave:async()=>{}}));await new Promise(r=>setTimeout(r,100));});
 const field=()=>document.querySelector('input[aria-label="Тяга с упором: Вес, кг"]');assert.ok(field(),document.body.textContent);assert.equal(field().value,'25');assert.equal(document.querySelector('input[aria-label="Тяга с упором: Подходы"]').value,'2');assert.equal(document.querySelector('input[aria-label="Тяга с упором: Повторения, ср."]').value,'10');assert.ok(document.querySelector('main.coach-workout-screen'));assert.equal(document.querySelector('.modal-backdrop'),null);assert.equal(document.querySelector('#coach-general-notes'),null);assert.ok(document.querySelector('textarea.coach-wishes-input'));assert.equal(document.querySelector('.coach-comment-editor'),null);assert.equal(document.querySelector('.coach-rir-fields'),null);
 const heading=document.querySelector('.coach-workout-heading'),summary=document.querySelector('.coach-volume-summary'),firstExercise=document.querySelector('.coach-exercise-card');
 assert.equal(document.querySelector('input[type="date"]'),null);assert.ok(summary.textContent.includes('Тоннаж тренировки:'));assert.ok(summary.textContent.includes('500 кг'));assert.ok(heading.compareDocumentPosition(summary)&dom.window.Node.DOCUMENT_POSITION_FOLLOWING);assert.ok(summary.compareDocumentPosition(firstExercise)&dom.window.Node.DOCUMENT_POSITION_FOLLOWING);
 await click(button('Общие рекомендации'));assert.ok(document.querySelector('#coach-general-notes').textContent.includes('Разминка'));await click(document.querySelector('button[aria-label="Тяга с упором: комментарий"]'));assert.ok(document.querySelector('textarea'));await input(field(),'23,5');assert.ok(summary.textContent.includes('470 кг'));await input(document.querySelector('textarea.coach-wishes-input'),'Больше внимания ягодицам');await unmount();
 root=createRoot(document.getElementById('root'));await React.act(async()=>{root.render(React.createElement(Coach,{userId:'test-user',onClose(){},onSave:async()=>{}}));await new Promise(r=>setTimeout(r,100));});assert.equal(field().value,'23,5');assert.equal(document.querySelector('textarea.coach-wishes-input').value,'Больше внимания ягодицам');await unmount();globalThis.fetch=original;
});
test('coach completion assigns the current Moscow date without a user date field',async()=>{
 localStorage.clear();let saved;
 const plan={id:'00000000-0000-4000-8000-000000000002',title:'Сегодняшняя тренировка',exercises:[{exercise:'Жим лёжа',sets:2,reps:8,weight:40}]};
 const original=globalThis.fetch;
 globalThis.fetch=async(url)=>{const u=String(url);if(u.includes('/functions/v1/trainer-access'))return Response.json({active:true});if(u.includes('coach_workout_plans'))return Response.json(plan);if(u.includes('/sessions'))return Response.json([]);return Response.json({});};
 root=createRoot(document.getElementById('root'));await React.act(async()=>{root.render(React.createElement(Coach,{userId:'date-user',onClose(){},onSave:async payload=>{saved=payload;}}));await new Promise(r=>setTimeout(r,100));});
 assert.equal(document.querySelector('input[type="date"]'),null);await click(button('Сохранить тренировку'));
 const expected=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 assert.equal(saved.date,expected);await unmount();globalThis.fetch=original;
});
test('coach cards show three latest results and superset badges',async()=>{
 localStorage.clear();
 const plan={id:'00000000-0000-4000-8000-000000000003',title:'Грудь',exercises:[
  {exercise:'Жим штанги лёжа',sets:3,reps:'8–10',weight:80,comment:'Отдых 3 минуты.'},
  {exercise:'Разгибание рук стоя на верхнем блоке',sets:3,reps:'10–12',weight:30,superset:'A',comment:'Отдых 2 минуты.'},
  {exercise:'Махи гантелями в стороны стоя',sets:3,reps:'12–15',weight:10,weightBasis:'per_hand',superset:'A',comment:'Отдых 90 секунд после пары.'}]};
 const history=[
  {date:'2026-11-02',base_rows:[{exercise:'Махи гантелями в стороны стоя',sets:'3',reps:'12',weight:'12'}]},
  {date:'2026-10-30',base_rows:[{exercise:'Жим штанги лёжа',sets:'3',reps:'7',weight:'90'},{exercise:'Махи гантелями в стороны стоя',sets:'4',reps:'12',weight:'12'}]},
  {date:'2026-10-26',base_rows:[{exercise:'Махи гантелями в стороны стоя',sets:'4',reps:'16',weight:'10'}]},
  {date:'2026-10-21',base_rows:[{exercise:'Жим штанги лёжа',sets:'3',reps:'8',weight:'80'},{exercise:'Махи гантелями в стороны стоя',sets:'3',reps:'15',weight:'9'}]}];
 const original=globalThis.fetch;
 globalThis.fetch=async(url)=>{const u=String(url);if(u.includes('/functions/v1/trainer-access'))return Response.json({active:true});if(u.includes('coach_workout_plans'))return Response.json(plan);if(u.includes('/sessions')&&u.includes('base_rows'))return Response.json(history);if(u.includes('/sessions'))return Response.json([]);return Response.json({});};
 root=createRoot(document.getElementById('root'));await React.act(async()=>{root.render(React.createElement(Coach,{userId:'history-user',onClose(){},onSave:async()=>{}}));await new Promise(r=>setTimeout(r,100));});
 const cards=[...document.querySelectorAll('.coach-exercise-card')];assert.equal(cards.length,3,document.body.textContent);
 const lines=card=>[...card.querySelectorAll('.coach-last-result')].map(x=>x.textContent);
 assert.ok(cards[0].querySelector('.coach-last-results').textContent.startsWith('Прошлые:'));
 assert.deepEqual(lines(cards[0]).map(x=>x.slice(0,5)),['30.10','21.10']);
 assert.deepEqual(lines(cards[2]).map(x=>x.slice(0,5)),['02.11','30.10','26.10'],'only the three newest, newest first');
 assert.ok(lines(cards[2])[0].includes('3 × 12 · 12 кг'));
 assert.equal(cards[1].querySelector('.coach-last-results'),null);
 assert.equal(cards[0].querySelector('.coach-superset-badge'),null);
 assert.equal(cards[1].querySelector('.coach-superset-badge').textContent,'Суперсет A · 1/2');
 assert.equal(cards[2].querySelector('.coach-superset-badge').textContent,'Суперсет A · 2/2');
 assert.equal(cards[1].querySelector('.coach-superset-rest').textContent,'Без отдыха → упражнение 3');
 assert.ok(cards[2].querySelector('.coach-card-info>small').textContent.includes('Отдых 90 секунд после пары'));
 assert.ok(cards[1].classList.contains('coach-superset-continues')&&cards[2].classList.contains('coach-superset-continued'));
 await unmount();globalThis.fetch=original;
});
test('coach training control is prominent and rejects inactive access',async()=>{
 localStorage.clear();
 let opened=0;
 const original=globalThis.fetch;
 globalThis.fetch=async(url)=>String(url).includes('/functions/v1/trainer-access')?Response.json({active:false}):Response.json({});
 await mount({...props,onTrainerWorkout(){opened++}});
 await React.act(async()=>new Promise(r=>setTimeout(r,90)));
 const control=button('Тренировка от тренера');
 assert.ok(control);
 assert.ok(document.querySelector('.gym-coach-top')?.contains(control));
 await click(control);
 assert.equal(opened,0);
 assert.ok(document.querySelector('[role="status"]')?.textContent||document.body.textContent.includes('Заказать тренера'));
 assert.ok(button('Заказать тренера'));
 await unmount();
 globalThis.fetch=original;
});
test('new authorized members see one-time intake before first plan',async()=>{
 localStorage.clear();
 const old=globalThis.fetch;
 globalThis.fetch=async(url)=>{
  const u=String(url);
  if(u.includes('/functions/v1/trainer-access'))return Response.json({active:true});
  if(u.includes('coach_workout_plans'))return Response.json(null);
  if(u.includes('coach_intakes'))return Response.json(null);
  return Response.json([]);
 };
 root=createRoot(document.getElementById('root'));
 await React.act(async()=>{root.render(React.createElement(Coach,{userId:'intake-user',onClose(){},onSave:async()=>{}}));await new Promise(r=>setTimeout(r,110));});
 assert.ok(document.querySelector('.coach-intake-form'),document.body.textContent);
 assert.ok(document.querySelector('input[type="number"][min="18"]'));
 assert.ok(document.body.textContent.includes('Главная цель'));
 assert.ok(document.body.textContent.includes('Отправить и подготовить тренировку'));
 await unmount();
 globalThis.fetch=old;
});


test('manual exercise technique opens in place without changing accessible result fields',async()=>{
 localStorage.clear();
 await mount();
 const details=document.querySelector('.gym-technique');
 assert.equal(details.open,false);
 await click(details.querySelector('summary'));
 assert.equal(details.open,true);
 assert.deepEqual([...details.querySelectorAll('dt')].map(el=>el.textContent),['Что делать','Нюансы техники','Акценты']);
 assert.equal(document.querySelector('input[aria-label="Жим штанги лёжа: вес"]').value,'50');
 await unmount();
});
test.after(async()=>{supabase.auth.stopAutoRefresh();supabase.auth.broadcastChannel?.close();await rm('.gym-test-build',{recursive:true,force:true});dom.window.close();});

test('coach shows a newer assignment alongside an unfinished draft and bypasses a completed pointer',async()=>{
 localStorage.clear();
 const userId='pending-coach';
 const oldPlan={id:'old',title:'Прежний план',exercises:[{exercise:'Тяга',sets:2,reps:'10–12',weight:25}]};
 const latestPlan={id:'new',title:'Новый план',exercises:[{exercise:'Жим',sets:2,reps:'8–10',weight:40}]};
 const pointer=`forma:coach-workout-current:${userId}`;
 const oldKey=`forma:gym-draft:v1:${userId}:coach:plan:old`;
 localStorage.setItem(pointer,JSON.stringify({key:oldKey,planId:'old'}));
 localStorage.setItem(oldKey,JSON.stringify({version:1,prefillVersion:1,id:'old-draft',baseRows:[
  {exercise:'Тяга',sets:'2',reps:'10',weight:'27'},
 ],extraRows:[]}));
 let oldCompleted=false;
 let saved;
 const original=globalThis.fetch;
 globalThis.fetch=async input=>{
  const url=new URL(String(input));
  if(url.pathname.includes('trainer-access'))return Response.json({active:true});
  if(url.pathname.endsWith('coach_workout_plans'))return Response.json(url.searchParams.has('id')?oldPlan:latestPlan);
  if(url.pathname.endsWith('sessions')){
   return Response.json(url.searchParams.get('select')==='coach_plan_id'&&oldCompleted?[{coach_plan_id:'old'}]:[]);
  }
  return Response.json({});
 };
 async function mountCoach(){
  root=createRoot(document.getElementById('root'));
  await React.act(async()=>{
   root.render(React.createElement(Coach,{userId,onClose(){},onSave:async payload=>{saved=payload;}}));
   await new Promise(resolve=>setTimeout(resolve,100));
  });
 }
 try{
  await mountCoach();
  assert.equal(document.querySelector('.coach-workout-heading h2').textContent,'Прежний план');
  await click(button('Открыть новый план'));
  await click(document.querySelector('input[role=switch]'));
  await input(document.querySelector('input[aria-label="Жим: подход 1, повт."]'),'10');
  await input(document.querySelector('input[aria-label="Жим: подход 1, вес · кг"]'),'42,5');
  await click(button('Вернуться к черновику'));
  assert.equal(document.querySelector('input[aria-label="Тяга: Вес, кг"]').value,'27');
  await unmount();

  oldCompleted=true;
  await mountCoach();
  assert.equal(document.querySelector('.coach-workout-heading h2').textContent,'Новый план');
  assert.equal(localStorage.getItem(pointer),null);
  assert.equal(document.querySelector('input[aria-label="Жим: подход 1, вес · кг"]').value,'42,5');
  await click(button('Сохранить тренировку'));
  assert.equal(saved.trainerPlanId,'new');
  assert.equal(saved.baseRows[0].reps,'9');
  assert.equal(saved.baseRows[0].weight,'');
  assert.deepEqual(saved.baseRows[0].approaches,[{reps:'10',weight:'42.5'},{reps:'8',weight:'40'}]);
  assert.ok(localStorage.getItem(oldKey));
 }finally{
  await unmount();
  globalThis.fetch=original;
 }
});

test('coach opens cached plan without network, preserves focused weight and can finish locally',async()=>{
 localStorage.clear();
 const userId='offline-coach-test';
 const plan={id:'offline-plan',title:'План без сети',exercises:[{exercise:'Жим лёжа',sets:3,reps:'8–10',weight:50}]};
 localStorage.setItem('forma:offline:v1:'+userId+':coach',JSON.stringify({userId,access:true,latest:plan,previousPlan:null,completedIds:[]}));
 const original=globalThis.fetch;
 const previous=Object.getOwnPropertyDescriptor(navigator,'onLine');
 Object.defineProperty(navigator,'onLine',{configurable:true,value:false});
 globalThis.fetch=async()=>{throw Error('no internet');};
 let saved;
 try{
  root=createRoot(document.getElementById('root'));
  await React.act(async()=>root.render(React.createElement(Coach,{userId,onClose(){},onSave:async payload=>{saved=payload;}})));
  const field=document.querySelector('input[aria-label="Жим лёжа: Вес, кг"]');
  assert.ok(field,document.body.textContent);
  assert.equal(field.disabled,false);
  field.focus();
  await input(field,'52,5');
  assert.equal(document.activeElement,field);
  await click(button('Обновить планы'));
  assert.equal(document.querySelector('input[aria-label="Жим лёжа: Вес, кг"]'),field);
  assert.equal(field.value,'52,5');
  await click(button('Сохранить тренировку'));
  assert.equal(saved.trainerPlanId,'offline-plan');
  assert.equal(saved.baseRows[0].weight,'52.5');
 }finally{
  await unmount();globalThis.fetch=original;
  if(previous)Object.defineProperty(navigator,'onLine',previous);else delete navigator.onLine;
 }
});

test('manual invalid weight identifies the exercise beside Save and preserves draft',async()=>{
 localStorage.clear();let saves=0;
 await mount({...props,onSave:async()=>{saves++;}});
 try{
  const field=document.querySelector('input[aria-label="Жим штанги лёжа: вес"]');
  await input(field,'');
  await click(button('Сохранить тренировку'));
  assert.equal(saves,0);
  assert.match(document.querySelector('.gym-save-bar [role=alert]').textContent,/Жим штанги лёжа.*вес/);
  await input(field,'42,5');
  await click(button('Сохранить тренировку'));assert.equal(saves,1);
 }finally{await unmount();}
});
test('cached coach Save remains functional and validation stays at footer',async()=>{
 localStorage.clear();
 const userId='save-footer-test',plan={id:'cached-plan',title:'План',exercises:[{exercise:'Жим лёжа',sets:3,reps:'8–10',weight:null}]};
 localStorage.setItem('forma:offline:v1:'+userId+':coach',JSON.stringify({userId,access:true,latest:plan,previousPlan:null,completedIds:[]}));
 const original=globalThis.fetch;
 const previous=Object.getOwnPropertyDescriptor(navigator,'onLine');
 Object.defineProperty(navigator,'onLine',{configurable:true,value:false});
 globalThis.fetch=async()=>{throw Error('offline');};
 let saved;
 try{
  root=createRoot(document.getElementById('root'));
  await React.act(async()=>root.render(React.createElement(Coach,{userId,onClose(){},onSave:async payload=>{saved=payload;}})));
  await click(button('Сохранить тренировку'));
  assert.equal(saved,undefined);
  assert.match(document.querySelector('.coach-save-footer [role=alert]').textContent,/Жим лёжа.*вес/);
  await input(document.querySelector('input[aria-label="Жим лёжа: Вес, кг"]'),'40,5');
  await click(button('Сохранить тренировку'));
  assert.equal(saved.baseRows[0].weight,'40.5');
 }finally{
  await unmount();globalThis.fetch=original;
  if(previous)Object.defineProperty(navigator,'onLine',previous);else delete navigator.onLine;
 }
});
