-- Scene references and versioned performances are private to the artist workspace.
alter table public.artist_assets add column deletion_pending boolean not null default false;
create table public.artist_scene_profiles (
 artist_id bigint not null references public.artist_workspaces(artist_id),
 room integer not null check(room between 0 and 11),
 look text not null default '' check(length(look)<=1200),
 reference_asset_id uuid,
 updated_at timestamptz not null default now(),
 primary key(artist_id,room),
 foreign key(artist_id,reference_asset_id) references public.artist_assets(artist_id,id)
);
create table public.artist_scene_frames (
 artist_id bigint not null references public.artist_workspaces(artist_id),
 room integer not null check(room between 0 and 11),
 angle integer not null check(angle between 0 and 2),
 asset_id uuid not null,
 approved boolean not null default false,
 created_at timestamptz not null default now(),
 primary key(artist_id,room,angle,asset_id),
 foreign key(artist_id,asset_id) references public.artist_assets(artist_id,id)
);
create table public.movement_takes (
 artist_id bigint not null,
 shot_no integer not null,
 asset_id uuid not null,
 frame_asset_id uuid,
 direction jsonb not null check(jsonb_typeof(direction)='object'),
 prompt text not null,
 status text not null check(status in ('Review','Approved','Superseded','Rejected','Deleting')),
 created_at timestamptz not null default now(),
 primary key(artist_id,shot_no,asset_id),
 foreign key(artist_id,shot_no) references public.movement_shots(artist_id,shot_no),
 foreign key(artist_id,asset_id) references public.artist_assets(artist_id,id),
 foreign key(artist_id,frame_asset_id) references public.artist_assets(artist_id,id)
);
create unique index one_approved_movement_take on public.movement_takes(artist_id,shot_no) where status='Approved';
create index movement_take_asset_idx on public.movement_takes(artist_id,asset_id);
create index scene_frame_asset_idx on public.artist_scene_frames(artist_id,asset_id);
create unique index scene_frame_active_job on public.artist_jobs(artist_id,shot_no)
where action='Scene frame' and state in ('Queued','Submitting','Rendering','Downloading','Storage required');

do $$
declare relation text;
begin
 foreach relation in array array['artist_scene_profiles','artist_scene_frames','movement_takes'] loop
   execute format('alter table public.%I enable row level security',relation);
   execute format('revoke all on public.%I from public,anon,authenticated',relation);
   execute format('grant select on public.%I to authenticated',relation);
   execute format('grant select,insert,update,delete on public.%I to service_role',relation);
   execute format('create policy owner_read on public.%I for select to authenticated using ((select night_private.is_owner()))',relation);
 end loop;
end $$;

-- Preserve the imported artist's existing scene assignments, including legacy directions.
update public.movement_shots
set direction=direction||jsonb_build_object('room',array_position(array['tokyo loft','bangkok rooftop','seoul lounge','chicago warehouse','bali shore','atlanta listening room','osaka record shop','paris café','mediterranean deck','downtown loft','island terrace','after-hours club'],lower(direction->>'location'))-1)
where not direction ? 'room' and lower(direction->>'location')=any(array['tokyo loft','bangkok rooftop','seoul lounge','chicago warehouse','bali shore','atlanta listening room','osaka record shop','paris café','mediterranean deck','downtown loft','island terrace','after-hours club']);
insert into public.artist_scene_frames(artist_id,room,angle,asset_id,approved)
select distinct s.artist_id,(s.direction->>'room')::integer,(s.direction->>'angle')::integer,s.frame_asset_id,true
from public.movement_shots s join public.artist_assets a on a.id=s.frame_asset_id and a.artist_id=s.artist_id
where s.direction->>'room' ~ '^([0-9]|1[01])$' and s.direction->>'angle' ~ '^[0-2]$'
and s.state in ('Ready','Approved','Review','Queued','Rendering','Downloading','Check provider') and a.backup_state='BackedUp' and a.mime like 'image/%'
and (a.media_role<>'Reference' or (s.direction->>'angle')::integer=0)
on conflict do nothing;
insert into public.artist_scene_profiles(artist_id,room,reference_asset_id)
select distinct f.artist_id,f.room,(select a.id from public.artist_assets a where a.artist_id=f.artist_id and a.media_role='Reference' and a.backup_state='BackedUp' order by a.created_at limit 1)
from public.artist_scene_frames f on conflict do nothing;
insert into public.movement_takes(artist_id,shot_no,asset_id,frame_asset_id,direction,prompt,status)
select artist_id,shot_no,video_asset_id,frame_asset_id,direction,prompt,case when state='Approved' then 'Approved' else 'Review' end
from public.movement_shots where video_asset_id is not null and state in ('Review','Approved') on conflict do nothing;

