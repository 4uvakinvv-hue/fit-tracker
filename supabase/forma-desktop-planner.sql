-- Additive calendar: separate from session facts and coach_workout_plans.
create table if not exists public.forma_trainer_links (
 trainer_id uuid not null references auth.users(id) on delete cascade,
 member_id uuid not null references auth.users(id) on delete cascade,
 status text not null default 'pending' check(status in ('pending','accepted')),
 share_curator boolean not null default false,
 created_at timestamptz not null default now(),
 primary key(trainer_id, member_id),
 check(trainer_id<>member_id), check(status='accepted' or not share_curator)
);
alter table public.forma_trainer_links enable row level security;
revoke all on public.forma_trainer_links from anon, authenticated;
grant select,insert,delete on public.forma_trainer_links to authenticated;
grant update(status,share_curator) on public.forma_trainer_links to authenticated;
grant all on public.forma_trainer_links to service_role;
create index if not exists forma_trainer_links_member on public.forma_trainer_links(member_id);
create policy forma_links_parties_read on public.forma_trainer_links for select to authenticated using ((select auth.uid()) in (trainer_id,member_id));
create policy forma_links_trainer_invites on public.forma_trainer_links for insert to authenticated with check (trainer_id=(select auth.uid()) and status='pending' and not share_curator);
create policy forma_links_member_consent on public.forma_trainer_links for update to authenticated using (member_id=(select auth.uid())) with check(member_id=(select auth.uid()));
create policy forma_links_parties_revoke on public.forma_trainer_links for delete to authenticated using ((select auth.uid()) in (trainer_id,member_id));
-- WGS84 [longitude,latitude] ordered route points.
create table if not exists public.forma_activity_plans (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 author_id uuid not null references auth.users(id) on delete cascade,
 planned_on date not null,
 activity_type text not null check(activity_type in ('gym','bike','run','hike','walk','workout','combat','crossfit','moto','flaneuring','other')),
 title text not null check(length(btrim(title)) between 1 and 150),
 duration_minutes integer check(duration_minutes between 1 and 10080),
 notes text not null default '' check(length(notes)<=8000),
 exercises jsonb not null default '[]'::jsonb check(jsonb_typeof(exercises)='array' and jsonb_array_length(exercises)<=60),
 route_points jsonb not null default '[]'::jsonb check(jsonb_typeof(route_points)='array' and jsonb_array_length(route_points)<=5000),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index if not exists forma_activity_plans_user_date on public.forma_activity_plans(user_id,planned_on);
create index if not exists forma_activity_plans_author on public.forma_activity_plans(author_id);
alter table public.forma_activity_plans enable row level security;
revoke all on public.forma_activity_plans from anon,authenticated;
grant select,insert,delete on public.forma_activity_plans to authenticated;
grant update(planned_on,activity_type,title,duration_minutes,notes,exercises,route_points,updated_at) on public.forma_activity_plans to authenticated;
grant all on public.forma_activity_plans to service_role;
create policy forma_calendar_read on public.forma_activity_plans for select to authenticated using (user_id=(select auth.uid()) or exists(select 1 from public.forma_trainer_links l where l.trainer_id=(select auth.uid()) and l.member_id=forma_activity_plans.user_id and l.status='accepted'));
create policy forma_calendar_insert on public.forma_activity_plans for insert to authenticated with check(author_id=(select auth.uid()) and (user_id=(select auth.uid()) or exists(select 1 from public.forma_trainer_links l where l.trainer_id=(select auth.uid()) and l.member_id=forma_activity_plans.user_id and l.status='accepted')));
create policy forma_calendar_update on public.forma_activity_plans for update to authenticated
 using (user_id=(select auth.uid()) or (author_id=(select auth.uid()) and exists(select 1 from public.forma_trainer_links l where l.trainer_id=(select auth.uid()) and l.member_id=forma_activity_plans.user_id and l.status='accepted')))
 with check (user_id=(select auth.uid()) or (author_id=(select auth.uid()) and exists(select 1 from public.forma_trainer_links l where l.trainer_id=(select auth.uid()) and l.member_id=forma_activity_plans.user_id and l.status='accepted')));
create policy forma_calendar_delete on public.forma_activity_plans for delete to authenticated using (user_id=(select auth.uid()) or (author_id=(select auth.uid()) and exists(select 1 from public.forma_trainer_links l where l.trainer_id=(select auth.uid()) and l.member_id=forma_activity_plans.user_id and l.status='accepted')));
create table if not exists public.forma_personal_details (
 user_id uuid primary key references auth.users(id) on delete cascade,
 height_cm numeric check(height_cm between 50 and 260),
 birth_date date check(birth_date<=current_date),
 goals text not null default '' check(length(goals)<=4000),
 about text not null default '' check(length(about)<=4000),
 updated_at timestamptz not null default now()
);
alter table public.forma_personal_details enable row level security;
revoke all on public.forma_personal_details from anon,authenticated;
grant select,insert,update,delete on public.forma_personal_details to authenticated;
grant all on public.forma_personal_details to service_role;
create policy forma_personal_read on public.forma_personal_details for select to authenticated using (user_id=(select auth.uid()));
create policy forma_personal_insert on public.forma_personal_details for insert to authenticated with check (user_id=(select auth.uid()));
create policy forma_personal_update on public.forma_personal_details for update to authenticated using (user_id=(select auth.uid())) with check (user_id=(select auth.uid()));
create policy forma_personal_delete on public.forma_personal_details for delete to authenticated using (user_id=(select auth.uid()));
create policy forma_reports_explicit_trainer_consent on public.forma100_daily_reports for select to authenticated using(exists(select 1 from public.forma_trainer_links l where l.trainer_id=(select auth.uid()) and l.member_id=forma100_daily_reports.user_id and l.status='accepted' and l.share_curator));
