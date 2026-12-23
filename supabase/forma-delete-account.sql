-- Install before deploying the delete-account Edge Function.
-- The hard delete in GoTrue remains the transaction boundary for relational cleanup.
begin;
create or replace function private.forma_cleanup_deleted_account()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- These admin notifications may have copied names/email with no FK to their subject.
  delete from public.admin_notifications as n
    where n.source_id = old.id
       or (old.email is not null and pg_catalog.lower(n.member_email) = pg_catalog.lower(old.email))
       or (n.type = 'trainer_request' and exists (
           select from public.trainer_requests as r where r.id = n.source_id and r.user_id = old.id));
  -- Keep other members' grants, but clear the departing staffer's FK.
  update public.coach_memberships set granted_by = null where granted_by = old.id;
  return old;
end;
$$;
revoke all on function private.forma_cleanup_deleted_account() from public, anon, authenticated, service_role;
drop trigger if exists forma_cleanup_deleted_account_before_delete on auth.users;
create trigger forma_cleanup_deleted_account_before_delete
  before delete on auth.users for each row execute function private.forma_cleanup_deleted_account();
commit;
