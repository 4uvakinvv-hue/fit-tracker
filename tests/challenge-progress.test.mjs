import test from 'node:test';
import assert from 'node:assert/strict';
import {challengeCatalog,challengeProgress,favoriteActivities,forma100Day} from '../src/challenge-progress.js';

const start='2026-12-01';
const of=id=>challengeCatalog.find(item=>item.id===id);
const attempt=(extra={})=>({start_on:start,days:{},...extra});

test('step totals deduplicate days, ignore dates before joining, and keep today open',()=>{
 const rows=[{date:'2026-11-30',steps:12000},{date:'2026-12-01',steps:12000},{date:'2026-12-01',steps:12000},{date:'2026-12-02',steps:10000}];
 const progress=challengeProgress(of('steps'),attempt(),'2026-12-02',[],rows);
 assert.equal(progress.total,22000);
 assert.equal(progress.expected,10000);
 assert.equal(progress.remaining,99);
 assert.equal(progress.status,'active');
});

test('workout corrections and deletion recalculate without summing duplicate sessions',()=>{
 const row={type:'bike',id:'one',date:start,distance:11};
 const check=sessions=>challengeProgress(of('bike'),attempt(),start,sessions,[]).total;
 assert.equal(check([row,row,{...row,id:'two',confirmed:false}]),11);
 assert.equal(check([{...row,distance:7}]),7);
 assert.equal(check([]),0);
});

test('adaptive sobriety extends for two distinct dates and uses a rolling 30-day window',()=>{
 const adaptive=attempt({mode:'adaptive',days:{'2026-12-02':'miss','2026-12-15':'miss'}});
 const on=days=>challengeProgress(of('sobriety'),{...adaptive,days},'2027-01-03',[],[]);
 assert.equal(on(adaptive.days).duration,104);
 assert.equal(on({...adaptive.days,'2026-12-30':'miss'}).status,'failed');
 assert.equal(on({...adaptive.days,'2027-01-01':'miss'}).status,'active');
 assert.equal(on({...adaptive.days,'2027-01-01':'miss'}).duration,111);
});

test('missing marks do not count as a completed habit and favorites are scoped to one account',()=>{
 const p=challengeProgress(of('vegetables'),attempt({days:{[start]:'yes'}}),'2026-12-31',[],[]);
 assert.equal(p.total,1);
 assert.equal(p.missing,29);
 assert.equal(p.status,'active');
 const storage={getItem:key=>key==='forma:favorites:one'?'[]':null};
 assert.deepEqual(favoriteActivities('one',storage),[]);
 assert.deepEqual(favoriteActivities('two',storage),['gym']);
 assert.deepEqual(favoriteActivities(null,storage),[]);
 assert.equal(forma100Day(start,'2026-12-06'),6);
});
