import {createHash} from "node:crypto";
import core from "../web/core.js";
import {curatorText, telegramNotice} from "./adapters.mjs";

const C = core.Core;
const leaseKey = "(program_id,day,task,attempts) = ($1,$2,$3,$4) and status = 'working' and lease_until > now()";
const jobArgs = job => [job.program_id,job.day,job.task,job.attempts];

async function loadState(db, job) {
  const {rows:[program]} = await db.query(
    "select user_id,name,starts_on::text,zone,state from public.recompot_programs where id=$1",
    [job.program_id]
  );
  if (!program) throw new Error("program_missing");
  const s = C.create(program.name,program.starts_on,program.zone);
  if (Object.hasOwn(C.speechGenders,program.state.speechGender)) s.speechGender = program.state.speechGender;
  s.baseCycle = Object.hasOwn(C.cycles, program.state.baseCycle) ? program.state.baseCycle : s.baseCycle;
  for (const key of Object.keys(s.agreements)) {
    if (typeof program.state.agreements?.[key] === "boolean") s.agreements[key] = program.state.agreements[key];
  }
  for (const [day,value] of Object.entries(program.state.targets ?? {})) {
    if (C.validDate(day) && Number.isFinite(value) && value > 0) s.targets[day] = value;
  }
  const diary = await db.query(
    "select day::text,source,info from public.recompot_entries where program_id=$1 and day <= $2 order by day,source",
    [job.program_id,job.day]
  );
  for (const row of diary.rows) s.entries[row.day] = {...s.entries[row.day], ...row.info};
  const workouts = await db.query(
    "select performed_on::text as day,cycle from public.recompot_workouts where program_id=$1 and performed_on <= $2 order by performed_on,external_id",
    [job.program_id,job.day]
  );
  for (const row of workouts.rows) s.workouts[row.day] = row.cycle;
  return {state:s,userId:program.user_id};
}

async function completeReport(db, job, userId, body, revision, notify) {
  const args=jobArgs(job);
  // Conditional completion, report write and notification enqueue are one statement.
  return db.query(`
    with completed as (
      update recompot_internal.jobs set status='done',lease_until=null,last_error_code=null
      where ${leaseKey} returning program_id,day
    ), report as (
      insert into public.recompot_reports(program_id,day,user_id,input_revision,body)
      select program_id,day,$5,$6,$7::jsonb from completed
      on conflict (program_id,day) do update
        set input_revision=excluded.input_revision,body=excluded.body,generated_at=now()
      where recompot_reports.input_revision <> excluded.input_revision
      returning program_id,day
    )
    insert into recompot_internal.jobs(program_id,day,task)
    select program_id,day,'telegram' from report where $8::boolean on conflict do nothing
  `,[...args,userId,revision,JSON.stringify(body),notify]);
}

async function finish(db,job,status,code,seconds=0) {
  await db.query(`
    update recompot_internal.jobs set status=$5,lease_until=null,last_error_code=$6,
      available_at=now()+make_interval(secs => $7)
    where ${leaseKey}
  `,[...jobArgs(job),status,code,seconds]);
}

async function generate(db,job,config) {
  const {state,userId}=await loadState(db,job);
  const report = C.report(state,job.day);
  if (!report) {
    await finish(db,job,"failed","outside_program_dates");
    return;
  }
  const revision = createHash("sha256").update(JSON.stringify(report)).digest("hex");
  const context = ["normal","flex","hold","overeating"].includes(report.entry?.context) ? report.entry.context : undefined;
  const ai = await curatorText({facts:{context},fallback:report.comment,
    endpoint:config.ollamaEndpoint,model:config.ollamaModel,request:config.request});
  const notify = Boolean(config.telegramToken && config.telegramChatId && config.telegramUserId === userId);
  await completeReport(db,job,userId,{...report,comment:ai.text,commentSource:ai.source,commentStatus:ai.status},revision,notify);
}

async function notify(db,job,config) {
  const {rows:[report]}=await db.query(
    "select user_id from public.recompot_reports where program_id=$1 and day=$2",[job.program_id,job.day]);
  if (!report || report.user_id !== config.telegramUserId) {
    await finish(db,job,"failed","telegram_recipient_missing");
    return;
  }
  const outcome=await telegramNotice({token:config.telegramToken,chatId:config.telegramChatId,
    text:"Отчёт FORMA 100% готов. Подробности в приложении.",request:config.request});
  const retry=outcome.status==="retry" && job.attempts<5;
  const allowed=["done","failed","uncertain"];
  const status=retry?"queued":allowed.includes(outcome.status)?outcome.status:"failed";
  await finish(db,job,status,status==="done"?null:"telegram_"+outcome.status,retry?Number(outcome.after)||60:0);
}

// One bounded pass. The DB client only needs an async query(sql, params) function.
export async function runQueue(db, config = {}, limit = 20) {
  await db.query(`
    update recompot_internal.jobs set status='uncertain',last_error_code='telegram_lease_expired'
    where status='working' and task='telegram' and lease_until <= now()
  `);
  for (let i=0;i<limit;i++) {
    const {rows:[job]}=await db.query("select *, day::text as report_date from recompot_internal.claim_job()");
    if (!job) return i;
    job.day=job.report_date;
    try {
      if (job.task === "report") await generate(db,job,config);
      else await notify(db,job,config);
    } catch {
      // A Telegram send may already have happened; only report jobs are safe to retry.
      const retry=job.task==="report" && job.attempts<5;
      const status=retry?"queued":job.task==="telegram"?"uncertain":"failed";
      await finish(db,job,status,"worker_error",retry?60 * 2 ** (job.attempts-1):0);
    }
  }
  return limit;
}
