"""Authenticated Night Dial shot library and one-at-a-time fal queue."""
import base64
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import re
import subprocess
import threading
import time
import uuid
from urllib.request import urlopen
from urllib.parse import urlparse
from urllib.error import HTTPError
from flask import abort, request, send_file
from imageio_ffmpeg import get_ffmpeg_exe, count_frames_and_secs
from sol_take import fal

MODEL = 'https://queue.fal.run/minimax/h3-max/image-to-video'
PLAN = json.loads(Path('src/sol-plan.json').read_text(encoding='utf-8-sig'))
RATE = 128
LOCK = threading.Lock()


def schema(c):
    c.executescript("""
    CREATE TABLE IF NOT EXISTS movements (
        id INTEGER PRIMARY KEY CHECK(id BETWEEN 1 AND 36), prompt TEXT NOT NULL,
        state TEXT NOT NULL, remote TEXT, video TEXT, issue TEXT, updated REAL
    );
    CREATE TABLE IF NOT EXISTS movement_log (
        id INTEGER, action TEXT, at TEXT DEFAULT CURRENT_TIMESTAMP, detail TEXT
    );
    UPDATE movements SET state='Check provider' WHERE state='Submitting';
    UPDATE movements SET state='Ready',issue='Queue paused at restart' WHERE state='Queued';
    UPDATE movements SET state='Rendering' WHERE state='Downloading';
    """)
    for s in PLAN:
        direction = ("Environmental cutaway. Keep people and scenery natural. No added DJ."
            if s['cutaway'] else "Maintain Sol Vale's appearance, proportions, wardrobe and equipment exactly as visible in the reference. Grounded motion and natural hands. Do not introduce new subjects.")
        prompt = f"8 seconds, one continuous cinematic shot. {s['location']}. {s['light']} {s['action']} {direction} 120 BPM deep house, four bars. Smooth physical motion. No titles, dialogue, cuts or logos."
        c.execute("INSERT OR IGNORE INTO movements(id,prompt,state) VALUES(?,?,?)",
                  (s['id'],prompt,'Approved' if s['id']<=2 else 'Draft'))


def frame(root,i):
    return {1:Path('sol.png'),2:root/'sol-take/sol-headphone.png'}.get(i,root/'frames'/f'{i:02}.png')


def clip(root,i,name):
    if i<=2:
        return root/'sol-take'/('sol-vale-08.mp4' if i==1 else 'sol-vale-headphone-08.mp4')
    if name and re.fullmatch('[a-f0-9]{32}[.]mp4',name):
        return root/name


def normalize(root,source):
    out=root/(uuid.uuid4().hex+'.mp4')
    try:
        subprocess.run([get_ffmpeg_exe(),'-nostdin','-v','error','-xerror','-protocol_whitelist','file',
            '-i',source,'-ss','32','-i','renders/after-hours.mp3','-map','0:v:0','-map','1:a:0',
            '-t','8','-vf','fps=24,scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080',
            '-c:v','libx264','-pix_fmt','yuv420p','-threads','4','-preset','veryfast','-crf','18',
            '-c:a','aac','-movflags','+faststart',out],timeout=150,check=True,stderr=subprocess.PIPE)
        if count_frames_and_secs(str(out))[0]!=192:
            raise ValueError('Too short')
        return out.name
    except Exception:
        out.unlink(missing_ok=True)
        raise


def fetch_output(root,remote):
    link=fal(remote['response_url'])['video']['url']
    u=urlparse(link)
    if u.scheme!='https' or not (u.hostname=='fal.media' or (u.hostname or '').endswith('.fal.media')):
        raise ValueError('Unexpected provider host')
    src=root/'frames'/(uuid.uuid4().hex+'.mp4')
    with urlopen(link,timeout=90) as r:
        raw=r.read(125_000_001)
    if len(raw)>125_000_000 or raw[4:8]!=b'ftyp':
        raise ValueError('Invalid MP4')
    src.write_bytes(raw)
    return normalize(root,src)


def change(db,i,state,issue=None,remote=None,video=None):
    with db() as c:
        c.execute("""UPDATE movements SET state=?,issue=?,remote=coalesce(?,remote),
                     video=coalesce(?,video),updated=? WHERE id=?""",(state,issue,remote,video,time.time(),i))
        c.execute("INSERT INTO movement_log(id,action,detail) VALUES(?,?,?)",(i,state,issue))


