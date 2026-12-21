"""Snapshot the existing Sol Vale pilot and original cross-artist SQLite catalog."""
import hashlib
import json
import mimetypes
import shutil
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from uuid import NAMESPACE_URL, uuid5

ROOT = Path(__file__).resolve().parent
MAX_OBJECT = 48_000_000
STUDIO_ARTIST = 1

def digest(path):
    result = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(2**20), b""):
            result.update(block)
    return result.hexdigest()

def source_files():
    # These legacy directories were created for Sol Vale. New artists use the
    # artist-scoped Supabase asset catalog, never this pilot-specific importer.
    paths = [ROOT / "sol.png", ROOT / "src/sol-plan.json", ROOT / "after_hours_edit.py",
             ROOT / "verify_hour.py", ROOT / "session.py", ROOT / "produce.py"]
    for folder in ("renders", "private/frames", "private/sol-take"):
        paths.extend(p for p in (ROOT / folder).rglob("*") if p.is_file())
    return sorted(set(p for p in paths if p.is_file()))

def main():
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    backup = ROOT / "private" / "backups" / stamp
    backup.mkdir(parents=True, exist_ok=False)
    with sqlite3.connect(ROOT / "private/studio.db") as db, sqlite3.connect(backup / "studio.db") as copy:
        db.backup(copy)
        if copy.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
            raise RuntimeError("SQLite backup integrity check failed")
    manifest=[]
    for source in source_files():
        relative = source.relative_to(ROOT).as_posix()
        destination = backup / relative
        destination.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(source, destination)
        checksum = digest(destination)
        if digest(source) != checksum:
            raise RuntimeError(f"Backup mismatch: {relative}")
        size = destination.stat().st_size
        asset_id = str(uuid5(NAMESPACE_URL, "night-dial:sol-vale:" + relative + ":" + checksum))
        mime = mimetypes.guess_type(source.name)[0] or "application/octet-stream"
        # Preserve original oversized files in the local backup. Smaller oversized
        # files can also be copied to private object storage as exact byte parts.
        parts=[]
        if size <= MAX_OBJECT and mime in {"image/jpeg","image/png","audio/mpeg","audio/wav","audio/x-wav","video/mp4"}:
            bucket="studio-assets"
            key=f"artists/sol-vale/{asset_id}/{source.name}"
            state="Pending"
            parts.append(dict(bucket=bucket,key=key,local=relative,bytes=size,sha256=checksum,mime=mime))
        elif size <= 150_000_000:
            state="Pending"
            with destination.open("rb") as handle:
                part_number=0
                while True:
                    chunk=handle.read(MAX_OBJECT)
                    if not chunk:
                        break
                    part_number+=1
                    part=backup/"parts"/asset_id/f"{part_number:03d}.bin"
                    part.parent.mkdir(parents=True, exist_ok=True)
                    part.write_bytes(chunk)
                    parts.append(dict(bucket="studio-backups",key=f"artists/sol-vale/{asset_id}/{part.name}",local=part.relative_to(backup).as_posix(),bytes=len(chunk),sha256=hashlib.sha256(chunk).hexdigest(),mime="application/octet-stream"))
        else:
            state="LocalOnly"
        manifest.append(dict(id=asset_id,artist_id=STUDIO_ARTIST,source_path=relative,filename=source.name,mime=mime,bytes=size,sha256=checksum,state=state,parts=parts))
    (backup/"manifest.json").write_text(json.dumps(manifest,indent=2),encoding="utf8")
    print(json.dumps(dict(backup=str(backup.relative_to(ROOT)),files=len(manifest),bytes=sum(a["bytes"] for a in manifest),
        upload_files=sum(len(a["parts"]) for a in manifest),cloud_bytes=sum(p["bytes"] for a in manifest for p in a["parts"]),
        local_only=[a["source_path"] for a in manifest if a["state"]=="LocalOnly"])))

if __name__ == "__main__":
    main()
