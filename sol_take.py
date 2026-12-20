"""One owner-triggered image-to-video take. Never resubmit a pending job."""
import json
import os
from pathlib import Path
import subprocess
from urllib.parse import urlparse
from urllib.request import Request, urlopen
from imageio_ffmpeg import get_ffmpeg_exe

DIR = Path("private/sol-take")
VIDEO = DIR/"sol-vale-08.mp4"
CUE = DIR/"four-bars.wav"
JOB = DIR/"request.json"
MODEL = 'fal-ai/veo3.1/fast/image-to-video'
PROMPT = """One continuous locked-off cinematic shot using the supplied photo as frame one.
Preserve Sol Vale's exact face, hair, headphones, jacket, hands, controller layout, loft and light.
Do not add titles, graphics, or other people. Keep her recognizable and her face clear.
Eight seconds, 120 BPM, 16 beats. Restrained deep-house groove. She breathes and
shifts her shoulders slightly on alternating beats with a relaxed head nod every half second.
0–2 s: her gaze drops to the mixer. Thumb and index finger of the nearer hand
settle naturally on the knob already beneath them. 2–4 s: turn it clockwise a quarter
turn with a controlled wrist rotation while the other hand rests. 4–6 s: ease the
knob back slightly, release and settle fingertips by the dial. 6–8 s: slight smile,
look toward the decks and settle back into the opening pose. Maintain physical
contact, realistic finger joints, five fingers per hand and stable hardware throughout."""


def cue():
    DIR.mkdir(parents=True,exist_ok=True)
    subprocess.run([get_ffmpeg_exe(),'-v','error','-y','-i','renders/after-hours.mp3',
                    '-ss','00:00:32','-t','8','-ar','48000',CUE],check=True)


def finish(source):
    cue()
    tmp=DIR/"review.tmp.mp4"
    subprocess.run([get_ffmpeg_exe(),'-v','error','-y','-protocol_whitelist','file',
                    '-i',source,'-i',CUE,'-map','0:v:0','-map','1:a:0','-t','8',
                    '-vf','fps=24','-c:v','libx264','-crf','17','-preset','fast','-threads','4',
                    '-pix_fmt','yuv420p','-c:a','aac','-b:a','192k','-movflags','+faststart',tmp],check=True)
    import imageio_ffmpeg
    if imageio_ffmpeg.count_frames_and_secs(str(tmp))[0]!=192:
        raise ValueError('Expected 192 frames')
    tmp.replace(VIDEO)


def fal(url, body=None):
    if urlparse(url).hostname!='queue.fal.run' or urlparse(url).scheme!='https':
        raise ValueError('Invalid queue endpoint')
    req=Request(url, json.dumps(body).encode() if body else None,
                {'Authorization':'Key '+os.environ['FAL_KEY'],'Content-Type':'application/json'})
    with urlopen(req,timeout=35) as r:
        return json.load(r)


def submit():
    DIR.mkdir(parents=True,exist_ok=True)
    if VIDEO.exists() or not os.getenv('FAL_KEY'):
        raise ValueError('Already rendered or key missing')
    # Reserve this take before making a network call. Ambiguous failures need manual review.
    with JOB.open('x') as f:
        json.dump({'status':'Check provider history before retrying'},f)
    info=fal('https://queue.fal.run/'+MODEL,dict(
        prompt=PROMPT,image_url='https://nightdial.netlify.app/sol.png',
        duration='8s',resolution='1080p',aspect_ratio='16:9',generate_audio=False))
    JOB.write_text(json.dumps(info))


def check_take():
    if VIDEO.exists():
        return 'Ready'
    if not JOB.exists():
        return 'Waiting for approval' if os.getenv('FAL_KEY') else 'No local fal connection'
    info=json.loads(JOB.read_text())
    if not info.get('status_url'):
        return info['status']
    status=fal(info['status_url'])['status']
    if status=='COMPLETED':
        result=fal(info['response_url'])
        url=result['video']['url']
        parsed=urlparse(url)
        if parsed.scheme!='https' or not (parsed.hostname=='fal.media' or parsed.hostname.endswith('.fal.media')):
            raise ValueError('Check video URL')
        raw=DIR/'original.mp4'
        with urlopen(url,timeout=90) as response:
            raw.write_bytes(response.read(100_000_000))
        finish(raw)
        return 'Ready'
    return status

if __name__=='__main__':
    cue()
