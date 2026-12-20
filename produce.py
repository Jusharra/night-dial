"""Render Night Dial's first radio edit. Run from this folder."""
from pathlib import Path
import wave
import subprocess
import numpy as np
from imageio_ffmpeg import get_ffmpeg_exe

RATE = 44100
DURATION = 128
OUT = Path("renders")
TAU = np.pi * 2
CHORDS = [(41,57,60,64,67), (40,55,59,62,67), (33,55,60,64,71), (36,55,59,62,64)]


def compose():
    rng = np.random.default_rng(17)
    stems = {k: np.zeros((RATE * DURATION, 2), np.float32)
             for k in ("kit", "bass", "keys", "bells")}

    def hit(name, beat, signal, pan=0):
        start = int(beat * RATE / 2)
        clip = stems[name][start:start+len(signal)]
        clip += signal[:len(clip), None] * np.array([1-pan, 1+pan])

    def tone(name, beat, note, duration, level, pan=0):
        t = np.arange(int(RATE * duration)) / RATE
        phase = TAU * 440 * 2 ** ((note-69)/12) * t
        env = np.minimum(1, t*110) * np.minimum(1, (duration-t)*18)
        if name == "bass":
            signal = np.sin(phase) + .24*np.sin(2*phase)
        elif name == "keys":
            signal = np.sin(phase + .65*np.exp(-6*t)*np.sin(2*phase))
            env *= np.exp(-1.8*t) * (.42+.58*np.minimum(1, ((beat/2+t) % .5)*6))
        else:
            signal = np.sin(phase+1.25*np.sin(phase*3)*np.exp(-10*t))
            env *= np.exp(-4*t)
        hit(name, beat, signal*level*env, pan)

    t = np.arange(int(.45*RATE))/RATE
    kick = .67*np.sin(TAU*(49*t+2.9*(1-np.exp(-48*t))))*np.exp(-10*t)
    for bar in range(64):
        b = bar*4
        root, *keys = CHORDS[(bar//2) % 4]
        drop = 32 <= bar < 39 or bar >= 62
        for i in range(4):
            if not drop and not (bar in (15,31,39,55) and i == 3):
                hit("kit", b+i, kick)
            noise = rng.normal(size=len(t))
            if i%2 and 4 <= bar < 60 and not drop:
                clap = np.convolve(noise, np.ones(6)/6, mode="same")
                hit("kit", b+i, .32*clap*np.exp(-22*t)*(1+.6*np.cos(410*t)))
            if bar < 62 and bar not in range(32,36):
                hit("kit", b+i+.5, .058*np.diff(noise,prepend=0)*np.exp(-27*t), .23)
                if 16 <= bar < 56:
                    hit("kit", b+i+.79, .035*noise*np.exp(-65*t), -.4)
        if 4 <= bar < 60 and not drop:
            for pos, shift, length in [(0.32,0,.27),(1.5,0,.2),(2.36,12,.16),(2.83,7,.15),(3.5,0,.21)]:
                tone("bass", b+pos, root+shift, length, .32)
        for j, note in enumerate(keys):
            tone("keys", b, note, 1.96, .095, (j-1.5)*.28)
            if 8 <= bar < 56 and not drop:
                tone("keys", b+2.75, note, .54, .063, (.5-j)*.2)
        if 8 <= bar < 56 and bar%4 != 3:
            motif = [2,3,1,0] if bar < 32 else [3,1,2,1]
            for pos, j in zip([.5,1.28,2.5,3], motif):
                for echo in range(3):
                    tone("bells", b+pos+echo*.75, keys[j]+12, 1, .095*.35**echo, (-1)**echo*.32)
    fade = np.linspace(0,1,RATE*3)[:,None]
    for stem in stems.values():
        stem[:RATE//50] *= np.linspace(0,1,RATE//50)[:,None]
        stem[-len(fade):] *= fade[::-1]
    return stems


def save(name, data):
    with wave.open(str(OUT / (name+".wav")), "wb") as f:
        f.setparams((2,2,RATE,0,"NONE",""))
        f.writeframes((np.clip(data,-1,1)*32767).astype("<i2").tobytes())


def render(promo):
    width, height, start, seconds = (720,1280,80,16) if promo else (1280,720,0,DURATION)
    y = 848 if promo else 186
    base = "scale=-2:1280,crop=720:1280:iw*0.71-360:0,drawbox=y=790:w=iw:h=490:color=black@0.82:t=fill" if promo else "scale=1280:720"
    for label, offset, size, color in [
        ("N I G H T   /   D I A L     +     001",0,21,"0xff914e"),
        ("Last Train",56,86,"0xfff7e6"), ("DJ SOL VALE     /     DEEP HOUSE",178,22,"white"),
        ("VIRTUAL DJ     +     ORIGINAL MIX",322,16,"0xd6d2c8")]:
        base += rf",drawtext=fontfile='C\:/Windows/Fonts/arialbd.ttf':text='{label}':x=58:y={y+offset}:fontsize={size}:fontcolor={color}"
    filters = (f"[0:v]{base},loop=loop=-1:size=1:start=0,setpts=N/(25*TB)[art];[1:a]showwaves=s=480x84:mode=cline:rate=25:draw=full:colors=0xff914e:scale=sqrt,format=rgba[w];"
               f"[art][w]overlay=58:{y+219}:shortest=1[v]")
    target = OUT / ("teaser.mp4" if promo else "last-train.mp4")
    subprocess.run([get_ffmpeg_exe(),"-loglevel","error","-y","-i","sol.png",
                    "-ss",str(start),"-t",str(seconds),"-i",str(OUT/"mix.wav"),
                    "-filter_complex",filters,"-map","[v]","-map","1:a","-t",str(seconds),
                    "-c:v","libx264","-threads","4","-preset","veryfast","-crf","19","-pix_fmt","yuv420p",
                    "-c:a","aac","-b:a","192k","-movflags","+faststart",str(target)],check=True)


if __name__ == "__main__":
    OUT.mkdir(exist_ok=True)
    tracks = compose()
    for name, samples in tracks.items():
        save(name, samples * .75)
    mix = np.tanh(sum(tracks.values())*1.35)*.94
    assert np.isfinite(mix).all() and .08 < mix.std() < .4
    save("mix", mix)
    render(True)
    render(False)



