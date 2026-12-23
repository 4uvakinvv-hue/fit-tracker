import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeStepSamples,stepsFreshness,stepsReadStart,stepsStatusText,sumStepSamplesByDate,mergeStepRows,nextHourly55} from '../src/steps-sync.js';
const now=new Date(2026,9,13,6,30);
const sample=(day,value)=>({startDate:new Date(2026,9,day).toISOString(),value});
test('old provider response is stale, not a zero for today',()=>{
 const rows=normalizeStepSamples([sample(10,6643)],now);
 assert.deepEqual(stepsFreshness(rows,now),{latest:'2026-10-10',today:null,stale:true});
 assert.match(stepsStatusText('ready',rows,now),/Свежие шаги не поступили/);
});
test('fresh and genuine zero are distinct from absent days',()=>{
 const rows=normalizeStepSamples([sample(12,16737),sample(13,0)],now);
 assert.deepEqual(stepsFreshness(rows,now),{latest:'2026-10-13',today:0,stale:false});
 assert.equal(stepsFreshness([rows[0]],now).today,null);
 assert.equal(stepsFreshness([rows[0]],now).stale,false);
});
test('malformed and future values cannot overwrite recorded history',()=>{
 const rows=normalizeStepSamples([sample(12,16737),sample(12,16737),sample(14,100),sample(11,null),sample(10,-3),{startDate:'bad',value:100},sample(9,'bad')],now);
 assert.deepEqual(rows,[{date:'2026-10-12',steps:16737}]);
});
test('history permission controls read window and local midnight',()=>{
 const recent=stepsReadStart(now,{historyAccessAuthorized:false});
 assert.equal(recent.getDate(),14);assert.equal(recent.getMonth(),8);assert.equal(recent.getHours(),0);
 assert.equal(stepsReadStart(now,{historyAccessAuthorized:true}).getFullYear(),2025);
 assert.match(stepsStatusText('web',[],now),/Браузер/);
 assert.match(stepsStatusText('permission',[],now),/Нет разрешения/);
});


test('hourly buckets are summed by local day and merged with daily/stored maxima',()=>{
 const hours=[
   {startDate:new Date(2026,9,17,8).toISOString(),value:1200},
   {startDate:new Date(2026,9,17,9).toISOString(),value:1800},
   {startDate:new Date(2026,9,16,22).toISOString(),value:400}
 ];
 const hourly=sumStepSamplesByDate(hours,new Date(2026,9,17,18));
 assert.deepEqual(hourly,[
   {date:'2026-10-16',steps:400},
   {date:'2026-10-17',steps:3000}
 ]);
 assert.deepEqual(
   mergeStepRows([{date:'2026-10-17',steps:580}],hourly,[{date:'2026-10-17',steps:11000}]),
   [{date:'2026-10-16',steps:400},{date:'2026-10-17',steps:11000}]
 );
});

test('hourly scheduler runs at minute 55 including final 23:55',()=>{
 const evening=nextHourly55(new Date(2026,9,17,18,49,10));
 assert.equal(evening.getHours(),18);
 assert.equal(evening.getMinutes(),55);
 const late=nextHourly55(new Date(2026,9,17,22,58,0));
 assert.equal(late.getHours(),23);
 assert.equal(late.getMinutes(),55);
 const after=nextHourly55(new Date(2026,9,17,23,56,0));
 assert.equal(after.getDate(),18);
 assert.equal(after.getHours(),0);
 assert.equal(after.getMinutes(),55);
});

test('fresh Health Connect totals replace inflated sensor values without summing sources',async()=>{
  const {selectStepRows}=await import('../src/steps-sync.js');
  const date='2026-12-16';
  assert.deepEqual(selectStepRows([{date,steps:9000}],[{date,steps:8800}],[
    {date,steps:25000},{date:'2026-12-15',steps:4200},
  ]),[
    {date:'2026-12-15',steps:4200,source:'android_step_counter'},
    {date,steps:9000,source:'health_connect'},
  ]);
});

