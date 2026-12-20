import subprocess
import wave
from pathlib import Path
from imageio_ffmpeg import get_ffmpeg_exe
import numpy as np

for name in ("bass", "kit", "bells", "keys", "mix"):
    with wave.open(f"renders/{name}.wav","rb") as f:
        assert (f.getnchannels(), f.getframerate(), f.getnframes()) == (2,44100,44100*128)
        audio = np.frombuffer(f.readframes(f.getnframes()), dtype="<i2")
        assert 1000 < audio.max() < 32767 and audio.min() > -32768

for name, seconds, size in [("last-train",128,"1280x720"),("teaser",16,"720x1280")]:
    path = Path("renders") / (name+".mp4")
    cmd = [get_ffmpeg_exe(), "-nostdin", "-xerror", "-i", str(path)]
    result = subprocess.run(cmd+["-f","null","-"], capture_output=True, text=True, check=True)
    assert size in result.stderr and "Audio: aac" in result.stderr
    assert f"Duration: 00:{seconds//60:02}:{seconds%60:02}." in result.stderr
    subprocess.run(cmd+["-loglevel","error","-ss","2","-frames:v","1","-y",str(path.with_suffix(".jpg"))],check=True)
    print(name, size, seconds, "OK")
