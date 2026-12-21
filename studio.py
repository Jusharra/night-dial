"""Local owner console. Only dist/ is intended for a public host."""
import json, os, re, secrets, sqlite3, subprocess, threading, time, uuid
from datetime import datetime, timezone
from pathlib import Path
import sol_take, movement
from urllib.request import Request, urlopen
from flask import Flask, request, abort, send_from_directory, session, send_file, redirect
from dotenv import load_dotenv
from imageio_ffmpeg import get_ffmpeg_exe

load_dotenv(".env")
import cloud_store, cloud_workspace, cloud_worker
app = Flask(__name__, static_folder=None)
app.config.update(SECRET_KEY=secrets.token_hex(32), SESSION_COOKIE_SAMESITE="Strict",
                  MAX_CONTENT_LENGTH=250_000_000, TRUSTED_HOSTS=["127.0.0.1","localhost"])
ROOT = Path("private")
STREAM = {"YouTube":"YOUTUBE_RTMP_URL","Twitch":"TWITCH_RTMP_URL"}
TOKEN = secrets.token_urlsafe(32)
KINDS = ["Artists","Releases","Licenses","Income","Events","Contacts","Distribution"]
PILOT = {"sol.png":"sol.png","last-train.mp4":"renders/last-train.mp4",
         "teaser.mp4":"renders/teaser.mp4","mix.wav":"renders/mix.wav"}
ACTIVE = {}


from contextlib import contextmanager, closing

@contextmanager
def db():
    with closing(sqlite3.connect(ROOT/"studio.db",timeout=10)) as connection:
        with connection:
            yield connection


movement.install(app,db,lambda: ROOT)
cloud_workspace.install(app)

def init():
    ROOT.mkdir(exist_ok=True)
    with db() as c:
        movement.schema(c)
        c.executescript("""
        CREATE TABLE IF NOT EXISTS records(id INTEGER PRIMARY KEY,kind TEXT,data TEXT,rev INTEGER DEFAULT 1);
        CREATE TABLE IF NOT EXISTS history(id INTEGER,rev INTEGER,data TEXT,at TEXT DEFAULT CURRENT_TIMESTAMP);
        CREATE TABLE IF NOT EXISTS jobs(id INTEGER PRIMARY KEY,action TEXT,data TEXT,due REAL,state TEXT,result TEXT);
        UPDATE jobs SET state='Interrupted' WHERE state='Running';
        """)
        if not c.execute("SELECT count(*) FROM records").fetchone()[0]:
            for name,genre in zip(["Sol Vale","Moss Reed","Ivy Relay","Oren Clay","Nia Prism"],
                                  ["Deep house","Jazz beats","Broken beats","Percussive soul","Synth funk"]):
                insert(c,"Artists",dict(Name=name,Genre=genre,Portrait="sol.png" if name=="Sol Vale" else ""))
            insert(c,"Releases",dict(Title="Last Train",Artist="1",Video="last-train.mp4",
                   Audio="mix.wav",Status="Review",Format="Listening set",BPM="120"))

def insert(c,kind,data):
    return c.execute("INSERT INTO records(kind,data) VALUES(?,?)",(kind,json.dumps(data))).lastrowid


@app.before_request
def protect():
    login_paths=("/admin","/admin/","/api/login","/api/login/email","/api/login/token")
    if not session.get("owner") and request.path not in login_paths:
        abort(401)
    if request.path.startswith("/api/"):
        if request.method=="POST" and request.headers.get("X-Studio")!="owner":
            abort(403)
        if request.path not in login_paths and not session.get("owner"):
            abort(401)
        # The new portal has one source of truth. Prevent the prior SQLite write
        # routes from creating unbacked or conflicting renders after migration.
        if app.config.get('CLOUD_WORKSPACE') and request.method=='POST' and not (
             request.path.startswith('/api/workspace') or request.path in login_paths or request.path=='/api/logout'):
            abort(409)


@app.after_request
def headers(response):
    response.headers["X-Content-Type-Options"]="nosniff"
    response.headers["X-Frame-Options"]="DENY"
    response.headers["Cache-Control"]="no-store"
    return response


