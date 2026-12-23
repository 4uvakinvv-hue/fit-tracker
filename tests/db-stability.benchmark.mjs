// Opt-in synthetic sequential population benchmark; not a production or multi-connection load test.
import { pathToFileURL } from 'node:url';
const { PGlite } = await import(process.env.FORMA_PGLITE_MODULE ? pathToFileURL(process.env.FORMA_PGLITE_MODULE).href : '@electric-sql/pglite');
import fs from 'node:fs/promises';
const fixture=await fs.readFile(new URL('./fixtures/db-stability.sql',import.meta.url),'utf8');
const migration=await fs.readFile(new URL('../supabase/forma-stability-v1.sql',import.meta.url),'utf8');
const A='00000000-0000-4000-8000-000000000001';
for(const n of [10,100,500,1000]){
  const db=new PGlite();
  await db.exec(fixture);
  await db.exec(`alter table public.daily_steps disable trigger user; alter table public.sessions disable trigger user;
    insert into public.profiles(id,name)
      select ('00000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,'Synthetic '||i from generate_series(1,${n}) i;
    insert into public.daily_steps(user_id,date,steps,source,updated_at)
      select p.id,current_date-d,case when d%3=0 then 16000 else 1000 end,'health_connect',now()-interval '1 day'
      from public.profiles p cross join generate_series(1,30) d;
    insert into public.sessions(user_id,type,date,confirmed,rating_eligible)
      select p.id,'gym',current_date-d,true,true from public.profiles p cross join generate_series(1,14,2) d;
    alter table public.daily_steps enable trigger user; alter table public.sessions enable trigger user;`);
  const ts=performance.now();
  await db.query("select public.current_leaderboard()");
  const oldBoard=performance.now()-ts;
  let t=performance.now();
  await db.query("insert into public.daily_steps(user_id,date,steps,source,updated_at) select $1::uuid,current_date-d,case when d%3=0 then 16000 else 1000 end,'health_connect',now() from generate_series(1,3) d on conflict(user_id,date) do update set steps=excluded.steps,source=excluded.source,updated_at=excluded.updated_at",[A]);
  const oldNoop=performance.now()-t;
  t=performance.now();
  await db.query("insert into public.daily_steps(user_id,date,steps,source,updated_at) select $1::uuid,current_date-d,20000,'health_connect',now() from generate_series(1,3) d on conflict(user_id,date) do update set steps=excluded.steps,source=excluded.source,updated_at=excluded.updated_at",[A]);
  const oldChange=performance.now()-t;
  // Reset the three synthetic step values so the before/after writes have
  // identical data and threshold effects. This reset is not measured.
  await db.exec("alter table public.daily_steps disable trigger user");
  await db.query("update public.daily_steps set steps=case when current_date-date=3 then 16000 else 1000 end,updated_at=now()-interval '1 day' where user_id=$1 and date>=current_date-3",[A]);
  await db.exec("alter table public.daily_steps enable trigger user");
  await db.query("select public.recalculate_user_points($1::uuid)",[A]);
  await db.exec(migration);
  const localDates=(await db.query("select (current_date-d)::text date from generate_series(1,3) d")).rows;
  await db.exec("set role authenticated");
  await db.query("select set_config('request.jwt.claim.sub',$1,false)",[A]);
  const batch=value=>JSON.stringify(localDates.map((x,i)=>({...x,steps:value??(i===2?16000:1000),source:'health_connect',updated_at:new Date().toISOString()})));
  t=performance.now(); const noop=await db.query("select public.forma_sync_daily_steps($1::jsonb) r",[batch(null)]); const newNoop=performance.now()-t;
  t=performance.now(); const changed=await db.query("select public.forma_sync_daily_steps($1::jsonb) r",[batch(20000)]); const newChange=performance.now()-t;
  t=performance.now(); await db.query("select public.forma_sync_members()"); const newBoard=performance.now()-t;
  t=performance.now(); await db.query("select public.forma_sync_core(current_date-365)"); const newCore=performance.now()-t;
  console.log(JSON.stringify({users:n,rows:n*30,sessions:n*7,oldBoardMs:Math.round(oldBoard),newMembersMs:Math.round(newBoard),newCoreMs:Math.round(newCore),oldUnchanged3Ms:Math.round(oldNoop),newUnchanged3Ms:Math.round(newNoop),oldChanged3Ms:Math.round(oldChange),newChanged3Ms:Math.round(newChange),newUnchangedCount:noop.rows[0].r.changed,newChangedCount:changed.rows[0].r.changed}));
  await db.close();
}
