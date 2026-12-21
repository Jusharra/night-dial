-- The artist record is the identity shared by the existing catalog and future workspaces.
create table public.artist_workspaces (
 artist_id bigint primary key references public.studio_records(id) on delete restrict,
 slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
 created_at timestamptz not null default now()
);
alter table public.artist_workspaces enable row level security;
revoke all on public.artist_workspaces from public, anon, authenticated;
grant select,insert,update on public.artist_workspaces to authenticated;
create policy artist_workspace_owner on public.artist_workspaces for all to authenticated
 using ((select night_private.is_owner())) with check ((select night_private.is_owner()));

insert into public.artist_workspaces(artist_id,slug)
select id,trim(both '-' from regexp_replace(lower(data->>'Name'),'[^a-z0-9]+','-','g'))
from public.studio_records where kind='Artists';

create function night_private.ensure_artist_workspace() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 if new.kind='Artists' then
   insert into public.artist_workspaces(artist_id,slug)
   values(new.id,coalesce(nullif(trim(both '-' from regexp_replace(lower(new.data->>'Name'),'[^a-z0-9]+','-','g')),''),'artist')||'-'||new.id)
   on conflict(artist_id) do nothing;
 end if;
 return new;
end
$$;
revoke all on function night_private.ensure_artist_workspace() from public, anon;
grant execute on function night_private.ensure_artist_workspace() to authenticated;
create trigger create_artist_workspace after insert on public.studio_records
for each row execute function night_private.ensure_artist_workspace();

alter table public.studio_records add column artist_id bigint references public.artist_workspaces(artist_id);
alter table public.studio_records add column release_id bigint references public.studio_records(id);
alter table public.studio_records add column license_id bigint references public.studio_records(id);
alter table public.studio_records add constraint record_artist_unique unique(artist_id,id);
create index studio_records_artist_idx on public.studio_records(artist_id);
create index studio_records_release_idx on public.studio_records(release_id);
create index studio_records_license_idx on public.studio_records(license_id);

create function night_private.link_record_artist() returns trigger
language plpgsql security invoker set search_path='' as $$
declare release_artist bigint; license_artist bigint;
begin
 if new.kind='Artists' then
   new.artist_id=null; new.release_id=null; new.license_id=null;
   return new;
 end if;
 new.artist_id=nullif(new.data->>'Artist','')::bigint;
 new.release_id=nullif(new.data->>'Release','')::bigint;
 new.license_id=nullif(new.data->>'License','')::bigint;
 if new.release_id is not null then
   select artist_id into strict release_artist from public.studio_records where id=new.release_id and kind='Releases';
 end if;
 if new.license_id is not null then
   select artist_id into strict license_artist from public.studio_records where id=new.license_id and kind='Licenses';
 end if;
 if (new.artist_id is not null and release_artist is not null and new.artist_id<>release_artist)
    or (new.artist_id is not null and license_artist is not null and new.artist_id<>license_artist)
    or (release_artist is not null and license_artist is not null and release_artist<>license_artist) then
   raise exception 'The artist, release and license must belong to the same workspace';
 end if;
 new.artist_id=coalesce(new.artist_id,release_artist,license_artist);
 return new;
end
$$;
revoke all on function night_private.link_record_artist() from public, anon;
grant execute on function night_private.link_record_artist() to authenticated;
-- Existing release references are linked without inventing a catalog revision.
alter table public.studio_records disable trigger studio_history;
update public.studio_records set artist_id=nullif(data->>'Artist','')::bigint where kind<>'Artists';
alter table public.studio_records enable trigger studio_history;
create trigger link_record_artist before insert or update of data on public.studio_records
for each row execute function night_private.link_record_artist();