@app.post("/api/login")
def login():
    if not secrets.compare_digest(request.json["key"].encode(),TOKEN.encode()):
        abort(401)
    session["owner"]=True
    return {}

@app.post('/api/login/email')
def login_email():
    cloud_workspace.start_login(request.json.get('email',''))
    return {'ok':True}

@app.post('/api/login/token')
def login_token():
    cloud_workspace.verify_login(request.json.get('token'))
    session['owner']=True
    return {'ok':True}


@app.post("/api/logout")
def logout():
    session.clear()
    return {}


@app.get("/api/state")
def state():
    with db() as c:
        return dict(records=[dict(id=i,kind=k,data=json.loads(d),rev=r) for i,k,d,r in c.execute("SELECT * FROM records")],
            jobs=[dict(id=i,action=a,details=json.loads(d),due=t,state=s,result=r)
                  for i,a,d,t,s,r in c.execute("SELECT * FROM jobs ORDER BY id DESC LIMIT 100")],
            assets=list(PILOT)+sorted(p.name for p in ROOT.glob("*.*") if re.fullmatch("[a-f0-9]{32}\\.(mp3|mp4|wav|jpg|png)",p.name)),
            connected=[k for k,v in STREAM.items() if os.getenv(v)],eleven=bool(os.getenv("ELEVENLABS_API_KEY")))


@app.post("/api/save")
def save():
    x=request.json
    k,d=x["kind"],x["data"]
    if k not in KINDS or not isinstance(d,dict) or not d or not all(isinstance(v,str) and len(v)<10000 for v in d.values()):
        abort(400)
    if k=="Licenses" and (not d.get("Licensee") or not d.get("Start") or d["Start"]>d.get("Expiry","")):
        abort(400)
    if k=="Releases" and d.get("Status")=="Approved" and not d.get("Evidence","").strip():
        abort(400)
    with db() as c:
        i=x.get("id")
        if i:
            c.execute("INSERT INTO history(id,rev,data) SELECT id,rev,data FROM records WHERE id=?",(i,))
            if not c.execute("UPDATE records SET data=?,rev=rev+1 WHERE id=? AND kind=? AND rev=?",
                             (json.dumps(d),i,k,x["rev"])).rowcount:
                abort(409)
        else:
            i=insert(c,k,d)
    return {"id":i}


def asset(name):
    if name in PILOT:
        return Path(PILOT[name])
    if not re.fullmatch(r"[0-9a-f]{32}\.(mp3|mp4|wav|jpg|png)",name):
        abort(404)
    return ROOT/name


@app.get("/api/files/<name>")
def download(name):
    return send_file(asset(name).resolve(),as_attachment=True)


@app.post("/api/upload")
def upload():
    f=request.files["file"]
    ext=Path(f.filename).suffix.lower()
    if ext not in [".mp3",".wav",".png",".jpg",".mp4"]:
        abort(400)
    head=f.read(16)
    if not {".mp3":head.startswith((b"ID3",b"\xff")), ".wav":head.startswith(b"RIFF") and head[8:12]==b"WAVE",
            ".png":head.startswith(b"\x89PNG"),".jpg":head.startswith(b"\xff\xd8"),".mp4":head[4:8]==b"ftyp"}[ext]:
        abort(400)
    f.seek(0)
    name=uuid.uuid4().hex+ext
    f.save(asset(name))
    return {"name":name}


def approved(c,x):
    row=c.execute("SELECT data,rev FROM records WHERE kind='Releases' AND id=?",(x.get("Release"),)).fetchone()
    if not row:
        abort(400)
    d=json.loads(row[0])
    if d.get("Status")!="Approved" or not d.get("Evidence") or x.get("revision",row[1])!=row[1]:
        abort(409)
    x["revision"]=row[1]
    return d["Video"]


