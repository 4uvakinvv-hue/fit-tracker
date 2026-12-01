import test from 'node:test';
import assert from 'node:assert/strict';
import {seriesTimeline} from '../src/series-cycle.js';
test('November 30 activity remains day one on December 1 before training',()=>{
 const state=seriesTimeline(['2026-11-27','2026-11-30'],{start:'2026-12-01',end:'2026-12-01'});
 assert.equal(state.day,1);assert.equal(state.activeToday,false);assert.equal(state.closedSeries,0);
});
test('December 1 awards second day bonus and not old season points',()=>{
 const state=seriesTimeline(['2026-11-30','2026-12-01'],{start:'2026-12-01',end:'2026-12-01'});
 assert.equal(state.day,2);assert.equal(state.timeline.at(-1).bonus,1);assert.equal(state.activeToday,true);
});
test('sixth day at season boundary preserves recovery and counts completion in proper season',()=>{
 const dates=['2026-11-25','2026-11-26','2026-11-27','2026-11-28','2026-11-29','2026-11-30'];
 const state=seriesTimeline(dates,{start:'2026-12-01',end:'2026-12-01'});
 assert.equal(state.isRecovery,true);assert.equal(state.day,0);assert.equal(state.closedSeries,0);
 const next=seriesTimeline([...dates,'2026-12-01','2026-12-02'],{start:'2026-12-01',end:'2026-12-02'});
 assert.equal(next.timeline.at(-2).bonus,0);assert.equal(next.timeline.at(-2).isRecovery,true);assert.equal(next.day,1);
});
test('duplicate events and missed days do not count as consecutive days',()=>{
 assert.equal(seriesTimeline(['2026-11-29','2026-11-29'],{end:'2026-12-01'}).day,0);
 assert.equal(seriesTimeline(['2026-11-30','2026-11-30'],{end:'2026-12-01'}).day,1);
});
