"""Check every video packet against the private cut list, and decode the entire soundtrack."""
import subprocess
from after_hours_edit import OUT, FPS, arrangement, get_ffmpeg_exe, ff

def verify():
    rows=arrangement()
    # framecrc exposes packet timestamps without decoding the repeated 1080p GOPs.
    report=subprocess.check_output([get_ffmpeg_exe(),'-v','error','-xerror','-i',OUT,
        '-map','0:v','-map','0:a','-c:v','copy','-ac','1','-ar','48000',
        '-c:a','pcm_s16le','-f','framecrc','-'],text=True)
    lines=report.splitlines()
    samples=sum(int(line.split(',')[3]) for line in lines if line.startswith('1,'))
    assert abs(samples-3600*48000)<=1024,samples
    print('Decoded soundtrack:',samples/48000,'seconds')
    base=next(line.split()[-1] for line in lines if line.startswith('#tb 0:'))
    num,den=map(int,base.split('/'))
    packets=[l.split(',') for l in lines if l.startswith('0,')]
    assert len(packets)==3600*FPS,len(packets)
    for i,packet in enumerate(packets):
        assert int(packet[2])*num*FPS==i*den,(i,packet)
    for start,_,_,_ in rows:
        assert 'F=0x0' not in ','.join(packets[start*FPS])
    print('Verified',len(packets),'evenly timed frames,',len(rows),'shots')
    sample=OUT.with_name('After-Hours-preview.mp4')
    ff('-ss','8','-i',OUT,'-t','48','-vf','scale=1280:720','-c:v','libx264','-threads','5',
       '-preset','veryfast','-crf','20','-c:a','aac','-b:a','192k','-movflags','+faststart',sample)
    print(sample)

if __name__=='__main__':
    verify()
