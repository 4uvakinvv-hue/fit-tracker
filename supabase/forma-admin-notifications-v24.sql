-- FORMA 2.4: personal administrator notification for a new FORMA 100% enrollment.
-- Existing new-user and trainer request notifications and RLS remain intact.
alter table public.admin_notifications drop constraint admin_notifications_type_check;
alter table public.admin_notifications add constraint admin_notifications_type_check
  check (type in ('new_user','trainer_request','forma100_request'));

create or replace function private.forma_notify_boss_forma100_join()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.admin_notifications(recipient_user_id,type,title,member_name,source_id)
  select b.user_id,'forma100_request','Новый участник FORMA 100%',
         coalesce(p.name,'Участник'),new.user_id
  from public.boss_users b
  left join public.profiles p on p.id=new.user_id
  where b.user_id<>new.user_id
  on conflict do nothing;
  return new;
end;
$$;
revoke all on function private.forma_notify_boss_forma100_join() from public,anon,authenticated;
drop trigger if exists notify_boss_forma100_join_after_insert on public.forma100_baselines;
create trigger notify_boss_forma100_join_after_insert
  after insert on public.forma100_baselines for each row
  execute function private.forma_notify_boss_forma100_join();

do $$
begin
  if exists (select 1 from pg_publication where pubname='supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='admin_notifications') then
    alter publication supabase_realtime add table public.admin_notifications;
  end if;
end
$$;
