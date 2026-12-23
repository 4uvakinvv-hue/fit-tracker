import test from 'node:test';
import assert from 'node:assert/strict';
import {feedEventDateLabel} from '../src/feed-date.js';
import {readFileSync} from 'node:fs';
test('delayed training has its activity date regardless of receipt time and viewer timezone',()=>{
 const event={event_type:'activity_saved',payload:{activity_date:'2026-12-22'},created_at:'2026-12-23T06:04:00Z'};
 for(const zone of ['Europe/Moscow','America/Los_Angeles','Pacific/Kiritimati'])
  assert.match(feedEventDateLabel(event,'ru-RU',zone),/^22 дек/);
});
test('unknown activity date does not masquerade as actual training time',()=>{
 const event={event_type:'activity_saved',payload:{activity_date:'2026-02-31'},created_at:'2026-03-01T10:00:00Z'};
 assert.match(feedEventDateLabel(event,'ru-RU','UTC'),/^Синхронизация: 1 мар/);
});
test('other feed events still use actual received timestamp',()=>{
 assert.match(feedEventDateLabel({event_type:'new_user',created_at:'2026-12-23T06:04:00Z'},'ru-RU','Europe/Moscow'),/23 дек.*09:04/);
});
test('SQL extends existing payload and keeps server timestamp and actor ownership',()=>{
 const sql=readFileSync(new URL('../supabase/forma-feed-activity-date.sql',import.meta.url),'utf8');
 assert.match(sql,/s\.user_id=e\.actor_id/);
 assert.match(sql,/jsonb_build_object\('activity_date',s\.date\)/);
 assert.match(sql,/order by e\.created_at desc/);
 assert.match(sql,/private\.forma_coach_feed_title\(cp\.title\)/);
});
