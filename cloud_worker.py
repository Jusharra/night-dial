"""Durable Supabase-backed production queue. Only the owner can enqueue work."""
import base64
import json
import os
import subprocess
import time
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import urlparse
from urllib.request import Request, urlopen

from imageio_ffmpeg import get_ffmpeg_exe, count_frames_and_secs

import cloud_store as cloud
import cloud_workspace as w
import sol_take

ACTIVE = {}


def receipt(job):
    folder=cloud.PROJECT_ROOT/'private'/'workspaces'/'provider-receipts'
    folder.mkdir(parents=True,exist_ok=True)
    return folder/(str(job['id'])+'.json')


def pause_movement(j,message):
    w.job_change(j,'Check provider',result_message=message)
    w.shot_change(j['artist_id'],j['shot_no'],'Check provider',issue=message)
    for queued in cloud.table('artist_jobs',{'action':'eq.Movement','state':'eq.Queued','artist_id':cloud.eq(j['artist_id'])}):
        w.job_change(queued,'Cancelled',result_message='Batch paused after provider issue')
        w.shot_change(queued['artist_id'],queued['shot_no'],'Ready',issue='Batch paused after provider issue')


def movement_step():
    rows=cloud.table('artist_jobs',{'action':'eq.Movement','state':'in.(Submitting,Rendering,Downloading,Queued)','order':'id.asc'})
    j=next((r for r in rows if r['state']!='Queued'),None) or next(iter(rows),None)
    if not j:return
    aid,i=j['artist_id'],j['shot_no']
    with w.LOCK:
        j=cloud.one('artist_jobs',{'id':cloud.eq(j['id'])})
        state=j['state']
        if state=='Queued':
            if not os.getenv('FAL_KEY'):return
            j=cloud.patch('artist_jobs',{'id':cloud.eq(j['id']),'state':'eq.Queued'},{'state':'Submitting'})
            w.shot_change(aid,i,'Submitting')
            try:
                a=w.asset(aid,j['details']['frame_asset_id']); source=cloud.materialize(a)
                encoded=base64.b64encode(source.read_bytes()).decode()
                result=sol_take.fal('https://queue.fal.run/minimax/h3-max/image-to-video',
                    dict(image_url=f"data:{a['mime']};base64,{encoded}",prompt=j['details']['prompt'],duration=8,resolution='1080P'))
                if not result.get('status_url') or not result.get('response_url'):raise ValueError('No request handle')
                receipt(j).write_text(json.dumps(result),encoding='utf8')
                w.job_change(j,'Rendering',details={**j['details'],'provider':result})
                w.shot_change(aid,i,'Rendering',provider_job=result,issue=None)
            except Exception:
                if not receipt(j).is_file():
                    pause_movement(j,'Provider submission uncertain. Check fal before requesting another take.')
                # A saved handle is recovered on the next tick without resubmission.
            return
        if state=='Submitting':
            if receipt(j).is_file():
                result=json.loads(receipt(j).read_text(encoding='utf8'))
                w.job_change(j,'Rendering',details={**j['details'],'provider':result})
                w.shot_change(aid,i,'Rendering',provider_job=result,issue=None)
            else:
                pause_movement(j,'The previous submission was interrupted. Check fal before retrying.')
            return
        if state not in ('Rendering','Downloading'):return
        try:
            result=j['details']['provider']; status=sol_take.fal(result['status_url'])
            if status.get('status') in ('IN_QUEUE','IN_PROGRESS'):return
            if status.get('status')!='COMPLETED':raise ValueError('Provider status')
            w.job_change(j,'Downloading'); w.shot_change(aid,i,'Downloading')
            if j.get('result_asset_id'):
                old=w.asset(aid,j['result_asset_id'])
                w.shot_change(aid,i,'Review',video_asset_id=old['id'])
                w.job_change(j,'Done' if old['backup_state']=='BackedUp' else 'Backup pending')
                return
            link=sol_take.fal(result['response_url'])['video']['url']; u=urlparse(link)
            if u.scheme!='https' or not (u.hostname=='fal.media' or (u.hostname or '').endswith('.fal.media')):raise ValueError('Invalid provider URL')
            src=cloud.new_path(aid,'.mp4')
            with urlopen(link,timeout=90) as f:data=f.read(125_000_001)
            if len(data)>125_000_000 or data[4:8]!=b'ftyp':raise ValueError('Invalid video')
            src.write_bytes(data)
            out=w.normalize_clip(aid,src)
            w.attach_review(aid,i,out,j)
        except Exception:
            pause_movement(j,'Check the existing provider job. No new billed request was sent.')


