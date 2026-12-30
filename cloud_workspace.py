"""Owner-scoped artist workspaces backed by the Night Dial Supabase project."""
import os
import re
import subprocess
import threading
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlparse

from dotenv import set_key
from flask import Blueprint, abort, jsonify, request, send_file
from imageio_ffmpeg import get_ffmpeg_exe, count_frames_and_secs

import cloud_store as cloud

LOCK = threading.RLock()
RATE = 128
STREAMS = {'YouTube': 'YOUTUBE_RTMP_URL', 'Twitch': 'TWITCH_RTMP_URL'}
ROOMS = ['Tokyo loft', 'Bangkok rooftop', 'Seoul lounge', 'Chicago warehouse', 'Bali shore',
         'Atlanta listening room', 'Osaka record shop', 'Paris café', 'Mediterranean deck',
         'Downtown loft', 'Island terrace', 'After-hours club']
ANGLES = ['Front wide', 'Side portrait', 'Mixer detail']
MOVES = ['Turn the EQ knob with thumb and forefinger, then release',
         'Hold one headphone cup against the ear and nod to the beat',
         'Slide the channel fader smoothly toward the second deck',
         'Greet the room with a relaxed one-handed wave and return to the mixer',
         'Tap a cue pad with one finger, then lift the hand',
         'Sway gently from side to side and nod to the beat',
         'Use the left hand for one slow filter sweep while the right hand rests near the faders',
         'Reach toward both decks, adjust the left deck first, then make a separate adjustment with the right hand',
         'Nudge the jog wheel rim forward in one short arc, then lift away',
         'Lift both hands to chest height, clap once on the downbeat, and return to the mixer',
         'Raise both hands above shoulder height in a brief cue, then lower them back to the decks']
KINDS = {'Artists', 'Releases', 'Events', 'Distribution', 'Licenses', 'Income', 'Contacts'}
MEDIA_ROLES = {'Reference', 'Opening frame', 'Movement clip', 'Music', 'Set', 'Promo', 'Voice', 'Source'}


def now():
    return datetime.now(timezone.utc).isoformat()


def workspace(aid):
    return cloud.one('artist_workspaces', {'artist_id': cloud.eq(aid)})


def artist(aid):
    return cloud.one('studio_records', {'id': cloud.eq(aid), 'kind': 'eq.Artists'})


def asset(aid, asset_id):
    return cloud.one('artist_assets', {'id': cloud.eq(asset_id), 'artist_id': cloud.eq(aid)})


def shot(aid, i):
    return cloud.one('movement_shots', {'artist_id': cloud.eq(aid), 'shot_no': cloud.eq(i)})


def public_asset(a):
    return {k: a[k] for k in ('id', 'artist_id', 'filename', 'mime', 'bytes', 'media_role', 'backup_state', 'created_at')} | {'url': '/api/workspace/assets/' + a['id']}


def shot_change(aid, i, state, **fields):
    result = cloud.patch('movement_shots', {'artist_id': cloud.eq(aid), 'shot_no': cloud.eq(i)},
                         {'state': state, 'updated_at': now(), **fields})
    cloud.table('movement_history', data={'artist_id': aid, 'shot_no': i, 'action': state,
                'occurred_at': now(), 'detail': fields.get('issue')}, method='POST')
    return result


def job_change(job, state, **fields):
    return cloud.patch('artist_jobs', {'id': cloud.eq(job['id']), 'artist_id': cloud.eq(job['artist_id'])},
                       {'state': state, **fields})


def job_rows(aid=None, **filters):
    f = {'order': 'id.desc', **filters}
    if aid is not None:
        f['artist_id'] = cloud.eq(aid)
    return cloud.table('artist_jobs', f)


def require_file(a, prefix):
    if not a['mime'].startswith(prefix):
        raise cloud.CloudError(400, 'Choose media of the requested type.')
    return a


