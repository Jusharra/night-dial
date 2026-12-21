"""Project-scoped Supabase client and recoverable private-media transfers."""
import hashlib
import json
import mimetypes
import os
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlencode
from urllib.request import Request, urlopen
from uuid import UUID, uuid4

PROJECT = 'https://cfftjhiftudddynelabb.supabase.co'
PROJECT_ROOT = Path(__file__).resolve().parent
MAX_PART = 48_000_000
STORAGE_LIMIT = 1_000_000_000
TABLES = {'studio_records','artist_workspaces','artist_assets','movement_shots',
          'movement_history','artist_jobs','release_assets'}


class CloudError(RuntimeError):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status


def configured():
    return (os.getenv('PUBLIC_SUPABASE_URL') == PROJECT and
            bool(os.getenv('NIGHT_DIAL_SUPABASE_SERVICE_KEY')))


def request(path, data=None, method='GET', *, raw=False, headers=None, user_token=None, public=False):
    key = os.getenv('PUBLIC_SUPABASE_PUBLISHABLE_KEY') if (user_token or public) else os.getenv('NIGHT_DIAL_SUPABASE_SERVICE_KEY')
    if not key or not path.startswith('/'):
        raise CloudError(503, 'Supabase connection is unavailable.')
    auth = {'apikey':key,'Content-Type':'application/json'}
    if user_token or not public:
        auth['Authorization']='Bearer '+(user_token or key)
    auth.update(headers or {})
    payload = data if isinstance(data,bytes) else json.dumps(data).encode() if data is not None else None
    try:
        with urlopen(Request(PROJECT+path,payload,auth,method=method),timeout=90) as response:
            body=response.read()
            return body if raw else json.loads(body) if body else None
    except HTTPError as e:
        # Never expose request headers, provider URLs or credentials in errors.
        body=e.read(2000)
        try:
            result=json.loads(body)
            message=result.get('message') or result.get('msg') or 'Cloud request failed.'
        except (ValueError,AttributeError):
            message='Cloud request failed.'
        if 'storage' in message.lower() or e.code in (402,413):
            message='Private storage limit or upload rejected. The original stays on this computer.'
        raise CloudError(e.code,str(message)[:220]) from None
    except (TimeoutError,URLError):
        raise CloudError(503,'Supabase could not be reached. Try again shortly.') from None


def table(name, filters=None, data=None, method='GET', upsert=False):
    if name not in TABLES:
        raise ValueError('Unexpected table')
    query='?'+urlencode(filters or {})
    headers={'Prefer':'return=representation'+(',resolution=merge-duplicates' if upsert else '')}
    return request('/rest/v1/'+name+query,data,method,headers=headers)


def rpc(name, payload=None):
    if name not in ('workspace_storage_bytes','queue_workspace_renders'):
        raise ValueError('Unexpected RPC')
    return request('/rest/v1/rpc/'+name,payload or {},'POST')


def eq(value):
    return 'eq.'+str(value)


def one(name, filters):
    rows=table(name,filters)
    if not rows:
        raise CloudError(404,'Item not found in this workspace.')
    return rows[0]


def patch(name, filters, data):
    rows=table(name,filters,data,'PATCH')
    if not rows:
        raise CloudError(409,'The item changed. Refresh this workspace.')
    return rows[0]


def hash_file(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f,'sha256').hexdigest()


def safe_local(relative):
    path=(PROJECT_ROOT/relative).resolve()
    if not path.is_relative_to(PROJECT_ROOT.resolve()):
        raise CloudError(400,'Invalid local asset path.')
    return path


def storage_path(bucket, key):
    if bucket not in ('studio-assets','studio-backups'):
        raise ValueError('Unknown private bucket')
    return '/storage/v1/object/'+bucket+'/'+quote(key,safe='/')


def materialize(asset):
    """Use the exact local original when present, or restore from verified parts."""
    source=safe_local(asset['source_path'])
    if (source.is_file() and source.stat().st_size==asset['bytes'] and
            hash_file(source)==asset['sha256']):
        return source
    if asset['backup_state']!='BackedUp' or not asset['storage_parts']:
        raise CloudError(404,'This original is only available on its production computer.')
    cache=PROJECT_ROOT/'private'/'workspaces'/'cache'
    cache.mkdir(parents=True,exist_ok=True)
    target=cache/(str(UUID(asset['id']))+Path(asset['filename']).suffix.lower())
    if target.is_file() and target.stat().st_size==asset['bytes'] and hash_file(target)==asset['sha256']:
        return target
    temp=target.with_name(target.name+'.'+uuid4().hex+'.part')
    try:
        with temp.open('wb') as f:
            for part in asset['storage_parts']:
                # Downloads must be authenticated for these private buckets.
                item=request(storage_path(part['bucket'],part['key']),raw=True)
                if len(item)!=part['bytes'] or hashlib.sha256(item).hexdigest()!=part['sha256']:
                    raise CloudError(502,'Cloud media checksum mismatch.')
                f.write(item)
        if temp.stat().st_size!=asset['bytes'] or hash_file(temp)!=asset['sha256']:
            raise CloudError(502,'Restored media checksum mismatch.')
        temp.replace(target)
        return target
    finally:
        temp.unlink(missing_ok=True)


