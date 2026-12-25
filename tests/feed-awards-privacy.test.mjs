import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const sql=readFileSync(new URL('../supabase/forma-feed-transparent-awards-privacy.sql',import.meta.url),'utf8');
const app=readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8');
const ui=readFileSync(new URL('../src/FeedPrivacySettings.jsx',import.meta.url),'utf8');
test('step threshold event uses stable per-member per-day id and is idempotent',()=>{
 assert.match(sql,/forma:steps:15000:/);
 assert.match(sql,/new\.steps>=15000/);
 assert.match(sql,/on conflict\(id\) do nothing/);
});
test('existing clients receive awarded points and streak in displayed title; first qualifying event gets base points',()=>{
 assert.match(sql,/partition by n\.actor_id,n\.event_day order by n\.eligible desc,n\.occurred_at,n\.id/);
 assert.match(sql,/r\.eligible and r\.base_rank=1 and a\.event_date is not null then 5 else 0/);
 assert.match(sql,/Серия '\|\|s\.streak_day\|\|' из 6/);
 assert.match(app,/body:\(event\.title\|\|label\)\+extra/);
});
test('privacy separate from notification toggles, own authenticated preference only',()=>{
 assert.match(sql,/private\.forma_feed_preferences/);
 assert.match(sql,/values\(auth\.uid\(\),p_publish\)/);
 assert.match(sql,/alter policy feed_events_read_all[\s\S]*private\.forma_feed_visible\(actor_id\)/);
 assert.match(sql,/private\.forma_feed_visible\(p\.id\)/);
 assert.match(sql,/p_user_id<>auth\.uid\(\) and not private\.forma_feed_visible\(p_user_id\) then return/);
 assert.match(ui,/forma_set_feed_privacy/);
 assert.match(app,/<FeedPrivacySettings key=\{userId\} userId=\{userId\}\/>/);
 assert.match(app,/Активности скрыты участником/);
});