create table public.artist_assets (
 id uuid primary key,
 artist_id bigint not null references public.artist_workspaces(artist_id),
 source_path text not null,
 filename text not null,
 mime text not null,
 bytes bigint not null check(bytes>=0),
 sha256 text not null check(sha256 ~ '^[0-9a-f]{64}$'),
 backup_state text not null check(backup_state in ('Pending','BackedUp','LocalOnly')),
 storage_parts jsonb not null default '[]' check(jsonb_typeof(storage_parts)='array'),
 created_at timestamptz not null default now(),
 unique(artist_id,id),
 unique(artist_id,source_path,sha256)
);
create index artist_assets_artist_idx on public.artist_assets(artist_id);

create table public.movement_shots (
 artist_id bigint not null references public.artist_workspaces(artist_id),
 shot_no integer not null check(shot_no>0),
 direction jsonb not null check(jsonb_typeof(direction)='object'),
 prompt text not null,
 state text not null check(state in ('Draft','Ready','Queued','Submitting','Rendering','Downloading','Review','Approved','Check provider')),
 frame_asset_id uuid,
 video_asset_id uuid,
 provider_job jsonb,
 issue text,
 updated_at timestamptz not null default now(),
 primary key(artist_id,shot_no),
 foreign key(artist_id,frame_asset_id) references public.artist_assets(artist_id,id),
 foreign key(artist_id,video_asset_id) references public.artist_assets(artist_id,id)
);
create index movement_frame_idx on public.movement_shots(artist_id,frame_asset_id);
create index movement_video_idx on public.movement_shots(artist_id,video_asset_id);

create table public.movement_history (
 id bigint generated by default as identity primary key,
 artist_id bigint not null,
 shot_no integer not null,
 action text not null,
 occurred_at timestamptz not null,
 detail text,
 foreign key(artist_id,shot_no) references public.movement_shots(artist_id,shot_no)
);
create index movement_history_shot_idx on public.movement_history(artist_id,shot_no);

create table public.artist_jobs (
 id bigint generated by default as identity primary key,
 artist_id bigint not null references public.artist_workspaces(artist_id),
 shot_no integer,
 action text not null,
 details jsonb not null default '{}',
 due_at timestamptz,
 state text not null,
 result_asset_id uuid,
 result_message text,
 created_at timestamptz not null default now(),
 foreign key(artist_id,shot_no) references public.movement_shots(artist_id,shot_no),
 foreign key(artist_id,result_asset_id) references public.artist_assets(artist_id,id)
);
create index artist_jobs_shot_idx on public.artist_jobs(artist_id,shot_no);
create index artist_jobs_asset_idx on public.artist_jobs(artist_id,result_asset_id);

create table public.release_assets (
 artist_id bigint not null,
 release_id bigint not null,
 asset_id uuid not null,
 purpose text not null,
 primary key(release_id,asset_id),
 foreign key(artist_id,release_id) references public.studio_records(artist_id,id),
 foreign key(artist_id,asset_id) references public.artist_assets(artist_id,id)
);
create index release_assets_asset_idx on public.release_assets(artist_id,asset_id);
create index release_assets_release_idx on public.release_assets(artist_id,release_id);
create index movement_shots_artist_idx on public.movement_shots(artist_id);

do $$
declare relation text;
begin
 foreach relation in array array['artist_assets','movement_shots','movement_history','artist_jobs','release_assets'] loop
   execute format('alter table public.%I enable row level security',relation);
   execute format('revoke all on public.%I from public, anon, authenticated',relation);
   execute format('grant select,insert,update on public.%I to authenticated',relation);
   execute format('create policy owner_access on public.%I for all to authenticated using ((select night_private.is_owner())) with check ((select night_private.is_owner()))',relation);
 end loop;
end $$;
grant usage,select on sequence public.movement_history_id_seq,public.artist_jobs_id_seq to authenticated;

-- Private binary archives hold exact byte parts for originals over 48 MB.
insert into storage.buckets(id,name,public,allowed_mime_types)
values('studio-backups','studio-backups',false,array['application/octet-stream']);
create policy night_backup_read on storage.objects for select to authenticated
 using (bucket_id='studio-backups' and (select night_private.is_owner()));
create policy night_backup_upload on storage.objects for insert to authenticated
 with check (bucket_id='studio-backups' and (select night_private.is_owner()));
