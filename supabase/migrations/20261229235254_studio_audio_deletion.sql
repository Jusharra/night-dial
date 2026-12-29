-- Audio usage metadata is separate from an approved mix's source history.
create function night_private.studio_audio_refs(p_kind text,p_data jsonb,p_masters boolean)
returns table(asset_id uuid) language sql immutable security invoker set search_path='' as $$
 with music as (
   select case when p_kind='Artists' then nullif(p_data->>'MusicStudio','')::jsonb end as state
 ), refs as (
   select p_data->>'Audio' as id where p_kind='Releases'
   union all select p_data->>'PlanAudio' where p_kind='Releases'
   union all select p_data->>'RehearsalAudio' where p_kind='Artists'
   union all select t->>'id' from music cross join lateral jsonb_array_elements(state#>'{draft,recipe,tracks}') t
   union all select state#>>'{draft,assetId}' from music where p_masters
   union all select m->>'assetId' from music cross join lateral jsonb_array_elements(state->'approved') m where p_masters
 )
 select distinct id::uuid from refs where id ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
$$;

-- A concurrent save must either commit before a deletion claim or reject the pending asset.
create function night_private.guard_studio_audio_refs() returns trigger
language plpgsql security invoker set search_path='' as $$
declare old_data jsonb; aid bigint; ref uuid; pending boolean;
begin
 if new.kind not in ('Artists','Releases') then return new; end if;
 old_data=case when tg_op='UPDATE' then old.data else '{}'::jsonb end;
 aid=case when new.kind='Artists' then new.id else coalesce(nullif(new.data->>'Artist','')::bigint,new.artist_id) end;
 for ref in
   select asset_id from night_private.studio_audio_refs(new.kind,new.data,true)
   except select asset_id from night_private.studio_audio_refs(new.kind,old_data,true)
   order by asset_id
 loop
   select deletion_pending into pending from public.artist_assets where artist_id=aid and id=ref for share;
   if not found or pending then raise exception 'An audio source is being deleted or is unavailable. Refresh and pick another file.'; end if;
 end loop;
 return new;
end $$;
create trigger guard_studio_audio_refs before insert or update on public.studio_records
 for each row execute function night_private.guard_studio_audio_refs();

create function night_private.guard_shared_audio_link() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 if new.source_path ~ '^music-library/[0-9a-f-]{36}$' and not new.deletion_pending then
   perform 1 from public.artist_assets
    where id=substring(new.source_path from 15)::uuid and backup_state='BackedUp' and not deletion_pending for share;
   if not found then raise exception 'This library original is being deleted or is unavailable.'; end if;
 end if;
 return new;
end $$;
create trigger guard_shared_audio_link before insert or update of source_path on public.artist_assets
 for each row execute function night_private.guard_shared_audio_link();

create function public.claim_studio_audio_delete(p_artist bigint,p_asset uuid,p_mode text) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare original public.artist_assets; ids uuid[]; linked boolean;
begin
 select * into original from public.artist_assets where artist_id=p_artist and id=p_asset for update;
 if not found then return null; end if;
 linked=original.source_path like 'music-library/%';
 if original.media_role not in ('Music','Source') or original.mime not like 'audio/%'
   or (linked and p_mode is distinct from 'unlink') or (not linked and p_mode is distinct from 'delete') then
   raise exception 'Use the audio controls for this file.';
 end if;
 ids=array(select id from public.artist_assets
   where id=p_asset or (not linked and source_path='music-library/'||p_asset::text) order by id for update);
 if exists(select 1 from public.release_assets where asset_id=any(ids)) or exists(
   select 1 from public.studio_records r cross join lateral night_private.studio_audio_refs(r.kind,r.data,false) ref
   where r.kind='Releases' and ref.asset_id=any(ids)
 ) then raise exception 'This audio is used by a release or production plan. Change its soundtrack first.'; end if;
 if exists(select 1 from public.studio_records r cross join lateral night_private.studio_audio_refs(r.kind,r.data,false) ref
   where r.kind='Artists' and ref.asset_id=any(ids)
 ) then raise exception 'This audio is used by a music draft or rehearsal. Remove it there and save first.'; end if;
 if exists(select 1 from public.artist_jobs j where j.state in ('Queued','Submitting','Rendering','Downloading','Storage required','Awaiting encoder','Check provider')
   and (j.result_asset_id=any(ids) or j.details->>'audio_id' in (select unnest(ids)::text) or j.details->>'asset_id' in (select unnest(ids)::text)))
 then raise exception 'This audio is used by an active job. Wait for it to finish.'; end if;
 if not linked and exists(
   select 1 from public.artist_assets a cross join lateral jsonb_array_elements(a.storage_parts) other
   join lateral jsonb_array_elements(original.storage_parts) part on part->>'bucket'=other->>'bucket' and part->>'key'=other->>'key'
   where not (a.id=any(ids))
 ) then raise exception 'Another media record still uses this backup.'; end if;
 update public.artist_assets set deletion_pending=true,backup_state='Pending' where id=any(ids);
 return jsonb_build_object('asset_ids',ids,'storage_parts',case when linked then '[]'::jsonb else original.storage_parts end);
end $$;

create function public.finish_studio_audio_delete(p_artist bigint,p_asset uuid,p_mode text) returns void
language plpgsql security invoker set search_path='' as $$
declare claimed jsonb; ids uuid[]; id_text text[];
begin
 claimed=public.claim_studio_audio_delete(p_artist,p_asset,p_mode);
 if claimed is null then return; end if;
 if exists(select 1 from jsonb_array_elements(claimed->'storage_parts') part join storage.objects o
   on o.bucket_id=part->>'bucket' and o.name=part->>'key') then raise exception 'The Supabase backup still exists. Retry deletion.'; end if;
 id_text=array(select jsonb_array_elements_text(claimed->'asset_ids'));ids=id_text::uuid[];
 perform 1 from public.studio_records where kind='Artists' and data ? 'MusicStudio'
   and id in (select artist_id from public.artist_assets where id=any(ids)) order by id for update;
 with affected as (
   select id,(data->>'MusicStudio')::jsonb as state from public.studio_records
    where kind='Artists' and data ? 'MusicStudio'
 ), cleaned as (
   select id, state||jsonb_build_object(
     'draft',case when state#>>'{draft,assetId}'=any(id_text) then (state->'draft')-'assetId' else state->'draft' end,
     'approved',coalesce((select jsonb_agg(m order by position) from jsonb_array_elements(state->'approved') with ordinality as mix(m,position)
                          where not (m->>'assetId'=any(id_text))),'[]'::jsonb)
   ) as state from affected a
   where a.state#>>'{draft,assetId}'=any(id_text) or exists(select 1 from jsonb_array_elements(a.state->'approved') m where m->>'assetId'=any(id_text))
 )
 update public.studio_records r set data=jsonb_set(r.data,'{MusicStudio}',to_jsonb(c.state::text)) from cleaned c where r.id=c.id;
 update public.artist_jobs set state='Retired',result_asset_id=null,result_message='Audio removed from Night Dial' where result_asset_id=any(ids);
 delete from public.artist_assets where id=any(ids);
end $$;

revoke all on function night_private.studio_audio_refs(text,jsonb,boolean),night_private.guard_studio_audio_refs(),night_private.guard_shared_audio_link() from public,anon;
grant execute on function night_private.studio_audio_refs(text,jsonb,boolean),night_private.guard_studio_audio_refs(),night_private.guard_shared_audio_link() to authenticated,service_role;
revoke all on function public.claim_studio_audio_delete(bigint,uuid,text),public.finish_studio_audio_delete(bigint,uuid,text) from public,anon,authenticated;
grant execute on function public.claim_studio_audio_delete(bigint,uuid,text),public.finish_studio_audio_delete(bigint,uuid,text) to service_role;