-- Every completed/imported take is captured with its actual frame and direction.
create function night_private.capture_movement_take() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.video_asset_id is null or new.state not in ('Review','Approved') then return new; end if;
 insert into public.movement_takes(artist_id,shot_no,asset_id,frame_asset_id,direction,prompt,status)
 values(new.artist_id,new.shot_no,new.video_asset_id,new.frame_asset_id,new.direction,new.prompt,'Review') on conflict do nothing;
 if new.state='Approved' then
   if exists(select 1 from public.movement_takes where artist_id=new.artist_id and shot_no=new.shot_no and asset_id=new.video_asset_id and status='Deleting') then raise exception 'This take is being removed'; end if;
   update public.movement_takes set status='Superseded' where artist_id=new.artist_id and shot_no=new.shot_no and status='Approved' and asset_id<>new.video_asset_id;
   update public.movement_takes set status='Approved' where artist_id=new.artist_id and shot_no=new.shot_no and asset_id=new.video_asset_id;
 end if;
 return new;
end $$;
revoke all on function night_private.capture_movement_take() from public,anon,authenticated;
create trigger capture_movement_take after insert or update of video_asset_id,state on public.movement_shots
for each row execute function night_private.capture_movement_take();

-- Restore a verified earlier take for review; owner still decides whether to approve it.
with recovered as (
 update public.movement_shots s set state='Review',video_asset_id=a.id,provider_job=null,issue=null,updated_at=now()
 from public.artist_assets a join public.studio_records r on r.id=a.artist_id and r.kind='Artists' and r.data->>'Name'='Sol Vale'
 where s.shot_no=1 and s.state='Ready' and s.video_asset_id is null and s.direction->>'label'='EQ turn'
 and a.artist_id=s.artist_id and a.filename='sol-vale-08.mp4' and a.media_role='Movement clip' and a.backup_state='BackedUp'
 returning s.artist_id,s.shot_no
)
insert into public.movement_history(artist_id,shot_no,action,occurred_at,detail)
select artist_id,shot_no,'Review',now(),'Recovered existing verified EQ take for owner review' from recovered;
insert into public.movement_takes(artist_id,shot_no,asset_id,frame_asset_id,direction,prompt,status)
select s.artist_id,s.shot_no,a.id,s.frame_asset_id,s.direction,s.prompt,'Superseded'
from public.movement_shots s join public.studio_records r on r.id=s.artist_id and r.kind='Artists' and r.data->>'Name'='Sol Vale'
join public.artist_assets a on a.artist_id=s.artist_id and a.filename='sol-vale-08.mp4' and a.media_role='Movement clip' and a.backup_state='BackedUp'
where s.shot_no=1 and s.direction->>'label'='EQ turn' and s.video_asset_id is not null and s.video_asset_id<>a.id
on conflict do nothing;

