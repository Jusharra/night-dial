-- Server-side render orchestration and classification of already imported assets.
alter table public.artist_assets add column media_role text not null default 'Source'
 check (media_role in ('Reference','Opening frame','Movement clip','Music','Set','Promo','Voice','Source'));
update public.artist_assets set media_role=case
 when source_path='sol.png' then 'Reference'
 when source_path like 'private/frames/%.png' or source_path like '%sol-headphone.png' then 'Opening frame'
 when source_path like '%sol-vale%08.mp4' then 'Movement clip'
 when source_path like '%After-Hours-Sol-Vale.mp4' then 'Set'
 when source_path like '%After-Hours-preview.mp4' or source_path in ('renders/last-train.mp4','renders/teaser.mp4') then 'Promo'
 when source_path like 'renders/%.mp3' or source_path='renders/mix.wav' then 'Music'
 else 'Source' end;

grant select,insert,update on public.studio_records,public.artist_workspaces,public.artist_assets,
 public.movement_shots,public.movement_history,public.artist_jobs,public.release_assets to service_role;
grant usage,select on sequence public.studio_records_id_seq,public.movement_history_id_seq,
 public.artist_jobs_id_seq to service_role;
grant usage on schema night_private to service_role;
grant execute on function night_private.is_owner(),night_private.link_record_artist(),
 night_private.ensure_artist_workspace() to service_role;

create function public.workspace_storage_bytes() returns bigint
language sql stable security invoker set search_path='' as $$
 select coalesce(sum((metadata->>'size')::bigint),0) from storage.objects
$$;
revoke all on function public.workspace_storage_bytes() from public,anon,authenticated;
grant execute on function public.workspace_storage_bytes() to service_role;

create function public.queue_workspace_renders(p_artist bigint,p_shots integer[],p_cents integer)
returns integer language plpgsql security invoker set search_path='' as $$
declare selected_count integer; eligible_count integer; queued_count integer;
begin
 selected_count=coalesce(cardinality(p_shots),0);
 if selected_count<1 or selected_count>36 or p_cents<>128*selected_count
      or selected_count<>(select count(distinct s) from unnest(p_shots) s) then
   raise exception 'Invalid render selection or estimate';
 end if;
 -- Lock the selected rows at once so concurrent submissions cannot double queue.
 perform 1 from public.movement_shots
 where artist_id=p_artist and shot_no=any(p_shots) order by shot_no for update;
 select count(*) into eligible_count from public.movement_shots s
 join public.artist_assets a on a.id=s.frame_asset_id and a.artist_id=s.artist_id
 where s.artist_id=p_artist and s.shot_no=any(p_shots) and s.state='Ready'
    and s.provider_job is null and s.video_asset_id is null and a.backup_state='BackedUp'
    and not exists(select 1 from public.artist_jobs j where j.artist_id=s.artist_id and j.shot_no=s.shot_no
      and j.action='Movement' and j.state in ('Queued','Submitting','Rendering','Downloading','Backup pending','Check provider'));
 if eligible_count<>selected_count then raise exception 'Some shots are not ready or already have a job'; end if;
 -- Keep space available for backed-up eight-second 1080p clips under the current Free plan.
 select count(*) into queued_count from public.artist_jobs where action='Movement'
   and state in ('Queued','Submitting','Rendering','Downloading');
 if public.workspace_storage_bytes()+8000000::bigint*(selected_count+queued_count)>1000000000 then
   raise exception 'Insufficient private storage for the estimated movement backups';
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
revoke all on function public.queue_workspace_renders(bigint,integer[],integer) from public,anon,authenticated;
grant execute on function public.queue_workspace_renders(bigint,integer[],integer) to service_role;

create unique index movement_active_job on public.artist_jobs(artist_id,shot_no)
where action='Movement' and state in ('Queued','Submitting','Rendering','Downloading','Backup pending','Check provider');
