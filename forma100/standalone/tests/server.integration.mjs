import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
import {pathToFileURL} from "node:url";
import {runQueue} from "../cloud/worker.mjs";

const {PGlite}=await import(pathToFileURL(process.env.RECOMPOT_PGLITE_MODULE));
const db=new PGlite();
const query=async(sql,params)=>db.query(sql,params);
const a="10000000-0000-0000-0000-000000000001";
const b="10000000-0000-0000-0000-000000000002";
const p="20000000-0000-0000-0000-000000000001";
try {
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    create schema storage;
    create table storage.buckets(id text primary key,name text, public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(bucket_id text,name text);
    alter table storage.objects enable row level security;
    create function storage.foldername(name text) returns text[] language sql as $$ select string_to_array(name,'/') $$;
    grant usage on schema auth,storage to authenticated;
    grant select,insert,update,delete on storage.objects to authenticated;
  `);
  await db.exec(readFileSync(new URL("../cloud/schema.sql",import.meta.url),"utf8"));
  await query("insert into auth.users values ($1),($2)",[a,b]);
  await query("insert into public.recompot_programs (id,user_id,name,starts_on) values ($1,$2,'fixture','2026-11-30')",[p,a]);
  await db.exec(`set role authenticated; set request.jwt.claim.sub = '${a}';`);
  assert.equal((await query("select id from public.recompot_programs")).rows.length,1);
  await query("insert into public.recompot_entries (program_id,user_id,day,source,info) values ($1,$2,'2026-11-30','manual',$3)",[p,a,
    JSON.stringify({kcal:2390,complete:true,vegetables:1,context:"normal"})]);
  await assert.rejects(query("insert into public.recompot_entries (program_id,user_id,day,source,info) values ($1,$2,'2026-11-30','fatsecret','{}')",[p,a]),/security/);
  await query("insert into storage.objects values ('recompot-start-photos',$1)",[a+"/file.jpg"]);
  await db.exec(`set request.jwt.claim.sub = '${b}';`);
  assert.equal((await query("select id from public.recompot_programs")).rows.length,0);
  assert.equal((await query("select name from storage.objects")).rows.length,0);
  await assert.rejects(query("insert into storage.objects values ('recompot-start-photos',$1)",[a+"/overwrite.jpg"]),/security/);
  await db.exec("reset role");
  assert.equal((await query("select recompot_internal.enqueue_reports('2026-11-30 20:59:00+00') as queued")).rows[0].queued,0);
  assert.equal((await query("select recompot_internal.enqueue_reports('2026-11-30 21:00:00+00') as queued")).rows[0].queued,1);
  assert.equal((await query("select recompot_internal.enqueue_reports('2026-11-30 21:01:00+00') as queued")).rows[0].queued,0);
  const mock = {telegramToken:"test",telegramChatId:"test",telegramUserId:a,
    request:async()=>new Response(JSON.stringify({ok:true,result:{message_id:12}}))};
  await db.exec("set role service_role");
  assert.equal(await runQueue({query},mock),2);
  assert.equal(await runQueue({query},mock),0);
  let {rows}=await query("select body from public.recompot_reports");
  assert.equal(rows.length,1);
  assert.equal(rows[0].body.entry.kcal,2390);
  assert.match(rows[0].body.comment,/Овощи/i);
  ({rows}=await query("select status from recompot_internal.jobs order by task"));
  assert.deepEqual(rows,[{status:"done"},{status:"done"}]);
  await query("update recompot_internal.jobs set status='queued' where task='report'");
  assert.equal(await runQueue({query},mock),1);
  assert.equal((await query("select count(*) from recompot_internal.jobs where task='telegram'")).rows[0].count,1);
  console.log("Server integration: double identity RLS, midnight, generated report, notification mock, retries without duplicates.");
} finally {
  await db.close();
}