create function public.choose_movement_take(p_artist bigint,p_shot integer,p_asset uuid) returns public.movement_shots
language plpgsql security invoker set search_path='' as $$
declare s public.movement_shots; t public.movement_takes;
begin
 select * into strict s from public.movement_shots where artist_id=p_artist and shot_no=p_shot for update;
 if s.state not in ('Draft','Ready','Review','Approved') then raise exception 'Wait for the active movement job'; end if;
 select * into strict t from public.movement_takes where artist_id=p_artist and shot_no=p_shot and asset_id=p_asset for update;
 if t.status='Deleting' or not exists(select 1 from public.artist_assets where artist_id=p_artist and id=p_asset and backup_state='BackedUp' and mime='video/mp4') then raise exception 'The take has no verified available backup'; end if;
 update public.movement_shots set direction=t.direction,prompt=t.prompt,frame_asset_id=t.frame_asset_id,video_asset_id=t.asset_id,state='Approved',provider_job=null,issue=null,updated_at=now()
 where artist_id=p_artist and shot_no=p_shot returning * into s;
 insert into public.movement_history(artist_id,shot_no,action,occurred_at,detail) values(p_artist,p_shot,'Approved',now(),'Selected take '||p_asset::text);
 return s;
end $$;
create function public.reject_movement_take(p_artist bigint,p_shot integer,p_asset uuid) returns public.movement_shots
language plpgsql security invoker set search_path='' as $$
declare s public.movement_shots;
begin
 select * into strict s from public.movement_shots where artist_id=p_artist and shot_no=p_shot for update;
 if s.state not in ('Draft','Ready','Review','Approved') then raise exception 'Wait for the active movement job'; end if;
 update public.movement_takes set status='Rejected' where artist_id=p_artist and shot_no=p_shot and asset_id=p_asset and status<>'Deleting';
 if not found then raise exception 'Take unavailable'; end if;
 if s.video_asset_id=p_asset then
  update public.movement_shots set state='Draft',video_asset_id=null,provider_job=null,issue=null,updated_at=now() where artist_id=p_artist and shot_no=p_shot returning * into s;
 end if;
 insert into public.movement_history(artist_id,shot_no,action,occurred_at,detail) values(p_artist,p_shot,'Rejected',now(),'Rejected take '||p_asset::text);
 return s;
end $$;
create function public.claim_movement_take_delete(p_artist bigint,p_shot integer,p_asset uuid) returns void
language plpgsql security invoker set search_path='' as $$
begin
 perform 1 from public.movement_shots where artist_id=p_artist and shot_no=p_shot for update;
 if exists(select 1 from public.movement_shots where artist_id=p_artist and (video_asset_id=p_asset or frame_asset_id=p_asset))
 or exists(select 1 from public.release_assets where artist_id=p_artist and asset_id=p_asset)
 or exists(select 1 from public.studio_records where artist_id=p_artist and coalesce(data->>'Archived','false')<>'true' and data::text like '%'||p_asset::text||'%')
 or exists(select 1 from public.movement_takes where artist_id=p_artist and asset_id=p_asset and shot_no<>p_shot)
 or exists(select 1 from public.artist_jobs where artist_id=p_artist and state in ('Queued','Submitting','Rendering','Downloading','Storage required','Awaiting encoder','Check provider') and (result_asset_id=p_asset or details::text like '%'||p_asset::text||'%'))
 then raise exception 'This take is used by a movement, release or active job'; end if;
 update public.movement_takes set status='Deleting' where artist_id=p_artist and shot_no=p_shot and asset_id=p_asset and status in ('Rejected','Superseded','Deleting');
 if not found then raise exception 'Reject or replace this take before deleting it'; end if;
 update public.artist_assets set deletion_pending=true,backup_state='Pending' where artist_id=p_artist and id=p_asset;
end $$;
create function public.finish_movement_take_delete(p_artist bigint,p_shot integer,p_asset uuid) returns void
language plpgsql security invoker set search_path='' as $$
begin
 perform public.claim_movement_take_delete(p_artist,p_shot,p_asset);
 update public.artist_jobs set result_asset_id=null,result_message='Owner removed this retired take' where artist_id=p_artist and result_asset_id=p_asset;
 delete from public.movement_takes where artist_id=p_artist and shot_no=p_shot and asset_id=p_asset and status='Deleting';
 delete from public.artist_assets where artist_id=p_artist and id=p_asset;
 insert into public.movement_history(artist_id,shot_no,action,occurred_at,detail) values(p_artist,p_shot,'Deleted',now(),'Deleted take '||p_asset::text);
