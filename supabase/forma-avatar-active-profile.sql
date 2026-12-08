-- Keep the existing bucket/path checks; do not allow a stale token to recreate
-- an avatar after authorized account deletion has removed its profile.
begin;
drop policy if exists forma_avatars_insert on storage.objects;
create policy forma_avatars_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'forma-avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and name ~ '^[a-f0-9-]{36}/avatar-[a-f0-9-]{36}\.webp$'
    and exists (select from public.profiles as p where p.id = (select auth.uid()))
  );
commit;
