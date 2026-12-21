-- Hosted job claim, encrypted provider configuration, and Supabase Cron.
create extension if not exists pg_cron;
create extension if not exists pg_net;
create table night_private.hosted_worker (
 singleton boolean primary key default true check(singleton),
 lease_until timestamptz not null default '-infinity'
);
alter table night_private.hosted_worker enable row level security;
revoke all on night_private.hosted_worker from public,anon,authenticated;
grant select,update on night_private.hosted_worker to service_role;
insert into night_private.hosted_worker(singleton) values(true);

create function public.studio_claim_worker() returns boolean
language sql security invoker set search_path='' as $$
 with claimed as (
  update night_private.hosted_worker set lease_until=now()+interval '140 seconds'
  where singleton and lease_until<now() returning singleton
 ) select exists(select 1 from claimed)
$$;
create function public.studio_release_worker() returns void
language sql security invoker set search_path='' as $$
 update night_private.hosted_worker set lease_until='-infinity' where singleton
$$;
revoke all on function public.studio_claim_worker(),public.studio_release_worker() from public,anon,authenticated;
grant execute on function public.studio_claim_worker(),public.studio_release_worker() to service_role;

grant usage on schema vault to service_role;
grant select on vault.secrets,vault.decrypted_secrets to service_role;
grant execute on function vault.create_secret(text,text,text,uuid),vault.update_secret(uuid,text,text,text,uuid) to service_role;

create function public.studio_get_secret(p_name text) returns text
language sql stable security invoker set search_path='' as $$
 select decrypted_secret from vault.decrypted_secrets
 where name='night-dial-'||p_name and p_name in ('FAL_KEY','ELEVENLABS_API_KEY','WORKER_TOKEN')
$$;
create function public.studio_set_secret(p_name text,p_value text) returns void
language plpgsql security invoker set search_path='' as $$
declare secret_uuid uuid;
begin
 if p_name not in ('FAL_KEY','ELEVENLABS_API_KEY','WORKER_TOKEN') or p_value is null
    or length(p_value)<12 or length(p_value)>2048 then raise exception 'Invalid provider configuration'; end if;
 select id into secret_uuid from vault.secrets where name='night-dial-'||p_name;
 if secret_uuid is null then
   perform vault.create_secret(p_value,'night-dial-'||p_name,'Night Dial server-only configuration');
 else
   perform vault.update_secret(secret_uuid,p_value,'night-dial-'||p_name,'Night Dial server-only configuration');
 end if;
end
$$;
revoke all on function public.studio_get_secret(text),public.studio_set_secret(text,text) from public,anon,authenticated;
grant execute on function public.studio_get_secret(text),public.studio_set_secret(text,text) to service_role;

-- Include an estimate for full provider originals, rather than local compressed files.
create or replace function public.queue_workspace_renders(p_artist bigint,p_shots integer[],p_cents integer)
returns integer language plpgsql security invoker set search_path='' as $$
declare selected_count integer; eligible_count integer; queued_count integer;
begin
 selected_count=coalesce(cardinality(p_shots),0);
 if selected_count<1 or selected_count>36 or p_cents<>128*selected_count
      or selected_count<>(select count(distinct s) from unnest(p_shots) s) then
   raise exception 'Invalid render selection or estimate';
 end if;
 perform 1 from public.movement_shots
 where artist_id=p_artist and shot_no=any(p_shots) order by shot_no for update;
 select count(*) into eligible_count from public.movement_shots s
 join public.artist_assets a on a.id=s.frame_asset_id and a.artist_id=s.artist_id
 where s.artist_id=p_artist and s.shot_no=any(p_shots) and s.state='Ready'
    and s.provider_job is null and s.video_asset_id is null and a.backup_state='BackedUp'
    and not exists(select 1 from public.artist_jobs j where j.artist_id=s.artist_id and j.shot_no=s.shot_no
      and j.action='Movement' and j.state in ('Queued','Submitting','Rendering','Downloading','Backup pending','Check provider','Storage required'));
 if eligible_count<>selected_count then raise exception 'Some shots are not ready or already have a job'; end if;
 select count(*) into queued_count from public.artist_jobs where action='Movement'
   and state in ('Queued','Submitting','Rendering','Downloading','Storage required');
 if public.workspace_storage_bytes()+15000000::bigint*(selected_count+queued_count)>1000000000 then
   raise exception 'Select fewer shots to stay within the estimated free storage capacity';
 end if;
 insert into public.artist_jobs(artist_id,shot_no,action,details,due_at,state)
 select s.artist_id,s.shot_no,'Movement',
   jsonb_build_object('prompt',s.prompt,'frame_asset_id',s.frame_asset_id,'cents',128,
      'direction',s.direction),now(),'Queued'
 from public.movement_shots s where s.artist_id=p_artist and s.shot_no=any(p_shots);
 update public.movement_shots set state='Queued',issue=null,updated_at=now()
 where artist_id=p_artist and shot_no=any(p_shots);
 return selected_count;
end
$$;
-- Teams are still owner-gated; service role exclusively submits the priced queue.
revoke all on function public.queue_workspace_renders(bigint,integer[],integer) from public,anon,authenticated;
grant execute on function public.queue_workspace_renders(bigint,integer[],integer) to service_role;