def storage_plan(path, artist_id, asset_id, mime):
    size=path.stat().st_size
    supported={'image/png','image/jpeg','audio/mpeg','audio/wav','audio/x-wav','video/mp4'}
    if size<=MAX_PART and mime in supported:
        return [{'bucket':'studio-assets','key':f'artists/{artist_id}/{asset_id}/{path.name}',
                 'bytes':size,'sha256':hash_file(path),'mime':mime}]
    if size>STORAGE_LIMIT:
        return []
    result=[]
    with path.open('rb') as f:
        for n,block in enumerate(iter(lambda:f.read(MAX_PART),b''),1):
            result.append({'bucket':'studio-backups','key':f'artists/{artist_id}/{asset_id}/{n:03d}.bin',
                'bytes':len(block),'sha256':hashlib.sha256(block).hexdigest(),'mime':'application/octet-stream'})
    return result


def register(artist_id, path, media_role, filename=None):
    """Register the local original first, then synchronously verify its private backup."""
    path=path.resolve()
    if not path.is_file() or not path.is_relative_to(PROJECT_ROOT.resolve()):
        raise CloudError(400,'Missing local original.')
    relative=path.relative_to(PROJECT_ROOT).as_posix()
    digest=hash_file(path)
    old=table('artist_assets',{'artist_id':eq(artist_id),'source_path':eq(relative),'sha256':eq(digest)})
    if old:
        return retry_backup(old[0])
    asset_id=str(uuid4())
    filename=Path(filename or path.name).name[:180]
    mime=mimetypes.guess_type(filename)[0] or 'application/octet-stream'
    parts=storage_plan(path,artist_id,asset_id,mime)
    row=dict(id=asset_id,artist_id=artist_id,source_path=relative,filename=filename,
             mime=mime,bytes=path.stat().st_size,sha256=digest,media_role=media_role,
             backup_state='Pending' if parts else 'LocalOnly',storage_parts=parts)
    saved=table('artist_assets',data=row,method='POST')[0]
    return retry_backup(saved)


def retry_backup(asset):
    if asset['backup_state']=='BackedUp':
        return asset
    parts=asset['storage_parts']
    if not parts:
        return asset
    path=safe_local(asset['source_path'])
    if not path.is_file() or hash_file(path)!=asset['sha256']:
        raise CloudError(404,'The local original is required to retry this backup.')
    filters={'id':eq(asset['id']),'artist_id':eq(asset['artist_id'])}
    try:
        # Existing byte-parts are accepted only after checking their hashes.
        # A quota rejection leaves the original and the exact upload plan intact.
        with path.open('rb') as f:
            for part in parts:
                data=f.read(part['bytes'])
                if hashlib.sha256(data).hexdigest()!=part['sha256']:
                    raise CloudError(409,'Local backup part changed.')
                remote=storage_path(part['bucket'],part['key'])
                try:
                    existing=request(remote,raw=True)
                    if len(existing)==len(data) and hashlib.sha256(existing).hexdigest()==part['sha256']:
                        continue
                    raise CloudError(409,'Existing backup object checksum mismatch.')
                except CloudError as e:
                    if e.status not in (400,404):
                        raise
                if int(rpc('workspace_storage_bytes'))+part['bytes']>STORAGE_LIMIT:
                    return patch('artist_assets',filters,{'backup_state':'LocalOnly'})
                try:
                    request(remote,data,'POST',headers={'Content-Type':part['mime'],'x-upsert':'false'})
                except CloudError as e:
                    if e.status not in (400,409):
                        raise
                downloaded=request(remote,raw=True)
                if len(downloaded)!=len(data) or hashlib.sha256(downloaded).hexdigest()!=part['sha256']:
                    raise CloudError(502,'Backup checksum mismatch.')
        return patch('artist_assets',filters,{'backup_state':'BackedUp'})
    except CloudError:
        # File and catalog row remain durable and can be retried without a render.
        return patch('artist_assets',filters,{'backup_state':'Pending'})


def new_path(artist_id, suffix):
    folder=PROJECT_ROOT/'private'/'workspaces'/str(int(artist_id))
    folder.mkdir(parents=True,exist_ok=True)
    return folder/(uuid4().hex+suffix)
