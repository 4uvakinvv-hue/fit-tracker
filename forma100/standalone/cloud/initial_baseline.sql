-- Applied additively to existing FORMA Supabase. Seed personal data separately, never in source control.
create table public.forma100_baselines (
 user_id uuid primary key references auth.users(id) on delete cascade,
 measured_on date not null,
 weight_kg numeric(5,2) not null check (weight_kg > 0 and weight_kg <= 500),
 source text not null check (source in ('FatSecret','manual')),
 recorded_at timestamptz not null default now()
);
alter table public.forma100_baselines enable row level security;
revoke all on table public.forma100_baselines from public, anon, authenticated;
grant select on table public.forma100_baselines to authenticated;
grant select,insert,update,delete on table public.forma100_baselines to service_role;
create policy forma100_baseline_read_own on public.forma100_baselines for select to authenticated using ((select auth.uid())=user_id);
comment on table public.forma100_baselines is 'Immutable client-readable initial weight for the first active FORMA 100% MVP challenge; reset only by explicit owner decision. Not a daily diary.';
