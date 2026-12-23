import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const mod=process.env.FORMA_TEST_PGLITE_MODULE;
test('isolated PostgreSQL feed preserves receipt timestamp, labels and actor/date ownership',{skip:!mod},async()=>{
 const {PGlite}=await import(mod);const db=new PGlite();
 try{
  await db.exec(`
   create role anon;create role authenticated;create role service_role;
   create schema auth;create schema private;
   create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.fixture_uid',true),'')::uuid $$;
   create table profiles(id uuid primary key,name text);
   create table sessions(id uuid primary key,user_id uuid,date date,type text,coach_plan_id uuid);
   create table coach_workout_plans(id uuid,user_id uuid,title text);
   create table feed_events(id uuid,actor_id uuid,event_type text,activity_type text,session_id uuid,title text,payload jsonb,created_at timestamptz);
   create function private.forma_coach_feed_title(text) returns text language sql as $$select 'Ноги'::text$$;
   insert into profiles values('10000000-0000-0000-0000-000000000001','Fixture A'),('10000000-0000-0000-0000-000000000002','Fixture B');
   insert into sessions values
    ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','2026-12-22','gym',null),
    ('20000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002','2026-12-21','run',null);
   insert into feed_events values
    ('30000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','activity_saved','gym','20000000-0000-0000-0000-000000000001','Old','{}','2026-12-23 06:04Z'),
    ('30000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','activity_saved','run','20000000-0000-0000-0000-000000000002','Run','{"activity_date":"wrong"}','2026-12-23 07:04Z'),
    ('30000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000002','activity_saved','run','20000000-0000-0000-0000-000000000002','Run','{}','2026-12-23 08:04Z');
  `);
  await db.exec(readFileSync(new URL('../supabase/forma-feed-activity-date.sql',import.meta.url),'utf8'));
  await db.exec("set app.fixture_uid='10000000-0000-0000-0000-000000000001';set role authenticated");
  const {rows}=await db.query("select id::text,title,payload,created_at::text from public.feed_recent(100)");
  assert.equal(rows.length,3);assert.equal(rows[0].payload.activity_date,'2026-12-21');
  assert.equal(rows[1].payload.activity_date,undefined);
  assert.equal(rows[2].title,'Тренировка');assert.equal(rows[2].payload.activity_date,'2026-12-22');assert.match(rows[2].created_at,/2026-12-23 06:04/);
  await db.exec('reset role;set role anon');
  await assert.rejects(db.query('select * from public.feed_recent(100)'),/permission denied/);
 }finally{await db.close();}
});