def approved_release(aid, release_id):
    r = cloud.one('studio_records', {'artist_id': cloud.eq(aid), 'id': cloud.eq(release_id), 'kind': 'eq.Releases'})
    if r['data'].get('Status') != 'Approved' or not r['data'].get('Evidence'):
        raise cloud.CloudError(409, 'Approve the release and document rights before scheduling.')
    return r


def direction_from(body, artist_data):
    try:
        room, angle, move, bpm = (int(body.get(k, default)) for k, default in [('room', 0), ('angle', 0), ('move', 5), ('bpm', 120)])
        if not (0 <= room < len(ROOMS) and 0 <= angle < len(ANGLES) and 0 <= move < len(MOVES) and 60 <= bpm <= 180):
            raise ValueError()
    except (ValueError, TypeError):
        raise cloud.CloudError(400, 'Select valid rehearsal controls.') from None
    d = {'label': str(body.get('label', 'New movement')).strip()[:100] or 'New movement',
         'location': str(body.get('location') or ROOMS[room])[:120], 'room': room, 'angle': angle,
         'move': move, 'bpm': bpm, 'action': str(body.get('action', ''))[:600], 'extra': str(body.get('extra', ''))[:600]}
    text = [f"Eight-second continuous cinematic 16:9 take of {artist_data.get('Name', 'the artist')}. Preserve the attached reference identity, face, hair, wardrobe and equipment.",
            f"Setting: {d['location']}. Camera: {ANGLES[angle]}.",
            f"Performance at {bpm} BPM ({artist_data.get('Genre', 'dance music')}): {MOVES[move]}.",
            'Natural full-body rhythm, realistic hand contact, stable anatomy and equipment. No titles, speech, logos or cuts.', d['action'], d['extra']]
    return d, ' '.join(p for p in text if p)[:1800]


def upload_file(aid, role):
    f = request.files.get('file')
    if not f or role not in MEDIA_ROLES:
        raise cloud.CloudError(400, 'Choose a supported file.')
    suffix = Path(f.filename).suffix.lower()
    head = f.read(16)
    f.seek(0)
    valid = {'.png': head.startswith(b'\x89PNG\r\n\x1a\n'), '.jpg': head.startswith(b'\xff\xd8'),
             '.jpeg': head.startswith(b'\xff\xd8'), '.mp4': head[4:8] == b'ftyp',
             '.mp3': head.startswith((b'ID3', b'\xff')), '.wav': head.startswith(b'RIFF') and head[8:12] == b'WAVE'}
    if not valid.get(suffix, False):
        raise cloud.CloudError(400, 'Unsupported or invalid media file.')
    if role in ('Reference', 'Opening frame') and suffix not in ('.png', '.jpg', '.jpeg'):
        raise cloud.CloudError(400, 'Choose an image for the reference.')
    if role in ('Music', 'Voice') and suffix not in ('.mp3', '.wav'):
        raise cloud.CloudError(400, 'Choose an audio file.')
    if role in ('Movement clip', 'Set', 'Promo') and suffix != '.mp4':
        raise cloud.CloudError(400, 'Choose an MP4 video.')
    p = cloud.new_path(aid, suffix)
    f.save(p)
    return p, Path(f.filename).name


def rehearsal_audio(aid):
    selected = artist(aid)['data'].get('RehearsalAudio')
    if selected:
        return cloud.materialize(require_file(asset(aid, selected), 'audio/'))
    if aid == 1:
        rows = cloud.table('artist_assets', {'artist_id': 'eq.1', 'source_path': 'eq.renders/after-hours.mp3'})
        if rows:
            return cloud.materialize(rows[0])
    return None