def step(db,root):
    with db() as c:
        c.execute('BEGIN IMMEDIATE')
        row=c.execute("""SELECT id,state,prompt,remote FROM movements WHERE state IN ('Queued','Rendering')
                         ORDER BY state DESC,id LIMIT 1""").fetchone()
        if not row:
            return
        i,state,prompt,remote=row
        if state=='Queued':
            c.execute("UPDATE movements SET state='Submitting' WHERE id=?",(i,))
    try:
        if state=='Queued':
            encoded=base64.b64encode(frame(root,i).read_bytes()).decode()
            result=fal(MODEL,dict(image_url='data:image/png;base64,'+encoded,prompt=prompt,
                                  duration=8,resolution='1080P'))
            if not result.get('status_url') or not result.get('response_url'):
                raise ValueError('No job handle')
            change(db,i,'Rendering',remote=json.dumps(result))
        else:
            job=json.loads(remote)
            result=fal(job['status_url'])
            if result['status']=='COMPLETED':
                change(db,i,'Downloading')
                change(db,i,'Review',video=fetch_output(root,job))
            elif result['status'] not in ('IN_QUEUE','IN_PROGRESS'):
                raise RuntimeError('Provider status')
    except Exception as exc:
        error=f'HTTP {exc.code}' if isinstance(exc,HTTPError) else type(exc).__name__
        change(db,i,'Check provider',error+' — check fal history. No automatic resubmission.')
        with db() as c:
            c.execute("UPDATE movements SET state='Ready',issue='Batch paused after a provider error' WHERE state='Queued'")


def worker(db,root):
    while True:
        time.sleep(6)
        try:
            step(db,root)
        except Exception as error:
            print('Movement worker:',type(error).__name__,flush=True)


def install(app,db,root_fn):
    @app.get('/api/movements')
    def movements():
        root=root_fn()
        rows=[]
        with db() as c:
            for i,prompt,state,video,issue,remote in c.execute('SELECT id,prompt,state,video,issue,remote FROM movements ORDER BY id'):
                path=clip(root,i,video)
                rows.append(dict(id=i,prompt=prompt,state=state,frame=frame(root,i).is_file(),
                    video=bool(path and path.is_file()),file=video,issue=issue,submitted=bool(remote)))
        return dict(shots=rows,api=bool(os.getenv('FAL_KEY')),rate=RATE)

    @app.get('/api/movements/<int:i>/<kind>')
    def media(i,kind):
        with db() as c:
            record=c.execute('SELECT video FROM movements WHERE id=?',(i,)).fetchone()
        if not record or kind not in ('frame','video'):
            abort(404)
        path=frame(root_fn(),i) if kind=='frame' else clip(root_fn(),i,record[0])
        if not path or not path.is_file():
            abort(404)
        return send_file(path.resolve(),download_name=f'Sol-{i:02}'+path.suffix)

    @app.post('/api/movements/key')
    def save_key():
        from dotenv import set_key
        key=request.json.get('key','')
        if not re.fullmatch(r'[A-Za-z0-9_.:-]{12,512}',key):
            abort(400)
        with LOCK:
            if not set_key('.env','FAL_KEY',key)[0]:
                abort(500)
            os.environ['FAL_KEY']=key
        return {'ok':True}

    @app.post('/api/movements/export')
    def export():
        x=request.json
        ids=x.get('ids')
        seconds=x.get('seconds')
        if (not isinstance(ids,list) or not all(type(i)==int and 1<=i<=36 for i in ids)
                or len(set(ids))!=len(ids) or len(ids)<2 or seconds not in (60,3600)):
            abort(400)
        with db() as c:
            c.execute('BEGIN IMMEDIATE')
            if c.execute("SELECT 1 FROM jobs WHERE action='After Hours' AND state IN ('Queued','Running')").fetchone():
                abort(409)
            sources=[]
            for i in ids:
                state,video=c.execute('SELECT state,video FROM movements WHERE id=?',(i,)).fetchone()
                path=clip(root_fn(),i,video)
                if state!='Approved' or not path or not path.is_file():
                    abort(409)
                sources.append(dict(id=i,video=video))
            job=c.execute("INSERT INTO jobs(action,data,due,state) VALUES('After Hours',?,?,'Queued')",
                (json.dumps(dict(shots=sources,seconds=seconds)),time.time())).lastrowid
        return dict(job=job)

    @app.post('/api/movements/generate')
    def generate():
        x=request.json
        ids=x.get('ids')
        if not os.getenv('FAL_KEY'):
            abort(409)
        if not isinstance(ids,list) or not ids or not all(type(i)==int and 3<=i<=36 for i in ids):
            abort(400)
        if len(set(ids))!=len(ids) or x.get('confirm')!='GENERATE' or x.get('cents')!=RATE*len(ids):
            abort(400)
        with db() as c:
            c.execute('BEGIN IMMEDIATE')
            for i in ids:
                if not frame(root_fn(),i).is_file() or not c.execute(
                    """UPDATE movements SET state='Queued', issue=NULL WHERE id=? AND state='Ready'
                       AND remote IS NULL AND video IS NULL""",(i,)).rowcount:
                    abort(409)
                c.execute("INSERT INTO movement_log(id,action,detail) VALUES(?,'Queued',?)",(i,str(RATE)))
        return {'queued':len(ids)}

    @app.post('/api/movements/<int:i>/<action>')
    def action(i,action):
        if i<3 or i>36:
            abort(400)
        root=root_fn()
        (root/'frames').mkdir(exist_ok=True)
        with LOCK,db() as c:
            c.execute('BEGIN IMMEDIATE')
            state,remote,video=c.execute('SELECT state,remote,video FROM movements WHERE id=?',(i,)).fetchone()
            if action=='save' and state in ('Draft','Ready'):
                prompt=request.json.get('prompt','').strip()
                if not 15<=len(prompt)<=1800:
                    abort(400)
                c.execute("UPDATE movements SET prompt=?,state='Draft' WHERE id=?",(prompt,i))
            elif action=='ready' and state=='Draft' and frame(root,i).is_file():
                c.execute("UPDATE movements SET state='Ready' WHERE id=?",(i,))
            elif action=='cancel' and state=='Queued':
                c.execute("UPDATE movements SET state='Ready' WHERE id=?",(i,))
            elif action=='check' and state=='Check provider' and remote:
                c.execute("UPDATE movements SET state='Rendering',issue=NULL WHERE id=?",(i,))
            elif action=='clear' and state=='Check provider' and request.json.get('confirm')=='CHECKED':
                c.execute("UPDATE movements SET state='Draft',remote=NULL,issue=NULL WHERE id=?",(i,))
            elif action=='approve' and state=='Review' and video:
                c.execute("UPDATE movements SET state='Approved' WHERE id=?",(i,))
            elif action=='revise' and state in ('Review','Approved') and video:
                c.execute("UPDATE movements SET state='Draft',video=NULL,remote=NULL WHERE id=?",(i,))
            elif action=='frame' and state in ('Draft','Ready'):
                data=request.get_data()
                if not data.startswith(b'\x89PNG\r\n\x1a\n') or len(data)>10_000_000:
                    abort(400)
                path=frame(root,i)
                if path.exists():
                    path.replace(path.with_name(f'{i:02}-{uuid.uuid4().hex}.png'))
                path.write_bytes(data)
                c.execute("UPDATE movements SET state='Draft' WHERE id=?",(i,))
            elif action=='import' and state in ('Draft','Ready','Check provider'):
                data=request.get_data()
                if data[4:8]!=b'ftyp' or len(data)>125_000_000:
                    abort(400)
                src=root/'frames'/f'{i:02}-{uuid.uuid4().hex}.mp4'
                src.write_bytes(data)
                try:
                    output=normalize(root,src)
                except (subprocess.SubprocessError,ValueError,RuntimeError,OSError):
                    abort(422)
                c.execute("UPDATE movements SET state='Review',issue=NULL,video=? WHERE id=?",(output,i))
            else:
                abort(409)
            c.execute('INSERT INTO movement_log(id,action,detail) VALUES(?,?,?)',(i,action,video or remote))
        return {'ok':True}


