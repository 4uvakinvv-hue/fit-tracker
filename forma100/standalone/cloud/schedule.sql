-- Apply in the isolated project after enabling Supabase Cron and starting the worker.
select cron.schedule(
  'recompot-enqueue-reports',
  '* * * * *',
  $$select recompot_internal.enqueue_reports();$$
);