end $$;
revoke all on function public.choose_movement_take(bigint,integer,uuid),public.reject_movement_take(bigint,integer,uuid),public.claim_movement_take_delete(bigint,integer,uuid),public.finish_movement_take_delete(bigint,integer,uuid) from public,anon,authenticated;
grant execute on function public.choose_movement_take(bigint,integer,uuid),public.reject_movement_take(bigint,integer,uuid),public.claim_movement_take_delete(bigint,integer,uuid),public.finish_movement_take_delete(bigint,integer,uuid) to service_role;

create function public.detach_release_video(p_artist bigint,p_release bigint,p_rev integer) returns uuid[]
language plpgsql security invoker set search_path='' as $$
declare ids uuid[];
begin
 perform 1 from public.studio_records where artist_id=p_artist and id=p_release and kind='Releases' and rev=p_rev for update;
 if not found then raise exception 'The release changed; refresh it'; end if;
 if exists(select 1 from public.artist_jobs where artist_id=p_artist and action='Export' and details->>'release_id'=p_release::text and state in ('Queued','Submitting','Rendering','Downloading','Storage required')) then raise exception 'Wait for or cancel the active export'; end if;
 select coalesce(array_agg(asset_id),array[]::uuid[]) into ids from public.release_assets where artist_id=p_artist and release_id=p_release and purpose='video';
 update public.studio_records set data=(data-array['Video','MasterReady','WebsitePublished','WebsitePublishedAt','YouTubeId','YouTubeUrl','PremiereAt'])||jsonb_build_object('Status',case when data ? 'PlanShots' then 'Draft' else 'Hold' end,'PlanQueued','false') where artist_id=p_artist and id=p_release;
 delete from public.release_assets where artist_id=p_artist and release_id=p_release and purpose='video';
 return ids;
end $$;
create function public.claim_video_asset_delete(p_artist bigint,p_asset uuid) returns void
language plpgsql security invoker set search_path='' as $$
begin
 perform 1 from public.artist_assets where artist_id=p_artist and id=p_asset and mime='video/mp4' and media_role in ('Set','Promo','Source') for update;
 if not found then raise exception 'Use the movement take controls for reusable footage'; end if;
 if exists(select 1 from public.release_assets where artist_id=p_artist and asset_id=p_asset)
 or exists(select 1 from public.movement_shots where artist_id=p_artist and (video_asset_id=p_asset or frame_asset_id=p_asset))
 or exists(select 1 from public.movement_takes where artist_id=p_artist and asset_id=p_asset)
 or exists(select 1 from public.studio_records where artist_id=p_artist and coalesce(data->>'Archived','false')<>'true' and data::text like '%'||p_asset::text||'%')
 or exists(select 1 from public.artist_jobs where artist_id=p_artist and state in ('Queued','Submitting','Rendering','Downloading','Storage required','Awaiting encoder','Check provider') and (result_asset_id=p_asset or details::text like '%'||p_asset::text||'%'))
 then raise exception 'This video is still used by a release, movement or active job'; end if;
 update public.artist_assets set deletion_pending=true,backup_state='Pending' where artist_id=p_artist and id=p_asset;
end $$;
create function public.finish_video_asset_delete(p_artist bigint,p_asset uuid) returns void
language plpgsql security invoker set search_path='' as $$
begin
 perform public.claim_video_asset_delete(p_artist,p_asset);
 update public.artist_jobs set result_asset_id=null,result_message='Owner removed this video' where artist_id=p_artist and result_asset_id=p_asset;
 delete from public.artist_assets where artist_id=p_artist and id=p_asset;
end $$;
revoke all on function public.detach_release_video(bigint,bigint,integer),public.claim_video_asset_delete(bigint,uuid),public.finish_video_asset_delete(bigint,uuid) from public,anon,authenticated;
grant execute on function public.detach_release_video(bigint,bigint,integer),public.claim_video_asset_delete(bigint,uuid),public.finish_video_asset_delete(bigint,uuid) to service_role;
