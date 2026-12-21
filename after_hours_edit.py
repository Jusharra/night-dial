"""Cut the two private Sol Vale takes to the original 120 BPM After Hours master."""
import csv
from pathlib import Path
from random import Random
import subprocess
from tempfile import TemporaryDirectory
from imageio_ffmpeg import get_ffmpeg_exe

ROOT = Path(__file__).resolve().parent
TAKES = ROOT / 'private' / 'sol-take'
MASTER = ROOT / 'renders' / 'after-hours.mp3'
OUT = TAKES / 'After-Hours-Sol-Vale.mp4'
FPS = 24


def arrangement():
    # Bars follow session.py. Each phrase starts on a downbeat.
    rng = Random(120)
    regular = [(4,4,4,4), (6,2,4,4), (4,2,6,4), (4,4,6,2), (2,4,4,6)]
    lift = [(2,2,4,2,2,4), (4,2,2,4,2,2), (3,1,4,4,2,2), (2,2,4,4,3,1)]
    calm = [(8,8), (6,4,4,2), (4,4,4,4)]
    last = {}
    rows = []
    for chapter in range(12):
        for bar in range(0,150,8):
            start = chapter*300 + bar*2
            soft = bar in (56,112) or start in (0,3584)
            if bar==144:
                pattern = (6,6) if chapter==11 else (4,4,2,2)
            elif soft:
                pattern = (8,8) if start==0 else rng.choice(calm)
            elif bar in (16,48,64,104,120,136):
                pattern = rng.choice(lift)
            else:
                pattern = rng.choice(regular)
            for seconds in pattern:
                camera = 'profile' if len(rows)%2==0 else 'mixer'
                choices = list(range(0,9-seconds))
                if len(choices)>1 and last.get(camera) in choices:
                    choices.remove(last[camera])
                offset = rng.choice(choices)
                if start==3594:
                    offset=2
                rows.append((start,camera,offset,seconds))
                last[camera]=offset
                start+=seconds
    assert sum(d for _,_,_,d in rows)==3600
    assert all(t+d==rows[i+1][0] and a!=rows[i+1][1] for i,(t,a,o,d) in enumerate(rows[:-1]))
    assert all(o+d<=8 for _,_,o,d in rows)
    return rows


def ff(*args):
    subprocess.run([get_ffmpeg_exe(),'-nostdin','-v','error','-xerror','-y',*args],check=True)


def render():
    rows=arrangement()
    with TemporaryDirectory(dir=TAKES) as temp:
        work=Path(temp)
        for camera,src in [('mixer','original.mp4'),('profile','original-02.mp4')]:
            ff('-i',TAKES/src,'-an','-vf','pad=1920:1080:2:0:black','-c:v','libx264',
               '-preset','fast','-threads','5','-crf','20','-maxrate','5800k','-bufsize','9000k',
               '-g','24','-sc_threshold','0','-bf','0','-pix_fmt','yuv420p',work/(camera+'.mp4'))
        # With closed 1-second GOPs every edit is a clean random access point.
        with (work/'edit.ffconcat').open('w',encoding='ascii') as f:
            f.write('ffconcat version 1.0\n')
            for _,camera,offset,seconds in rows:
                f.write(f'file {camera}.mp4\ninpoint {offset}\noutpoint {offset+seconds}\nduration {seconds}\n')
        ff('-f','concat','-i',work/'edit.ffconcat','-i',MASTER,'-map','0:v:0','-map','1:a:0',
           '-c:v','copy','-c:a','aac','-b:a','192k','-ar','48000','-t','3600',
           '-metadata','title=After Hours | Sol Vale — Two-camera preview',
           '-metadata','artist=Night Dial','-movflags','+faststart',work/'hour.mp4')
        (work/'hour.mp4').replace(OUT)
    with OUT.with_suffix('.csv').open('w',newline='') as f:
        writer=csv.writer(f)
        writer.writerow(['start_seconds','camera','source_seconds','duration_seconds'])
        writer.writerows(rows)
    print(len(rows),'shots,',OUT.stat().st_size,'bytes')


if __name__=='__main__':
    render()
