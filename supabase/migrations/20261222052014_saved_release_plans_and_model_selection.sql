-- Reuse the existing movement queue with a frozen provider model and estimate.
create function public.queue_workspace_renders(p_artist bigint,p_shots integer[],p_cents integer,p_model text)
returns integer language plpgsql security invoker set search_path='' as $$
declare rate integer; n integer;
begin
 rate=case p_model when 'h3-max' then 128 when 'veo-3.1-fast' then 80 else null end;
 if rate is null or p_cents<>rate*coalesce(cardinality(p_shots),0) then raise exception 'Invalid motion model or estimate'; end if;
 n=public.queue_workspace_renders(p_artist,p_shots,128*cardinality(p_shots));
 update public.artist_jobs set details=details||jsonb_build_object('model',p_model,'cents',rate)
 where artist_id=p_artist and shot_no=any(p_shots) and action='Movement' and state='Queued';
 return n;
end $$;
revoke all on function public.queue_workspace_renders(bigint,integer[],integer,text) from public,anon,authenticated;
grant execute on function public.queue_workspace_renders(bigint,integer[],integer,text) to service_role;

-- A release plan can have one active export. The claim also advances its revision.
create unique index if not exists active_saved_release_export on public.artist_jobs(artist_id,(details->>'release_id'))
where action='Export' and state in ('Queued','Submitting','Rendering','Downloading','Storage required') and details ? 'release_id';
create function public.queue_saved_release(p_artist bigint,p_release bigint,p_rev integer,p_details jsonb)
returns bigint language plpgsql security invoker set search_path='' as $$
declare jid bigint;
begin
 update public.studio_records set data=data||jsonb_build_object('PlanQueued','true')
 where id=p_release and artist_id=p_artist and kind='Releases' and rev=p_rev and data->>'Status'='Draft';
 if not found then raise exception 'The saved release plan changed; refresh it'; end if;
 insert into public.artist_jobs(artist_id,action,details,state,due_at)
 values(p_artist,'Export',p_details||jsonb_build_object('release_id',p_release),'Queued',now()) returning id into jid;
 return jid;
end $$;
revoke all on function public.queue_saved_release(bigint,bigint,integer,jsonb) from public,anon,authenticated;
grant execute on function public.queue_saved_release(bigint,bigint,integer,jsonb) to service_role;

-- The optional copy assistant uses an encrypted, server-only OpenAI key.
create or replace function public.studio_get_secret(p_name text) returns text
language sql stable security invoker set search_path='' as $$
 select decrypted_secret from vault.decrypted_secrets
 where name='night-dial-'||p_name and p_name in ('FAL_KEY','ELEVENLABS_API_KEY','WORKER_TOKEN','OPENAI_API_KEY')
$$;
create or replace function public.studio_set_secret(p_name text,p_value text) returns void
language plpgsql security invoker set search_path='' as $$
declare secret_uuid uuid;
begin
 if p_name not in ('FAL_KEY','ELEVENLABS_API_KEY','WORKER_TOKEN','OPENAI_API_KEY') or p_value is null
    or length(p_value)<12 or length(p_value)>2048 then raise exception 'Invalid provider configuration'; end if;
 select id into secret_uuid from vault.secrets where name='night-dial-'||p_name;
 if secret_uuid is null then
   perform vault.create_secret(p_value,'night-dial-'||p_name,'Night Dial server-only configuration');
 else
   perform vault.update_secret(secret_uuid,p_value,'night-dial-'||p_name,'Night Dial server-only configuration');
 end if;
end $$;
revoke all on function public.studio_get_secret(text),public.studio_set_secret(text,text) from public,anon,authenticated;
grant execute on function public.studio_get_secret(text),public.studio_set_secret(text,text) to service_role;
