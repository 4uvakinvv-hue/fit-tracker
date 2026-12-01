const {test} = require("node:test");
const assert = require("node:assert/strict");
const {Core:C} = require("../web/core.js");

const start = "2026-11-30";
const date = day => C.shift(start,day-1);
const facts = {complete:true,kcal:2400,protein:150,fat:80,carbs:270,vegetables:2,snacks:0,
  alcohol:false,meals:true,mindful:true,context:"normal"};
const state = () => C.create("Тест",start);
function reported(day,loss,change={}) {
  const s=state();
  s.targets[date(15)]=2400;
  for(let i=day-14;i<day;i++) C.editEntry(s,date(i),{...facts,weight:i>=day-7?90-loss/1000:90});
  C.editEntry(s,date(day-1),change);
  C.editEntry(s,date(day),{...facts,weight:90-loss/1000,...change});
  return s;
}

test("programme has 14 calibration days, day 15 agreement and 100-day stop",()=>{
  const s=state();
  assert.equal(C.plan(s,date(0)).kcal,null);
  assert.equal(C.plan(s,date(14)).kcal,2400);
  assert.equal(C.plan(s,date(15)).kcal,2400);
  assert.equal(C.review(s,date(15)).status,"confirm");
  s.targets[date(15)]=2300;
  assert.equal(C.plan(s,date(100)).kcal,2300);
  assert.equal(C.plan(s,date(101)).kcal,null);
  assert.equal(C.report(s,date(101)),null);
});
test("completed training changes macros on following day",()=>{
  const s=state();
  s.workouts[date(3)]="medium";
  s.workouts[date(5)]="heavy";
  assert.deepEqual(C.plan(s,date(3)).macros,[150,80,270]);
  assert.deepEqual(C.plan(s,date(4)).macros,[180,80,240]);
  assert.deepEqual(C.plan(s,date(6)).macros,[210,80,210]);
});
test("excellent day recognizes specific adherence without a score",()=>{
  const s=state();
  C.editEntry(s,date(1),facts);
  const report=C.report(s,date(1));
  assert.equal(report.result.target,true);
  assert.equal(report.result.vegetables,true);
  assert.equal("place" in report,false);
  assert.match(report.comment,/КБЖУ всё чётко/);
});
test("review boundaries and manual agreement",()=>{
  for (const [loss,percent] of [[299,5],[300,2.5],[400,2.5],[401,undefined]]) {
    const s=reported(28,loss);
    assert.equal(C.review(s,date(28)).percent,percent);
    assert.equal(C.plan(s,date(29)).kcal,2400);
  }
});
test("missing data, incomplete diary, poor adherence and travel stop reductions",()=>{
  for (const change of [{complete:false},{fat:60},{context:"flex"},{context:"hold"},{context:"overeating"}]) {
    const s=reported(28,180,change);
    assert.equal(C.review(s,date(28)).status,"hold");
    assert.equal(C.plan(s,date(29)).kcal,2400);
  }
  assert.deepEqual(C.checks(null,{}),{});
  assert.match(C.comment(null,{}),/не целиком/);
});
test("vegetables, snacks and alcohol get individual feedback",()=>{
  const s=state();
  C.editEntry(s,date(1),{...facts,vegetables:0,snacks:2,alcohol:true,sweets:true});
  assert.match(C.report(s,date(1)).comment,/Овощи.*перекусы.*алкоголь/i);
});
test("after loss of control supports returning to normal meals",()=>{
  assert.match(C.comment({context:"overeating"},{target:false}),/не нужно отрабатывать/);
  assert.match(C.comment({context:"flex"},{target:false}),/поездок/i);
});
test("refeed consideration starts on day 45, needs complete logs and 14 days between",()=>{
  assert.equal(C.refeed(reported(44,100),date(44)),false);
  const s=reported(44,100);
  assert.equal(C.refeed(s,date(45)),true);
  C.editEntry(s,date(32),{refeed:true});
  assert.equal(C.refeed(s,date(45)),false);
  assert.equal(C.refeed(reported(44,100,{complete:false}),date(45)),false);
});
test("repeat sync with equivalent entries preserves result and no duplicate report",()=>{
  const s=state();
  C.editEntry(s,date(1),facts);
  const report=C.report(s,date(1));
  assert.equal(C.report(s,date(1)),report);
  C.editEntry(s,date(1),facts);
  assert.deepEqual(C.report(s,date(1)).group,report.group);
  assert.equal(Object.keys(s.reports).length,1);
});
test("nine virtual story lines are deterministic, chronological and free of rankings",()=>{
  const s=state();
  const group=C.participantFeed(s,date(35));
  assert.equal(group.length,9);
  assert.ok(group.every(person=>person.history.length===35 && !("points" in person)));
  assert.deepEqual(C.participantFeed(s,date(34))[0].history,group[0].history.slice(0,-1));
  assert.ok(new Set(group.map(person=>person.adherence)).size>=6);
  assert.notDeepEqual(C.highlights(group,34),C.highlights(group,35));
  assert.deepEqual(group,C.participantFeed(s,date(35)));
});
test("progress separates an interim-goal percentage from the full weight axis",()=>{
  const s=state();
  C.editEntry(s,date(1),{weight:95});
  C.editEntry(s,date(2),{weight:93});
  assert.deepEqual(C.weightProgress(s,date(2)),{start:95,current:93,interim:91,final:85,active:91,
    lost:2,remaining:2,interimAt:.4,currentAt:.2,percent:50});
  C.editEntry(s,date(3),{weight:91});
  assert.equal(C.weightProgress(s,date(3)).active,85);
  assert.equal(C.weightProgress(s,date(3)).percent,40);
  assert.equal(C.weightProgress(s,date(1)).currentAt,0);
});
test("reports cached before the upgrade are recomputed from the original records",()=>{
  const s=state();
  C.editEntry(s,date(1),facts);
  s.reports[date(1)]={place:1,comment:"old"};
  const report=C.report(s,date(1));
  assert.equal(report.format,4);
  assert.equal("place" in report,false);
  assert.equal(report.entry.kcal,2400);
});
test("Moscow midnight closes the previous local date",()=>{
  assert.equal(C.localDate(new Date("2026-11-30T20:59:59Z"),"Europe/Moscow"),"2026-11-30");
  assert.equal(C.localDate(new Date("2026-11-30T21:00:00Z"),"Europe/Moscow"),"2026-12-01");
});