def run_segment(job,args):
    if cloud.one('artist_jobs',{'id':cloud.eq(job['id'])})['state']!='Running':
        raise RuntimeError('Job stopped')
    process=subprocess.Popen(args,stderr=subprocess.DEVNULL,stdout=subprocess.DEVNULL)
    ACTIVE[job['id']]=process
    try:
        if process.wait():raise RuntimeError('Local render stopped or failed.')
    finally:
        ACTIVE.pop(job['id'],None)


def assemble(job):
    aid=job['artist_id']; d=job['details']; seconds=d['seconds']
    vertical=seconds==16
    width,height=(720,1280) if vertical else (1280,720) if seconds==120 else (1920,1080)
    cut=4 if seconds<3600 and len(d['shots'])>(seconds+7)//8 else 8
    bitrate='2200k' if seconds==120 else '4500k'
    audio=cloud.materialize(w.asset(aid,d['audio_id']))
    output=cloud.new_path(aid,'.mp4')
    base=[get_ffmpeg_exe(),'-nostdin','-v','error','-xerror','-y']
    with TemporaryDirectory(dir=output.parent) as temp:
        temp=Path(temp)
        for n,s in enumerate(d['shots']):
            p=cloud.materialize(w.asset(aid,s['video_asset_id']))
            run_segment(job,base+['-i',p,'-an','-t',str(cut),'-vf',f'fps=24,scale={width}:{height}:force_original_aspect_ratio=increase,crop={width}:{height},setsar=1',
                '-c:v','libx264','-pix_fmt','yuv420p','-threads','4','-preset','fast','-crf','22',
                '-maxrate',bitrate,'-bufsize','4400k' if seconds==120 else '9000k','-g','24','-bf','0','-video_track_timescale','24000',temp/f'{n}.mp4'])
        edit=temp/'edit.ffconcat'
        with edit.open('w',encoding='ascii') as f:
            f.write('ffconcat version 1.0\n')
            for n in range((seconds+cut-1)//cut):f.write(f'file {n%len(d["shots"])}.mp4\nduration {cut}\n')
        run_segment(job,base+['-f','concat','-i',edit,'-i',audio,'-map','0:v:0','-map','1:a:0','-c:v','copy','-c:a','aac','-b:a','160k',
                             '-shortest','-t',str(seconds),'-movflags','+faststart',output])
    frames,duration=count_frames_and_secs(str(output))
    if frames!=seconds*24 or abs(duration-seconds)>.1:raise ValueError('Soundtrack must span the set length.')
    role='Set' if seconds==3600 else 'Promo'
    timeline=cloud.new_path(aid,'.json');timeline.write_text(json.dumps(d,indent=2),encoding='utf8')
    timeline_asset=cloud.register(aid,timeline,'Source',d['title']+' edit.json')
    video=cloud.register(aid,output,role,d['title']+'.mp4')
    release=cloud.table('studio_records',data={'kind':'Releases','data':dict(Artist=str(aid),Title=d['title'],
        Format='Listening set' if seconds==3600 else 'Promo',Seconds=str(seconds),Orientation='Vertical' if vertical else 'Landscape',BPM='120',Status='Review',
        Video=video['id'],Audio=d['audio_id'])},method='POST')[0]
    cloud.table('release_assets',data=[dict(artist_id=aid,release_id=release['id'],asset_id=vid,purpose=purpose)
        for vid,purpose in [(video['id'],'video'),(d['audio_id'],'audio'),(timeline_asset['id'],'edit timeline')]],method='POST')
    return video


def production_step():
    rows=cloud.table('artist_jobs',{'action':'in.(Export,Music,Voice)','state':'eq.Queued','order':'id.asc','limit':1})
    if not rows:return
    j=cloud.patch('artist_jobs',{'id':cloud.eq(rows[0]['id']),'state':'eq.Queued'},{'state':'Running'})
    try:
        if j['action']=='Export':a=assemble(j)
        else:
            x=j['details'];route,body=('music',dict(prompt=x['prompt'],music_length_ms=30000,force_instrumental=True)) if j['action']=='Music' else (
                'text-to-speech/'+x['voice_id'],dict(text=x['prompt'],model_id='eleven_multilingual_v2'))
            req=Request('https://api.elevenlabs.io/v1/'+route,json.dumps(body).encode(),
                {'xi-api-key':os.environ['ELEVENLABS_API_KEY'],'Content-Type':'application/json'})
            with urlopen(req,timeout=180) as response:
                if not response.headers.get_content_type().startswith('audio/'):raise ValueError('Unexpected content type')
                p=cloud.new_path(j['artist_id'],'.mp3');p.write_bytes(response.read())
            a=cloud.register(j['artist_id'],p,j['action'],j['action']+' - '+str(j['id'])+'.mp3')
        ok=a['backup_state']=='BackedUp'
        w.job_change(j,'Done' if ok else 'Backup pending',result_asset_id=a['id'],
                     result_message=None if ok else 'Original saved locally; cloud storage limit or backup issue.')
    except Exception as e:
        current=cloud.one('artist_jobs',{'id':cloud.eq(j['id'])})
        if current['state']!='Cancelled':
            w.job_change(j,'Failed',result_message=f'Production needs review ({type(e).__name__}). No automatic retry.')


def broadcast_step():
    rows=cloud.table('artist_jobs',{'action':'eq.Broadcast','state':'eq.Queued','due_at':'lte.'+w.now(),'order':'due_at.asc','limit':1})
    if not rows:return
    j=cloud.patch('artist_jobs',{'id':cloud.eq(rows[0]['id']),'state':'eq.Queued'},{'state':'Running'})
    try:
        d=j['details'];release=w.approved_release(j['artist_id'],d['release_id'])
        if release['rev']!=d['revision']:raise ValueError('Release changed after scheduling.')
        destination=os.environ[w.STREAMS[d['platform']]]
        source=cloud.materialize(w.asset(j['artist_id'],d['video_id']))
        run_segment(j,[get_ffmpeg_exe(),'-nostdin','-v','error','-re','-i',source,'-c:v','libx264','-pix_fmt','yuv420p','-r','30',
            '-g','60','-b:v','3500k','-c:a','aac','-ar','48000','-f','flv',destination])
        w.job_change(j,'Done',result_message='Sent to configured destination')
    except Exception:
        current=cloud.one('artist_jobs',{'id':cloud.eq(j['id'])})
        if current['state']!='Cancelled':w.job_change(j,'Failed',result_message='Broadcast interrupted. Review before rescheduling.')


def recover_jobs():
    # Running local calls cannot be assumed successful on restart.
    for j in cloud.table('artist_jobs',{'action':'in.(Export,Music,Voice,Broadcast)','state':'eq.Running'}):
        w.job_change(j,'Interrupted',result_message='Local worker restarted. Review before starting again.')


def worker(step,interval):
    while True:
        try:step()
        except Exception as e:print('Cloud workspace worker:',type(e).__name__,flush=True)
        time.sleep(interval)