def assemble(root, details, output, run):
    """Use a consistent 24 fps format and cut on every four-bar boundary."""
    seconds=details['seconds']
    shots=details['shots']
    with TemporaryDirectory(dir=root) as tmp:
        folder=Path(tmp)
        base=[get_ffmpeg_exe(),'-nostdin','-v','error','-xerror','-y']
        for shot in shots:
            source=clip(root,shot['id'],shot['video'])
            target=folder/(str(shot['id'])+'.mp4')
            run(base+['-i',source,'-an','-t','8','-vf',
                'fps=24,scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080,setsar=1',
                '-c:v','libx264','-threads','4','-pix_fmt','yuv420p','-preset','fast',
                '-crf','21','-maxrate','4500k','-bufsize','9000k','-g','24','-bf','0',
                '-video_track_timescale','24000',target])
            if count_frames_and_secs(str(target))[0]!=192:
                raise ValueError('Shot duration')
        playlist=folder/'edit.ffconcat'
        with playlist.open('w',encoding='ascii') as f:
            f.write('ffconcat version 1.0\n')
            for n in range((seconds+7)//8):
                shot=shots[n%len(shots)]
                f.write(f"file {shot['id']}.mp4\nduration 8\n")
        staged=folder/'after-hours.mp4'
        run(base+['-f','concat','-i',playlist,'-i','renders/after-hours.mp3',
            '-map','0:v:0','-map','1:a:0','-c:v','copy','-c:a','aac','-b:a','192k',
            '-t',str(seconds),'-movflags','+faststart',staged])
        staged.replace(output)
    return output.name
