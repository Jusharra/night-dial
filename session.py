"""Compose a continuous 60-minute instrumental rehearsal. No external samples."""
from pathlib import Path
import subprocess
import numpy as np
from imageio_ffmpeg import get_ffmpeg_exe

R = 32000
BAR = 2 * R
rng = np.random.default_rng(204)
pi = np.pi
progressions = [
 [45,41,40,43],[41,43,45,45],[38,40,41,43],[45,36,41,40],
 [41,40,38,45],[38,41,45,43],[45,43,41,38],[36,43,45,41],
 [40,45,38,43],[41,45,43,40],[38,43,36,41],[45,40,41,45]]
scale = [0,2,4,5,7,9,11]

def sound(note,voice):
    t=np.arange(2*BAR)/R
    p=t*2*pi*440*2**((note-69)/12)
    if voice==0:
        y=(np.sin(p)+.24*np.sin(2*p))*np.exp(-6*t)
    elif voice==1:
        y=(np.sin(p+.55*np.sin(2*p)*np.exp(-5*t))+.35*np.sin(p*1.002))*np.exp(-1.55*t)
    elif voice==2:
        y=np.sin(p+1.3*np.sin(3*p)*np.exp(-18*t))*np.exp(-4*t)
    else:
        y=np.sin(p+.035*np.sin(t*31))*np.exp(-.7*t)*np.minimum(1,t*1.8)
    return (y*np.minimum(1,t*90)*np.clip((4-t)*6,0,1)).astype('f')

def compose():
    synth={}
    t=np.arange(R//2)/R
    kick=.66*np.sin(2*pi*(47*t+3.4*(1-np.exp(-44*t))))*np.exp(-10*t)
    noise=rng.normal(size=len(t))
    hats=np.diff(noise,prepend=0)*np.exp(-29*t)
    clap=np.convolve(noise,np.ones(7)/7,'same')*np.exp(-21*t)*(1+.5*np.cos(320*t))
    bus=np.zeros((BAR*4,2),dtype='f')
    def add(pos,y,amp,pan=0):
        start=round(pos*R/2)
        region=bus[start:start+len(y)]
        region[:,0]+=y*amp*(1-pan)
        region[:,1]+=y*amp*(1+pan)
    def play(pos,n,v,amp,pan=0):
        if (n,v) not in synth:synth[n,v]=sound(n,v)
        add(pos,synth[n,v],amp,pan)
    duck=.48+.52*np.minimum(1,(np.arange(BAR)%16000)/5300)
    for scene,roots in enumerate(progressions):
        motif=rng.integers(0,5,8)
        swing=(scene%4)*.018
        for b in range(150):
            bar=scene*150+b
            root=roots[(b//(2 if scene%3 else 4))%4]
            degree=scale.index(root%12)
            chord=[36+scale[(degree+i)%7]+12*((degree+i)//7) for i in (0,2,4,6,8)]
            drop=56<=b<64 or 112<=b<120 or bar<8 or bar>=1792
            for beat in range(4):
                if not drop and not (b%16==15 and beat==3):
                    add(beat,kick,1)
                if beat%2 and not drop and b>7:
                    add(beat,clap,.23+scene%3*.035,.07)
                if not drop or b%8>=5:
                    add(beat+.5,hats,.039+.009*(b%3),.19)
                    if scene%2 and b%32>=16:add(beat+.75+swing,hats,.022,-.3)
            if not drop:
                for i,pos in enumerate([[.38,1.5,2.4,3.5],[.5,1.27,2.5,2.8,3.5],[.32,.8,1.5,2.36,3.28]][scene%3]):
                    play(pos,root+(12 if i==2 else 0),0,.29)
            for j,n in enumerate(chord[1:]):
                amp=.045 if not drop else .065
                play(0,n+12,1,amp,(j-1.5)*.32)
                if b%32<16 or drop:play(0,n+12,3,.023,(1.5-j)*.39)
                if 16<=b%32<28:play(2.5+swing,n+12,1,.048,(1.5-j)*.24)
            if 12<=b<143 and b%8 not in [3,7]:
                for j,pos in enumerate([[.5,1.28,2.5,3],[0,1.5,2.78],[.78,1.5,2.5,3.5]][scene%3]):
                    n=chord[motif[(j+4*(b%2))%8]]+24
                    if n>86:n-=12
                    if b%32>23 and j%2:continue
                    for echo in range(3):play(pos+echo*.75,n,2,.084*.35**echo,.26*(-1)**echo)
            frame=bus[:BAR].copy()
            if not drop:frame*=np.maximum(.8,duck)[:,None]
            if bar==0:frame*=np.linspace(0,1,BAR)[:,None]
            if bar>=1796:frame*=np.linspace(1800-bar,1799-bar,BAR)[:,None]/4
            yield (np.tanh(frame*1.5)*30000).astype('<i2').tobytes()
            bus[:-BAR]=bus[BAR:].copy()
            bus[-BAR:]=0

if __name__=='__main__':
    path=Path('renders/after-hours.mp3')
    with subprocess.Popen([get_ffmpeg_exe(),'-y','-loglevel','error','-f','s16le','-ar',str(R),'-ac','2','-i','pipe:0','-b:a','128k',str(path)],stdin=subprocess.PIPE) as proc:
        for chunk in compose():proc.stdin.write(chunk)
        proc.stdin.close()
        if proc.wait():raise RuntimeError('Audio encoding failed')