def normalize_clip(aid, source):
    output = cloud.new_path(aid, '.mp4')
    music = rehearsal_audio(aid)
    args = [get_ffmpeg_exe(), '-nostdin', '-v', 'error', '-xerror', '-protocol_whitelist', 'file', '-i', source]
    if music:
        args += ['-ss', '32', '-i', music, '-map', '0:v:0', '-map', '1:a:0', '-c:a', 'aac', '-b:a', '128k']
    else:
        args += ['-map', '0:v:0', '-an']
    args += ['-t', '8', '-vf', 'fps=24,scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080,setsar=1',
             '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-threads', '4', '-preset', 'fast', '-crf', '21',
             '-maxrate', '5500k', '-bufsize', '10000k', '-movflags', '+faststart', output]
    try:
        subprocess.run(args, timeout=180, check=True, stderr=subprocess.PIPE)
        if count_frames_and_secs(str(output))[0] != 192:
            raise ValueError('Too short')
        return output
    except (ValueError, subprocess.SubprocessError, OSError):
        output.unlink(missing_ok=True)
        raise cloud.CloudError(422, 'The video must decode to at least eight seconds.') from None


def attach_review(aid, i, output, job=None):
    a = cloud.register(aid, output, 'Movement clip', f'Shot {i:02d} - take.mp4')
    ok = a['backup_state'] == 'BackedUp'
    issue = None if ok else 'Backup pending. The take is saved locally; retry backup before approving.'
    if job:
        job_change(job, 'Downloading', result_asset_id=a['id'])
    shot_change(aid, i, 'Review', video_asset_id=a['id'], issue=issue)
    if job:
        job_change(job, 'Done' if ok else 'Backup pending', result_asset_id=a['id'], result_message=issue)
    return public_asset(a)


def start_login(email):
    cloud.request('/auth/v1/otp?redirect_to=http%3A%2F%2F127.0.0.1%3A4319%2Fadmin%2F',
                  {'email': email.strip().lower(), 'create_user': False}, 'POST', public=True)


def verify_login(token):
    if not isinstance(token, str) or len(token) > 8192:
        raise cloud.CloudError(401, 'Invalid sign-in.')
    user = cloud.request('/auth/v1/user', user_token=token)
    if not user.get('email_confirmed_at'):
        raise cloud.CloudError(403, 'This account is not the authorized owner.')
    if not cloud.request('/rest/v1/artist_workspaces?select=artist_id&limit=1', user_token=token):
        raise cloud.CloudError(403, 'This account has no Night Dial workspace rights.')


