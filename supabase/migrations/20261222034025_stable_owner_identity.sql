-- The sole owner's authorization follows the immutable Supabase Auth user ID.
alter table night_private.owner add column user_id uuid references auth.users(id) on delete restrict;
update night_private.owner o set user_id=u.id from auth.users u where lower(u.email)=o.email;
alter table night_private.owner alter column user_id set not null;
alter table night_private.owner add constraint owner_user_unique unique(user_id);
create or replace function night_private.is_owner() returns boolean
language sql stable security definer set search_path='' as $$
  select exists (
    select 1 from auth.users u join night_private.owner o on u.id=o.user_id
    where u.id=auth.uid() and u.email_confirmed_at is not null
      and u.deleted_at is null and (u.banned_until is null or u.banned_until<now())
  );
$$;
revoke all on function night_private.is_owner() from public,anon;
grant execute on function night_private.is_owner() to authenticated,service_role;
create function night_private.sync_owner_email() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.email is not null and new.email_confirmed_at is not null then
   update night_private.owner set email=lower(trim(new.email)) where user_id=new.id;
 end if;
 return new;
end
$$;
revoke all on function night_private.sync_owner_email() from public,anon,authenticated;
create trigger night_dial_owner_email_change after update of email,email_confirmed_at on auth.users
for each row when (old.email is distinct from new.email or old.email_confirmed_at is distinct from new.email_confirmed_at)
execute function night_private.sync_owner_email();
