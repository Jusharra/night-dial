-- Apply to a new Night Dial project only. Empty owner list denies all access.
create schema night_private;
revoke all on schema night_private from public, anon, authenticated;
create table night_private.owner (
  singleton boolean primary key default true check (singleton),
  email text not null check (email = lower(trim(email)) and position('@' in email)>1)
);
alter table night_private.owner enable row level security;

create function night_private.is_owner() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from auth.users u join night_private.owner o on lower(u.email)=o.email
    where u.id=auth.uid() and u.email_confirmed_at is not null
      and u.deleted_at is null and (u.banned_until is null or u.banned_until < now())
  );
$$;
revoke all on function night_private.is_owner() from public, anon;
grant usage on schema night_private to authenticated;
grant execute on function night_private.is_owner() to authenticated;

create table public.studio_records (
 id bigint generated always as identity primary key,
 kind text not null check (kind in ('Artists','Releases','Licenses','Distribution','Income','Events','Contacts')),
 data jsonb not null check (jsonb_typeof(data)='object' and data <> '{}' and octet_length(data::text)<100000),
 rev integer not null default 1,
 updated_at timestamptz not null default now(),
 constraint valid_license check (kind <> 'Licenses' or
   (coalesce(trim(data->>'Licensee'),'') <> '' and data->>'Start' is not null and data->>'Expiry' is not null
     and (data->>'Start')::date <= (data->>'Expiry')::date)),
 constraint rights_required check (kind <> 'Releases' or data->>'Status' is distinct from 'Approved'
    or coalesce(trim(data->>'Evidence'),'') <> ''),
 constraint full_set_duration check (kind <> 'Releases' or data->>'Status' is distinct from 'Approved'
    or coalesce(data->>'Format','')='Promo' or coalesce((data->>'Seconds')::integer,0)>=3600)
);
create table night_private.history (
 record_id bigint references public.studio_records(id), rev integer, data jsonb not null,
 changed_at timestamptz not null default now(), changed_by uuid,
 primary key(record_id, rev)
);
alter table night_private.history enable row level security;
create function night_private.revise() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into night_private.history(record_id,rev,data,changed_by) values(old.id,old.rev,old.data,auth.uid());
 new.rev=old.rev+1;
 new.updated_at=now();
 return new;
end;
$$;
revoke all on function night_private.revise() from public, anon, authenticated;
create trigger studio_history before update on public.studio_records for each row execute function night_private.revise();
alter table public.studio_records enable row level security;
revoke all on public.studio_records from public, anon, authenticated;
grant select,insert(kind,data),update(data) on public.studio_records to authenticated;
create policy studio_owner on public.studio_records for all to authenticated
 using ((select night_private.is_owner())) with check ((select night_private.is_owner()));

insert into public.studio_records(kind,data) values
 ('Artists','{"Name":"Sol Vale","Genre":"Deep house","Show":"Last Train","Portrait":"sol.png"}'),
 ('Artists','{"Name":"Moss Reed","Genre":"Jazz beats","Show":"Window Seat"}'),
 ('Artists','{"Name":"Ivy Relay","Genre":"Broken beats","Show":"Shift Change"}'),
 ('Artists','{"Name":"Oren Clay","Genre":"Percussive soul","Show":"Long Table"}'),
 ('Artists','{"Name":"Nia Prism","Genre":"Synth funk","Show":"First Light"}'),
 ('Releases','{"Title":"Last Train","Artist":"1","Format":"Promo","Seconds":"128","Status":"Review","Video":"last-train.mp4","BPM":"120"}');

insert into storage.buckets(id,name,public,allowed_mime_types) values
 ('studio-assets','studio-assets',false,array['image/jpeg','image/png','audio/mpeg','audio/wav','audio/x-wav','video/mp4']);
create policy night_read on storage.objects for select to authenticated
 using (bucket_id='studio-assets' and (select night_private.is_owner()));
create policy night_upload on storage.objects for insert to authenticated
 with check (bucket_id='studio-assets' and (select night_private.is_owner()));
