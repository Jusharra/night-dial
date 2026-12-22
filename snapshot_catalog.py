"""Build a repeatable catalog import from an already verified local snapshot."""
import json
import sqlite3
import sys
from pathlib import Path

backup=Path(sys.argv[1])
manifest=json.loads((backup/'manifest.json').read_text(encoding='utf8'))
# The owner discarded the provisional two-camera hour. Retain its source
# takes and soundtrack, but never restore its deleted output as a release.
manifest=[asset for asset in manifest if asset['source_path']!='private/sol-take/After-Hours-Sol-Vale.mp4']
by_path={asset['source_path']:asset for asset in manifest}
def sql(value):
    if value is None:
        return 'null'
    if isinstance(value,(dict,list)):
        return sql(json.dumps(value,ensure_ascii=False))+'::jsonb'
    if isinstance(value,(int,float)):
        return str(value)
    return "'"+str(value).replace("'","''")+"'"
def asset_id(path):
    return by_path[path]['id'] if path in by_path else None
commands=['begin;']
for item in manifest:
    parts=[{k:v for k,v in p.items() if k!='local'} for p in item['parts']]
    values=[item['id'],item['artist_id'],item['source_path'],item['filename'],item['mime'],item['bytes'],item['sha256'],item['state'],parts]
    commands.append('insert into public.artist_assets(id,artist_id,source_path,filename,mime,bytes,sha256,backup_state,storage_parts) values('+','.join(map(sql,values))+') on conflict(id) do nothing;')
plan=json.loads((backup/'src/sol-plan.json').read_text(encoding='utf-8-sig'))
with sqlite3.connect(backup/'studio.db') as db:
    for record_id,kind,raw,rev in db.execute('select id,kind,data,rev from records order by id'):
        data=json.loads(raw)
        if kind=='Releases' and data.get('Title')=='Last Train':
            data.update(Format='Promo',Seconds='128')
        commands.append(f'update public.studio_records set data=data || {sql(data)} where id={record_id} and kind={sql(kind)} and data is distinct from data || {sql(data)};')
    for i,prompt,state,remote,video,issue,updated in db.execute('select id,prompt,state,remote,video,issue,updated from movements order by id'):
        frame={1:'sol.png',2:'private/sol-take/sol-headphone.png'}.get(i,f'private/frames/{i:02}.png')
        clip={1:'private/sol-take/sol-vale-08.mp4',2:'private/sol-take/sol-vale-headphone-08.mp4'}.get(i,f'private/{video}' if video else '')
        vals=[1,i,plan[i-1],prompt,state,asset_id(frame),asset_id(clip),json.loads(remote) if remote else None,issue]
        stamp=f'to_timestamp({updated})' if updated is not None else 'now()'
        commands.append('insert into public.movement_shots(artist_id,shot_no,direction,prompt,state,frame_asset_id,video_asset_id,provider_job,issue,updated_at) values('+','.join(map(sql,vals))+','+stamp+') on conflict(artist_id,shot_no) do nothing;')
    for event,shot,action,at,detail in db.execute('select rowid,id,action,at,detail from movement_log order by rowid'):
        values=[event,1,shot,action,at,detail]
        commands.append('insert into public.movement_history(id,artist_id,shot_no,action,occurred_at,detail) values('+','.join(map(sql,values))+') on conflict(id) do nothing;')
    commands.append("select setval('public.movement_history_id_seq',greatest((select coalesce(max(id),1) from public.movement_history),1),true);")
    for i,action,raw,due,state,result in db.execute('select id,action,data,due,state,result from jobs order by id'):
        d=json.loads(raw)
        a=int(d.get('Artist') or 1)
        vals=[i,a,action,d,state,asset_id(f'private/{result}') if result else None,result]
        commands.append('insert into public.artist_jobs(id,artist_id,action,details,state,result_asset_id,result_message,due_at) values('+','.join(map(sql,vals))+f',to_timestamp({due})) on conflict(id) do nothing;')
    commands.append("select setval('public.artist_jobs_id_seq',greatest((select coalesce(max(id),1) from public.artist_jobs),1),true);")

releases=[
    ('Last Train','Promo','128',{'video':'renders/last-train.mp4','audio':'renders/mix.wav','artwork':'renders/last-train.jpg'}),
    ('Last Train — teaser','Promo','16',{'video':'renders/teaser.mp4','artwork':'renders/teaser.jpg'}),
    ('After Hours — preview','Promo','48',{'video':'private/sol-take/After-Hours-preview.mp4'})
]
for title,form,seconds,assets in releases:
    data=dict(Title=title,Artist='1',Format=form,Seconds=seconds,Status='Review',BPM='120')
    for purpose,path in assets.items():
        if purpose in ('video','audio'):
            data[purpose.title()]=Path(path).name
    selector=f"select 1 from public.studio_records where kind='Releases' and artist_id=1 and data->>'Title'={sql(title)}"
    commands.append(f"insert into public.studio_records(kind,data) select 'Releases',{sql(data)} where not exists({selector});")
    for purpose,path in assets.items():
        id=asset_id(path)
        if not id:
            raise ValueError(path)
        commands.append(f"insert into public.release_assets(artist_id,release_id,asset_id,purpose) select 1,id,{sql(id)},{sql(purpose)} from public.studio_records where kind='Releases' and artist_id=1 and data->>'Title'={sql(title)} on conflict(release_id,asset_id) do nothing;")
commands.append('commit;')
(backup/'catalog.sql').write_text('\n'.join(commands),encoding='utf8')
print('Wrote catalog.sql:',len(commands),'statements')