def install(app):
    bp=Blueprint("cloud_workspace",__name__)
    @app.errorhandler(cloud.CloudError)
    def cloud_error(e):
        return jsonify(error=str(e)), e.status if e.status in (400,401,403,404,409,413,422,503) else 502

    @bp.get('/api/workspace')
    def directory():
        records=cloud.table('studio_records', {'order':'id.asc'})
        aa=cloud.table('artist_assets', {'select':'id,artist_id,filename,mime,bytes,backup_state,media_role,created_at'})
        return dict(records=records, workspaces=cloud.table('artist_workspaces', {'order':'artist_id.asc'}),
                    assets=[public_asset(a) for a in aa], shots=cloud.table('movement_shots', {'select':'artist_id,shot_no,state'}),
                    bytes=cloud.rpc('workspace_storage_bytes'), limit=cloud.STORAGE_LIMIT,
                    fal=bool(os.getenv('FAL_KEY')), eleven=bool(os.getenv('ELEVENLABS_API_KEY')),
                    connected=[x for x,k in STREAMS.items() if os.getenv(k)])

    @bp.get('/api/workspace/<int:aid>')
    def artist_workspace(aid):
        ws=workspace(aid)
        aa=cloud.table('artist_assets', {'artist_id':cloud.eq(aid),'order':'created_at.desc'})
        shots=cloud.table('movement_shots', {'artist_id':cloud.eq(aid),'order':'shot_no.asc'})
        for s in shots:
            s['submitted']=bool(s.pop('provider_job',None))
        jobs=job_rows(aid,limit=80)
        for j in jobs:
            j['details']={k:v for k,v in j['details'].items() if k not in ('provider','prompt','frame_asset_id')}
        return dict(workspace=ws,artist=artist(aid),records=cloud.table('studio_records', {'artist_id':cloud.eq(aid),'order':'id.desc'}),
                    assets=[public_asset(a) for a in aa],shots=shots,jobs=jobs,
                    release_assets=cloud.table('release_assets', {'artist_id':cloud.eq(aid)}))

    @bp.get('/api/workspace/assets/<uuid:asset_id>')
    def media(asset_id):
        a=cloud.one('artist_assets',{'id':cloud.eq(asset_id)})
        p=cloud.materialize(a)
        return send_file(p,download_name=a['filename'],as_attachment=request.args.get('download')=='1',
                         mimetype=a['mime'],conditional=True)

    @bp.post('/api/workspace/<int:aid>/upload')
    def upload(aid):
        workspace(aid)
        role=request.form.get('role','Source')
        p,name=upload_file(aid,role)
        return public_asset(cloud.register(aid,p,role,name))

    @bp.post('/api/workspace/<int:aid>/assets/<uuid:asset_id>/retry')
    def retry(aid,asset_id):
        a=cloud.retry_backup(asset(aid,asset_id))
        if a['backup_state']=='BackedUp':
            for s in cloud.table('movement_shots',{'artist_id':cloud.eq(aid),'video_asset_id':cloud.eq(asset_id)}):
                if s['state']=='Review':
                    shot_change(aid,s['shot_no'],'Review',issue=None)
            for j in job_rows(aid,state='eq.Backup pending'):
                if j['result_asset_id']==str(asset_id):
                    job_change(j,'Done',result_message=None)
        return public_asset(a)

    @bp.post('/api/workspace/records')
    def record_save():
        x=request.json or {}; kind=x.get('kind'); data=x.get('data'); aid=x.get('artist_id')
        if kind not in KINDS or not isinstance(data,dict) or not all(isinstance(v,str) and len(v)<10000 for v in data.values()):
            abort(400)
        if kind=='Artists':
            if not data.get('Name','').strip() or not data.get('Genre','').strip():
                raise cloud.CloudError(400,'Artist name and genre are required.')
            if x.get('id') and x['id']!=aid:
                abort(400)
            for field,prefix in [('PortraitAsset','image/'),('RehearsalAudio','audio/')]:
                if data.get(field) and x.get('id'):
                    require_file(asset(aid,data[field]),prefix)
        elif aid:
            workspace(aid)
            data['Artist']=str(aid)
        elif kind not in ('Contacts','Income'):
            abort(400)
        if kind=='Releases' and data.get('Status')=='Approved' and not data.get('Evidence','').strip():
            raise cloud.CloudError(400,'Record rights before approving a release.')
        links={}
        if kind=='Releases':
            for field,purpose,prefix in [('Video','video','video/'),('Audio','audio','audio/')]:
                if data.get(field):
                    links[purpose]=require_file(asset(aid,data[field]),prefix)['id']
        if kind=='Licenses' and (not data.get('Licensee') or not data.get('Start') or not data.get('Expiry') or data['Start']>data['Expiry']):
            abort(400)
        if x.get('id'):
            f={'id':cloud.eq(x['id']),'kind':cloud.eq(kind),'rev':cloud.eq(x['rev'])}
            if kind!='Artists':f['artist_id']=cloud.eq(aid) if aid else 'is.null'
            previous=cloud.one('studio_records',f)
            result=cloud.patch('studio_records',f,{'data':{**previous['data'],**data}})
        else:
            result=cloud.table('studio_records',data={'kind':kind,'data':data},method='POST')[0]
        for purpose,asset_id in links.items():
            f={'artist_id':cloud.eq(aid),'release_id':cloud.eq(result['id']),'purpose':cloud.eq(purpose)}
            old=cloud.table('release_assets',f)
            if old:
                if old[0]['asset_id']!=asset_id:
                    cloud.patch('release_assets',f,{'asset_id':asset_id})
            else:
                cloud.table('release_assets',data={'artist_id':aid,'release_id':result['id'],
                    'asset_id':asset_id,'purpose':purpose},method='POST')
        return result

    @bp.post('/api/workspace/<int:aid>/shots')
    def add_shot(aid):
        workspace(aid); body=request.json or {}
        d,p=direction_from(body,artist(aid)['data']); frame_id=body.get('frame_asset_id')
        if frame_id: require_file(asset(aid,frame_id),'image/')
        with LOCK:
            old=cloud.table('movement_shots',{'artist_id':cloud.eq(aid),'order':'shot_no.desc','limit':1})
            i=(old[0]['shot_no'] if old else 0)+1
            return cloud.table('movement_shots',data=dict(artist_id=aid,shot_no=i,direction=d,prompt=p,
                state='Draft',frame_asset_id=frame_id),method='POST')[0]

    @bp.post('/api/workspace/<int:aid>/shots/<int:i>/<action>')
    def shot_action(aid,i,action):
        x=request.get_json(silent=True) or {}
        with LOCK:
            s=shot(aid,i); state=s['state']
            if action=='import' and state in ('Draft','Ready','Check provider'):
                p,_=upload_file(aid,'Movement clip')
                result=attach_review(aid,i,normalize_clip(aid,p))
                for j in job_rows(aid,shot_no=cloud.eq(i),action='eq.Movement',state='eq.Check provider'):
                    job_change(j,'Retired',result_message='Owner imported a take')
                return result
            if action=='direction' and state in ('Draft','Ready'):
                d,p=direction_from(x,artist(aid)['data'])
                return shot_change(aid,i,'Draft',direction=d,prompt=p,issue=None)
            if action=='frame' and state in ('Draft','Ready'):
                a=require_file(asset(aid,x.get('asset_id')),'image/')
                return shot_change(aid,i,'Draft',frame_asset_id=a['id'],issue=None)
            if action=='ready' and state=='Draft' and s.get('frame_asset_id'):
                if asset(aid,s['frame_asset_id'])['backup_state']!='BackedUp':
                    raise cloud.CloudError(409,'Back up the opening image before generating.')
                return shot_change(aid,i,'Ready',issue=None)
            if action=='approve' and state=='Review' and s.get('video_asset_id'):
                if asset(aid,s['video_asset_id'])['backup_state']!='BackedUp':
                    raise cloud.CloudError(409,'Back up the take before approving it.')
                return shot_change(aid,i,'Approved',issue=None)
            if action=='revise' and state in ('Review','Approved'):
                for j in job_rows(aid,shot_no=cloud.eq(i),action='eq.Movement',state='eq.Backup pending'):
                    job_change(j,'Retired',result_message='Take retained as an asset')
                return shot_change(aid,i,'Draft',video_asset_id=None,provider_job=None,issue=None)
            jobs=job_rows(aid,shot_no=cloud.eq(i),action='eq.Movement',limit=1)
            j=jobs[0] if jobs else None
            if action=='cancel' and state=='Queued' and j and j['state']=='Queued':
                job_change(j,'Cancelled')
                return shot_change(aid,i,'Ready',issue=None)
            if action=='check' and state=='Check provider' and j and j['details'].get('provider'):
                job_change(j,'Rendering',result_message=None)
                return shot_change(aid,i,'Rendering',issue=None)
            if action=='clear' and state=='Check provider' and x.get('confirm')=='CHECKED' and j:
                job_change(j,'Retired',result_message='Owner checked previous provider request')
                return shot_change(aid,i,'Draft',provider_job=None,issue=None)
        abort(409)

    @bp.post('/api/workspace/<int:aid>/generate')
    def generate(aid):
        x=request.json or {}; ids=x.get('ids')
        if not os.getenv('FAL_KEY'):
            raise cloud.CloudError(409,'Connect your fal API key in Settings.')
        if (x.get('confirm')!='GENERATE' or not isinstance(ids,list) or not ids or
             not all(type(i)==int and i>0 for i in ids) or len(ids)!=len(set(ids)) or x.get('cents')!=len(ids)*RATE):
            abort(400)
        return {'queued':cloud.rpc('queue_workspace_renders',{'p_artist':aid,'p_shots':ids,'p_cents':x['cents']})}

    @bp.post('/api/workspace/<int:aid>/export')
    def export(aid):
        x=request.json or {}; ids=x.get('ids'); seconds=x.get('seconds')
        if not isinstance(ids,list) or len(ids)<2 or len(ids)!=len(set(ids)) or seconds not in (16,120,3600):
            abort(400)
        if len(ids)>seconds//(8 if seconds==3600 else 4): abort(400)
        audio=require_file(asset(aid,x.get('audio_id')),'audio/'); snapshots=[]
        for i in ids:
            s=shot(aid,i)
            if s['state']!='Approved' or not s.get('video_asset_id'): abort(409)
            a=asset(aid,s['video_asset_id'])
            if a['backup_state']!='BackedUp': abort(409)
            snapshots.append({'shot':i,'video_asset_id':a['id']})
        d=dict(shots=snapshots,audio_id=audio['id'],seconds=seconds,title=str(x.get('title') or 'New set')[:120])
        return cloud.table('artist_jobs',data=dict(artist_id=aid,action='Export',details=d,state='Queued',due_at=now()),method='POST')[0]

    @bp.post('/api/workspace/<int:aid>/produce')
    def produce(aid):
        workspace(aid); x=request.json or {}; action=x.get('action')
        if action not in ('Music','Voice') or not os.getenv('ELEVENLABS_API_KEY') or x.get('confirm')!='GENERATE': abort(409)
        if not x.get('prompt') or len(x['prompt'])>2000: abort(400)
        if action=='Voice' and not re.fullmatch(r'[A-Za-z0-9_-]+',x.get('voice_id','')): abort(400)
        return cloud.table('artist_jobs',data=dict(artist_id=aid,action=action,details=x,state='Queued',due_at=now()),method='POST')[0]

    @bp.post('/api/workspace/<int:aid>/broadcast')
    def broadcast(aid):
        x=request.json or {}; platform=x.get('platform')
        if platform not in STREAMS or not os.getenv(STREAMS[platform]) or x.get('confirm')!='BROADCAST': abort(409)
        release=approved_release(aid,x.get('release_id'))
        link=cloud.one('release_assets',{'artist_id':cloud.eq(aid),'release_id':cloud.eq(release['id']),'purpose':'eq.video'})
        try: due=datetime.fromisoformat(x['due'].replace('Z','+00:00'))
        except (ValueError,KeyError): abort(400)
        if due.tzinfo is None or due<=datetime.now(timezone.utc):
            raise cloud.CloudError(400,'Choose a future broadcast time.')
        return cloud.table('artist_jobs',data=dict(artist_id=aid,action='Broadcast',state='Queued',due_at=due.isoformat(),
            details=dict(platform=platform,release_id=release['id'],revision=release['rev'],video_id=link['asset_id'])),method='POST')[0]

    @bp.post('/api/workspace/<int:aid>/jobs/<int:job_id>/cancel')
    def cancel_job(aid,job_id):
        from cloud_worker import ACTIVE
        j=cloud.one('artist_jobs',{'id':cloud.eq(job_id),'artist_id':cloud.eq(aid)})
        if j['action']=='Movement' or j['state'] not in ('Queued','Running'): abort(409)
        job_change(j,'Cancelled')
        if job_id in ACTIVE:ACTIVE[job_id].terminate()
        return {'ok':True}

    @bp.post('/api/workspace/settings')
    def settings():
        x=request.json or {}; name=x.get('name'); key=str(x.get('key','')).strip()
        if name not in ('FAL_KEY','ELEVENLABS_API_KEY',*STREAMS.values()) or not key or len(key)>2048: abort(400)
        if name in STREAMS.values():
            if urlparse(key).scheme not in ('rtmp','rtmps') or not urlparse(key).hostname: abort(400)
        elif not re.fullmatch(r'[A-Za-z0-9_.:-]{12,512}',key): abort(400)
        set_key('.env',name,key); os.environ[name]=key
        return {'ok':True}

    app.register_blueprint(bp)
