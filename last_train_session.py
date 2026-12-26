"""Make the hour-long Last Train edit from the project's original mix."""
from pathlib import Path
import subprocess
import wave

import numpy as np
from imageio_ffmpeg import get_ffmpeg_exe


def make_session(source: Path, output: Path):
    with wave.open(str(source), 'rb') as track:
        rate, channels = track.getframerate(), track.getnchannels()
        if track.getsampwidth() != 2 or channels != 2 or track.getnframes() != 128 * rate:
            raise ValueError('Expected the original 128-second stereo Last Train mix.')
        pcm = np.frombuffer(track.readframes(track.getnframes()), dtype='<i2').reshape(-1, channels)

    # The short and promo use this same recording. Keep the promo's opening,
    # vary the middle using harmonically aligned sections, then return to its outro.
    sections = [(0, 60)] + [(start, start + 16) for start in ([12, 44, 12, 28, 44, 12] * 18)]
    sections += [(12, 20), (60, 64)]
    assert sum(end - start for start, end in sections) * 2 == 3600
    temporary = output.with_suffix('.partial.mp3')
    fade = np.linspace(0, 1, rate // 200)[:, None]
    command = [get_ffmpeg_exe(), '-nostdin', '-v', 'error', '-y', '-f', 's16le', '-ar', str(rate), '-ac', str(channels),
               '-i', 'pipe:0', '-c:a', 'libmp3lame', '-abr', '1', '-b:a', '104k',
               '-metadata', 'title=Last Train (60-minute session mix)', '-metadata', 'artist=Sol Vale', str(temporary)]
    try:
        with subprocess.Popen(command, stdin=subprocess.PIPE) as encoder:
            for i, (start, end) in enumerate(sections):
                samples = pcm[start * rate * 2:end * rate * 2].copy()
                if i:
                    samples[:len(fade)] = samples[:len(fade)] * fade
                if i < len(sections) - 1:
                    samples[-len(fade):] = samples[-len(fade):] * fade[::-1]
                encoder.stdin.write(samples.tobytes())
            encoder.stdin.close()
            if encoder.wait():
                raise RuntimeError('Last Train encoding failed.')
        if temporary.stat().st_size >= 48_000_000:
            raise ValueError('The one-hour audio exceeds the online asset limit.')
        temporary.replace(output)
    finally:
        temporary.unlink(missing_ok=True)


if __name__ == '__main__':
    media = Path(__file__).resolve().parent / 'renders'
    make_session(media / 'mix.wav', media / 'Last-Train-60min.mp3')
