# Night Dial studio

Read [the owner guide](GUIDE.md) for setup, admin, production and distribution. The original pilot files are preserved below. The initial renders are included in Git. New renders stay local by default.

# Original pilot

Standalone local production project. Copy this directory anywhere. No shared accounts, database, API keys, server or parent dependencies.

Open index.html after rendering. The player has chapter buttons, repeat playback, the vertical cut and WAV download. The virtual host is a generated portrait. The sound is synthesized in Python without samples. No speech, live ingest, publishing or payments are connected.

## Rebuild on Windows with Python 3.13 and Arial Bold

Run in this folder. The last command replaces generated media in renders/. Back up edited exports first.

    python -m venv .venv
    .\.venv\Scripts\python -m pip install -r requirements.txt
    .\.venv\Scripts\python produce.py
    .\.venv\Scripts\python verify.py

## Production flow

- produce.py composes 64 bars at 120 BPM using a fixed noise seed. Edit CHORDS and compose() to change the arrangement. Beat positions are quarter notes. One bar lasts two seconds.
- Four aligned stereo PCM stems feed a soft-limited master. Import kit, bass, keys and bells WAVs at zero in a DAW. Leave out mix.wav when remixing.
- FFmpeg combines sol.png, typography and a waveform from the master. The vertical cut starts at 80 seconds. verify.py decodes both exports, checks duration and stem integrity, and generates preview frames for the player.
- New renders stay local unless tracked. To move playback alone, copy index.html and renders together. Stems are optional for playback.
- For future distribution, keep episode IDs, artwork and track provenance in a separate release catalog. Require approval of each destination and rights record before a dedicated distribution worker accepts an export. Keep credentials outside this directory. Use a separate broadcast encoder for live playback. These integrations are pending.

