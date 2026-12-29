-- Extend the existing server-only provider allowlist.
create or replace function public.studio_get_secret(p_name text) returns text
language sql stable security invoker set search_path='' as $$
 select decrypted_secret from vault.decrypted_secrets
 where name='night-dial-'||p_name
   and p_name in ('FAL_KEY','ELEVENLABS_API_KEY','WORKER_TOKEN','OPENAI_API_KEY','STABILITY_API_KEY')
$$;

create or replace function public.studio_set_secret(p_name text,p_value text) returns void
language plpgsql security invoker set search_path='' as $$
declare secret_uuid uuid;
begin
 if p_name is null or p_name not in ('FAL_KEY','ELEVENLABS_API_KEY','WORKER_TOKEN','OPENAI_API_KEY','STABILITY_API_KEY')
    or p_value is null or length(p_value)<12 or length(p_value)>2048 then
   raise exception 'Invalid provider configuration';
 end if;
 select id into secret_uuid from vault.secrets where name='night-dial-'||p_name;
 if secret_uuid is null then
   perform vault.create_secret(p_value,'night-dial-'||p_name,'Night Dial server-only configuration');
 else
   perform vault.update_secret(secret_uuid,p_value,'night-dial-'||p_name,'Night Dial server-only configuration');
 end if;
end $$;

revoke all on function public.studio_get_secret(text),public.studio_set_secret(text,text) from public,anon,authenticated;
grant execute on function public.studio_get_secret(text),public.studio_set_secret(text,text) to service_role;

create unique index stable_audio_request_once on public.artist_jobs(artist_id,(details->>'request_id'))
 where action='Stable Audio';

create unique index stable_audio_one_in_progress on public.artist_jobs(artist_id)
 where action='Stable Audio' and state in ('Queued','Submitting','Rendering','Downloading');