test("curator respects the chosen grammatical gender and defaults to neutral",()=>{
  const entry={...facts,snacks:1};
  assert.match(C.comment(entry,{},1,"female"),/ты поела в последний раз/);
  assert.match(C.comment(entry,{},1,"male"),/ты поел в последний раз/);
  assert.match(C.comment(entry,{}),/когда был последний приём пищи/);
  const s=state();
  s.speechGender="female";
  C.editEntry(s,date(1),entry);
  s.reports[date(1)]={format:2,comment:"успел ли ты нормально поесть"};
  assert.match(C.report(s,date(1)).comment,/ты поела/);
});
test("fictional participants use their own gender throughout the story",()=>{
  const group=C.participantFeed(state(),date(98));
  for (const person of group) {
    const story=person.history.map(event=>event.event).join(" ");
    if (person.gender==="female") {
      assert.match(story,/поела/);
      assert.doesNotMatch(story,/(^|\s)(поел|собрал|пропустил|вернулся)([ .]|$)/);
    } else {
      assert.match(story,/поел/);
      assert.doesNotMatch(story,/(^|\s)(поела|собрала|пропустила|вернулась)([ .]|$)/);
    }
  }
});

 test("calibration vegetables once, then twice; 100 days without automatic deficit",()=>{
 const s=state();
 assert.equal(C.checks({...facts,vegetables:1},C.plan(s,date(14))).vegetables,true);
 assert.equal(C.checks({...facts,vegetables:1},C.plan(s,date(15))).vegetables,false);
 assert.equal(C.checks({...facts,vegetables:0},C.plan(s,date(1))).vegetables,false);
 assert.equal(C.plan(s,date(15)).kcal,2400);
 assert.equal(C.participantFeed(s,date(101))[0].history.length,100);
 assert.equal(C.report(s,date(100)).goal.day,100);
 });


test("start weight stays fixed when daily cache rotates, corrects or disappears",()=>{
  const s=state(), record={measured_on:date(1),weight_kg:101.4,source:"FatSecret"};
  assert.equal(C.lockBaseline(s,record,date(1)),true);
  assert.equal(C.lockBaseline(s,{...record,weight_kg:100},date(2)),false);
  C.editEntry(s,date(20),{weight:99});
  let p=C.weightProgress(s,date(20));
  assert.equal(p.start,101.4); assert.equal(p.current,99); assert.equal(p.lost,2.4); assert.equal(p.currentDate,date(20));
  s.entries={};
  p=C.weightProgress(JSON.parse(JSON.stringify(s)),date(30));
  assert.equal(p.start,101.4); assert.equal(p.current,101.4); assert.equal(p.currentDate,date(1));
});
test("initial weight is not a fabricated daily record; invalid and future inputs rejected",()=>{
  const s=state();
  for(const record of [{measured_on:date(2),weight_kg:100,source:"FatSecret"},{measured_on:date(1),weight_kg:0,source:"FatSecret"},{measured_on:date(1),weight_kg:"",source:"FatSecret"}]) assert.equal(C.lockBaseline(s,record,date(1)),false);
  assert.equal(C.lockBaseline(s,{measured_on:date(0),weight_kg:"101.40",source:"FatSecret"},date(1)),true);
  assert.deepEqual(s.entries,{});
  assert.equal(C.weightProgress(s,date(1)).currentDate,date(0));
  assert.equal(C.weightProgress(s,date(1)).start,101.4);
});


test("connected mode uses actual persisted server report, never a future or fabricated report",()=>{
 const s=state();const participants=C.participantFeed(s,date(1)).map(x=>({...x,virtual:true}));
 assert.equal(C.serverReport(s,date(1),[]),null);
 const row={report_day:date(1),participants,curator_text:"Новый отчёт из базы",curator_source:"chatgpt"};
 assert.equal(C.serverReport(s,date(0),[row]),null);
 assert.equal(C.serverReport(s,date(1),[row]).comment,"Новый отчёт из базы");
 assert.equal(C.serverReport(s,date(2),[row]).date,date(1));
 assert.equal(C.serverReport(s,date(1),[{...row,participants:[]}]),null);
});
test("virtual participant timeline is persisted, ordered and reflects actual server events",()=>{
 const s=state();const participants=C.participantFeed(s,date(1)).map(x=>({...x,event:"Событие сервера",kept:true}));
 const second=participants.map(x=>({...x,event:"Следующее событие",kept:false}));
 const person=C.serverMember(s,0,[{report_day:date(2),participants:second},{report_day:date(1),participants}]);
 assert.equal(person.history.length,2);assert.equal(person.history[0].event,"Событие сервера");assert.equal(person.event,"Следующее событие");assert.equal(person.adherence,50);
});