@app.post("/api/queue")
def queue():
    x=request.json
    a=x["Action"]
    due=float(x.get("due") or time.time())
    with db() as c:
        if a in STREAM:
            if not os.getenv(STREAM[a]) or x.get("Confirm")!="BROADCAST":
                abort(400)
            x["Video"]=approved(c,x)
        elif a in ("Music","Voice"):
            if not os.getenv("ELEVENLABS_API_KEY") or x.get("Confirm")!="GENERATE" or not x.get("Prompt"):
                abort(400)
            if a=="Voice" and not re.fullmatch("[a-zA-Z0-9_-]+",x.get("VoiceID","")):
                abort(400)
        elif a=="Render":
            if not x.get("Portrait") or not x.get("Audio"):
                abort(400)
            for key in ("Portrait","Audio","Intro"):
                if x.get(key):
                    asset(x[key])
        else:
            abort(400)
        c.execute("INSERT INTO jobs(action,data,due,state) VALUES(?,?,?,'Queued')",(a,json.dumps(x),due))
    return {}


@app.post("/api/stop/<int:i>")
def stop(i):
    with db() as c:
        c.execute("UPDATE jobs SET state='Stopped' WHERE id=? AND state IN ('Queued','Running')",(i,))
    if i in ACTIVE:
        ACTIVE[i].terminate()
    return {}


def execute(i,a,x):
    name=uuid.uuid4().hex
    if a=="After Hours":
        output=asset(name+".mp4")
        def run_segment(args):
            with db() as c:
                c.execute("BEGIN IMMEDIATE")
                if c.execute("SELECT state FROM jobs WHERE id=?",(i,)).fetchone()[0]!="Running":
                    raise RuntimeError("Stopped")
                process=subprocess.Popen(args,stderr=subprocess.DEVNULL,stdout=subprocess.DEVNULL)
                ACTIVE[i]=process
            try:
                if process.wait():
                    raise RuntimeError("Render failed")
            finally:
                ACTIVE.pop(i,None)
        return movement.assemble(ROOT,x,output,run_segment)
    if a in ("Music","Voice"):
        route,body=(("music",dict(prompt=x["Prompt"],music_length_ms=30000,force_instrumental=True))
            if a=="Music" else ("text-to-speech/"+x["VoiceID"],dict(text=x["Prompt"],model_id="eleven_multilingual_v2")))
        req=Request("https://api.elevenlabs.io/v1/"+route,json.dumps(body).encode(),
                    {"xi-api-key":os.environ["ELEVENLABS_API_KEY"],"Content-Type":"application/json"})
        with urlopen(req,timeout=180) as response:
            if not response.headers.get_content_type().startswith("audio/"):
                raise ValueError()
            asset(name+".mp3").write_bytes(response.read())
        return name+".mp3"
    args=[get_ffmpeg_exe(),"-nostdin","-loglevel","error","-protocol_whitelist","file"]
    if a=="Render":
        out=asset(name+".mp4")
        args+=["-loop","1","-i",asset(x["Portrait"]),"-protocol_whitelist","file","-i",asset(x["Audio"])]
        if x.get("Intro"):
            args+=["-protocol_whitelist","file","-i",asset(x["Intro"]),"-filter_complex",
                   "[1:a][2:a]amix=inputs=2:duration=first:weights=0.7 1:normalize=0,alimiter[a]","-map","0:v","-map","[a]"]
        args+=["-vf","scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720",
               "-pix_fmt","yuv420p","-c:v","libx264","-preset","veryfast","-threads","4","-c:a","aac","-shortest",out]
    else:
        with db() as c:
            source=approved(c,x)
        url=os.environ[STREAM[a]]
        if not url.startswith(("rtmp://","rtmps://")):
            raise ValueError()
        args+=["-re","-i",asset(source),"-c:v","libx264","-pix_fmt","yuv420p","-r","30","-g","60",
               "-b:v","3500k","-c:a","aac","-ar","48000","-f","flv",url]
    with db() as c:
        c.execute("BEGIN IMMEDIATE")
        if c.execute("SELECT state FROM jobs WHERE id=?",(i,)).fetchone()[0]!="Running":
            return ""
        proc=subprocess.Popen(args,stderr=subprocess.DEVNULL,stdout=subprocess.DEVNULL)
        ACTIVE[i]=proc
    try:
        if proc.wait():
            raise RuntimeError()
    finally:
        ACTIVE.pop(i,None)
    return out.name if a=="Render" else "Sent"