test('native observations distinguish unknown day from zero, reject legacy and invalid rows',async()=>{
 const {nativeStepRows}=await import('../src/steps-sync.js');
 const date='2026-10-13';
 assert.deepEqual(nativeStepRows({date,todaySteps:null},now),[]);
 assert.deepEqual(nativeStepRows({rows:[
   {date,steps:null},{date:'2026-10-12',steps:0},
   {date:'2026-10-11',steps:1200},{date:'2026-10-11',steps:1200},
   {date:'2026-10-14',steps:999},{date:'2026-02-31',steps:11},
   {date:'2026-10-10',steps:''}
 ]},now),[
   {date:'2026-10-11',steps:1200,source:'android_step_counter'},
   {date:'2026-10-12',steps:0,source:'android_step_counter'}
 ]);
});

test('hourly retries are deduplicated and conflicting overlapping buckets are not added',()=>{
 const hour=(h,value,endHour=h+1)=>({
   startDate:new Date(2026,9,12,h).toISOString(),
   endDate:new Date(2026,9,12,endHour).toISOString(),value
 });
 assert.deepEqual(sumStepSamplesByDate([hour(8,100),hour(8,100),hour(9,200)],now),[
   {date:'2026-10-12',steps:300}
 ]);
 assert.deepEqual(sumStepSamplesByDate([hour(8,100),hour(8,200)],now),[]);
 assert.deepEqual(sumStepSamplesByDate([hour(8,100,10),hour(9,200)],now),[]);
});

test('ambiguous day-spanning aggregate is omitted rather than attributed to one date',()=>{
 const value=1000;
 assert.deepEqual(normalizeStepSamples([{
   startDate:new Date(2026,9,11,0).toISOString(),
   endDate:new Date(2026,9,12,1).toISOString(),value
 }],now),[]);
 assert.deepEqual(normalizeStepSamples([sample(12,100),sample(12,200)],now),[]);
});

test('persisted Health Connect days are protected from native and incomplete hourly downgrade',async()=>{
 const {selectStepRows,changedStepRows}=await import('../src/steps-sync.js');
 const source='health_connect',sensor='android_step_counter';
 const stored=[
   {date:'2026-10-10',steps:7000,source},
   {date:'2026-10-11',steps:13000,source:sensor},
   {date:'2026-10-12',steps:7000,source},
 ];
 const native=[{date:'2026-10-10',steps:19000},{date:'2026-10-11',steps:5000},{date:'2026-10-12',steps:18000}];
 const hourly=[{date:'2026-10-12',steps:500}];
 const daily=[{date:'2026-10-11',steps:6500},{date:'2026-10-13',steps:0}];
 assert.deepEqual(selectStepRows([],hourly,native,stored),[]);
 assert.deepEqual(changedStepRows(stored,selectStepRows(daily,hourly,native,stored)),[
   {date:'2026-10-11',steps:6500,source},
   {date:'2026-10-13',steps:0,source}
 ]);
});

test('reconnect sends only changed day values and source, not the entire offline history',async()=>{
 const {selectStepRows,changedStepRows}=await import('../src/steps-sync.js');
 const source='android_step_counter';
 const stored=[
   {date:'2026-10-10',steps:50,source},
   {date:'2026-10-11',steps:60,source}
 ];
 const observed=[...stored,{date:'2026-10-12',steps:300,source}];
 assert.deepEqual(changedStepRows(stored,selectStepRows([],[],observed,stored)),[
   {date:'2026-10-12',steps:300,source}
 ]);
 assert.deepEqual(changedStepRows(observed,selectStepRows([],[],observed,observed)),[]);
 assert.deepEqual(changedStepRows(stored,selectStepRows([{date:'2026-10-10',steps:50}],[],[],stored)),[
   {date:'2026-10-10',steps:50,source:'health_connect'}
 ]);
});

test('manually verified daily records are protected from every automatic source',async()=>{
 const {selectStepRows,changedStepRows}=await import('../src/steps-sync.js');
 const date='2026-10-12',stored=[{date,steps:6500,source:'manual_verified'}];
 const rows=selectStepRows([{date,steps:7100}],[{date,steps:8000}],[{date,steps:18000}],stored);
 assert.deepEqual(rows,[]);
 assert.deepEqual(changedStepRows(stored,rows),[]);
});