def work():
    while True:
        with db() as c:
            row=c.execute("SELECT id,action,data FROM jobs WHERE state='Queued' AND due<=? ORDER BY due LIMIT 1",(time.time(),)).fetchone()
            if row:
                i,a,d=row
                if not c.execute("UPDATE jobs SET state='Running' WHERE id=? AND state='Queued'",(i,)).rowcount:
                    continue
        if not row:
            time.sleep(2)
            continue
        try:
            result=execute(i,a,json.loads(d))
            status="Done"
        except Exception as exc:
            status,result="Failed",type(exc).__name__
        with db() as c:
            c.execute("UPDATE jobs SET state=?,result=? WHERE id=? AND state='Running'",(status,result,i))


take_lock=threading.Lock()


@app.get("/take")
def take():
    if app.config.get("CLOUD_WORKSPACE"):
        return redirect("/admin/#artist/1/overview")
    return send_file("take.html")


@app.get("/api/take/cue")
def take_cue():
    if not sol_take.CUE.exists():
        sol_take.cue()
    return send_file(sol_take.CUE)


@app.get("/api/take/video")
def take_video():
    if not sol_take.VIDEO.exists():
        abort(404)
    return send_file(sol_take.VIDEO)


@app.post("/api/take/<action>")
def take_action(action):
    with take_lock:
        try:
            if action=="submit" and request.data==b"ONE TAKE":
                sol_take.submit()
            elif action=="finish" and not sol_take.VIDEO.exists() and not sol_take.JOB.exists():
                raw=request.get_data()
                if raw[4:8]!=b'ftyp':
                    abort(400)
                sol_take.DIR.mkdir(parents=True,exist_ok=True)
                path=sol_take.DIR/"import.mp4"
                path.write_bytes(raw)
                sol_take.finish(path)
            elif action!="status":
                abort(409)
            status=sol_take.check_take()
            return dict(status=status,prompt=sol_take.PROMPT,canOrder=status=="Waiting for approval")
        except (OSError,ValueError,KeyError,subprocess.SubprocessError):
            abort(422)


@app.get("/owner.js")
def owner_ui():
    return send_file("src/owner.js")


@app.get("/admin")
@app.get("/admin/")
def admin():
    if not session.get('owner'):
        return send_file('login.html')
    if app.config.get('CLOUD_WORKSPACE'):
        return send_from_directory('dist','admin/index.html')
    return send_file('admin.html')


@app.get("/studio")
@app.get("/studio/")
def rehearsal():
    if app.config.get('CLOUD_WORKSPACE'):
        return redirect('/admin/#artist/1/movement')
    return send_from_directory("dist", "studio/index.html")


@app.get("/")
@app.get("/<path:path>")
def site(path="index.html"):
    if path != "index.html" and not re.fullmatch(r"(?:_astro|media)/[a-zA-Z0-9_.-]+|sol[.]png",path):
        abort(404)
    return send_from_directory("dist",path)


if __name__=="__main__":
    from waitress import serve
    init()
    (ROOT/"owner-key.txt").write_text(TOKEN)
    print("Open http://127.0.0.1:4319/admin with private/owner-key.txt",flush=True)
    app.config['CLOUD_WORKSPACE']=cloud_store.configured()
    if app.config['CLOUD_WORKSPACE'] and os.getenv('NIGHT_DIAL_HOSTED_WORKER')=='1':
        print('Supabase hosted worker owns the queue; local production worker disabled.',flush=True)
    elif app.config['CLOUD_WORKSPACE']:
        # If Supabase is temporarily offline, the dashboard reports the problem;
        # do not start the old billable SQLite worker as a silent fallback.
        try: cloud_worker.recover_jobs()
        except cloud_store.CloudError: print('Supabase unavailable during initial recovery',flush=True)
        for step,interval in ((cloud_worker.movement_step,7),(cloud_worker.production_step,8),(cloud_worker.broadcast_step,12)):
            threading.Thread(target=cloud_worker.worker,args=(step,interval),daemon=True).start()
    else:
        threading.Thread(target=movement.worker,args=(db,ROOT),daemon=True).start()
        for _ in range(2):
            threading.Thread(target=work,daemon=True).start()
    serve(app,host="127.0.0.1",port=4319,max_request_body_size=250_000_000)


