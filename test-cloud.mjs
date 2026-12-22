import {PGlite} from '@electric-sql/pglite'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const db = new PGlite()
try {
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create schema storage;
    create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,deleted_at timestamptz,banned_until timestamptz);
    create function auth.uid() returns uuid language sql as $$select current_setting('test.uid')::uuid$$;
    create table storage.buckets(id text,name text,public boolean,allowed_mime_types text[]);
    create table storage.objects(bucket_id text,name text,metadata jsonb default '{}');
    alter table storage.objects enable row level security;
    grant usage on schema storage to authenticated,service_role; grant select on storage.objects to service_role;
    grant select,insert on storage.objects to authenticated;
  `)
  await db.exec(readFileSync('supabase/migrations/202612200001_studio.sql','utf8'))
  await db.exec(readFileSync('supabase/migrations/20261221054213_artist_workspaces.sql','utf8').replace(/^\uFEFF/,''))
  await db.exec(readFileSync('supabase/migrations/20261221055944_workspace_render_queue.sql','utf8').replace(/^\uFEFF/,''))
  const owner='00000000-0000-0000-0000-000000000001'
  const other='00000000-0000-0000-0000-000000000002'
  const count=async()=> (await db.query('select * from public.studio_records')).rows.length
  await db.exec(`insert into night_private.owner(email) values ('owner@example.org');
    insert into auth.users(id,email,email_confirmed_at) values ('${owner}','owner@example.org',null),('${other}','other@example.org',now());
    set role anon`)
  await assert.rejects(count,/permission denied/)
  await assert.rejects(db.query('select * from public.movement_shots'),/permission denied/)
  await db.exec(`set role authenticated;set test.uid='${other}'`)
  assert.equal(await count(),0)
  assert.equal((await db.query('select * from public.artist_workspaces')).rows.length,0)
  assert.equal((await db.query('select * from public.artist_assets')).rows.length,0)
  const upload="insert into storage.objects(bucket_id,name) values ('studio-assets','demo.mp4')"
  await assert.rejects(db.exec(upload),/row-level/)
  await assert.rejects(db.exec("insert into public.studio_records(kind,data) values ('Artists','{\"Name\":\"x\"}')"),/row-level/)
  await db.exec(`set test.uid='${owner}'`)
  assert.equal(await count(),0)
  await db.exec(`reset role;update auth.users set email_confirmed_at=now();set role authenticated`)
  assert.equal(await count(),6)
  assert.equal((await db.query('select * from public.artist_workspaces')).rows.length,5)
  assert.equal((await db.query('select artist_id from public.studio_records where id=6')).rows[0].artist_id,1)
  await db.exec(upload)
  await db.exec("insert into public.studio_records(kind,data) values ('Artists','{\"Name\":\"x\"}')")
  assert.equal((await db.query('select * from public.artist_workspaces')).rows.length,6)
  await db.exec("insert into public.artist_assets(id,artist_id,source_path,filename,mime,bytes,sha256,backup_state) values('00000000-0000-0000-0000-000000000123',1,'test.png','test.png','image/png',1,repeat('a',64),'Pending')")
  await assert.rejects(db.exec("insert into public.movement_shots(artist_id,shot_no,direction,prompt,state,frame_asset_id) values(2,1,'{}','Test','Draft','00000000-0000-0000-0000-000000000123')"),/foreign key/)
  await db.exec("insert into public.movement_shots(artist_id,shot_no,direction,prompt,state,frame_asset_id) values(1,1,'{}','Test','Draft','00000000-0000-0000-0000-000000000123')")
  const edit="update public.studio_records set data=data || '{\"Language\":\"en\"}' where id=1 and rev=1 returning rev"
  assert.equal((await db.query(edit)).rows[0].rev,2)
  assert.equal((await db.query(edit)).rows.length,0)
  await assert.rejects(db.exec("update public.studio_records set data=data || '{\"Status\":\"Approved\"}' where id=6"),/rights_required/)
  await assert.rejects(db.exec("update public.studio_records set data=data || '{\"Status\":\"Approved\",\"Evidence\":\"test\",\"Format\":\"Listening set\"}' where id=6"),/full_set_duration/)
  await assert.rejects(db.exec("insert into public.studio_records(kind,data) values ('Licenses','{\"Licensee\":\"test\"}')"),/valid_license/)
  await db.exec("reset role")
  assert.equal((await db.query("select * from night_private.history")).rows.length,1)
  await db.exec("update public.artist_assets set backup_state='BackedUp' where id='00000000-0000-0000-0000-000000000123'; update public.movement_shots set state='Ready' where artist_id=1 and shot_no=1;")
  await db.exec("set role authenticated")
  await assert.rejects(db.query("select public.queue_workspace_renders(1,array[1],128)"),/permission denied/)
  await db.exec("reset role; set role service_role")
  assert.equal((await db.query("select public.queue_workspace_renders(1,array[1],128) as queued")).rows[0].queued,1)
  await assert.rejects(db.query("select public.queue_workspace_renders(1,array[1],128)"),/not ready|already have a job/)
  await db.exec("reset role")
  await db.exec(readFileSync('supabase/migrations/20261222034025_stable_owner_identity.sql','utf8').replace(/^\uFEFF/,''))
  await db.exec("update auth.users set email='updated-owner@example.org' where id='"+owner+"'")
  const ownerEmail=await db.query("select email from night_private.owner")
  assert.equal(ownerEmail.rows[0].email,'updated-owner@example.org')
  await db.exec("set role authenticated;set test.uid='"+owner+"'")
  assert.ok(await count()>0)
  await db.exec("set test.uid='"+other+"'")
  assert.equal(await count(),0)
  await db.exec("reset role")
  await db.exec(`insert into public.artist_assets(id,artist_id,source_path,filename,mime,bytes,sha256,backup_state,media_role) values
    ('00000000-0000-0000-0000-000000000124',1,'first.mp4','first.mp4','video/mp4',1,repeat('a',64),'BackedUp','Movement clip'),
    ('00000000-0000-0000-0000-000000000125',1,'second.mp4','second.mp4','video/mp4',1,repeat('b',64),'BackedUp','Movement clip');
    insert into public.movement_shots(artist_id,shot_no,direction,prompt,state,frame_asset_id,video_asset_id) values
    (1,2,'{"location":"Chicago warehouse","angle":0}','first direction','Approved','00000000-0000-0000-0000-000000000123','00000000-0000-0000-0000-000000000124');`)
  await db.exec(readFileSync('supabase/migrations/20261222061500_artist_scenes_and_take_versions.sql','utf8'))
  assert.equal((await db.query('select room,approved from public.artist_scene_frames where artist_id=1 and room=3')).rows[0].approved,true)
  await db.exec(`update public.movement_shots set state='Draft',video_asset_id=null where artist_id=1 and shot_no=2;
    update public.movement_shots set state='Review',video_asset_id='00000000-0000-0000-0000-000000000125',direction='{"room":0,"angle":1}',prompt='second direction' where artist_id=1 and shot_no=2;`)
  const currentTake=async()=> (await db.query("select asset_id from public.movement_takes where artist_id=1 and shot_no=2 and status='Approved'")).rows[0]?.asset_id
  assert.equal(await currentTake(),'00000000-0000-0000-0000-000000000124')
  await db.exec('set role service_role')
  await db.query("select public.choose_movement_take(1,2,'00000000-0000-0000-0000-000000000125')")
  assert.equal(await currentTake(),'00000000-0000-0000-0000-000000000125')
  await db.query("select public.reject_movement_take(1,2,'00000000-0000-0000-0000-000000000124')")
  assert.equal(await currentTake(),'00000000-0000-0000-0000-000000000125')
  await assert.rejects(db.query("select public.claim_movement_take_delete(1,2,'00000000-0000-0000-0000-000000000125')"),/used by a movement|Reject or replace/)
  await db.query("select public.claim_movement_take_delete(1,2,'00000000-0000-0000-0000-000000000124')")
  await assert.rejects(db.query("select public.choose_movement_take(1,2,'00000000-0000-0000-0000-000000000124')"),/no verified available backup/)
  await db.exec(`reset role;grant delete on public.release_assets,public.artist_assets to service_role;
    insert into public.artist_assets(id,artist_id,source_path,filename,mime,bytes,sha256,backup_state,media_role) values
    ('00000000-0000-0000-0000-000000000126',1,'master.mp4','master.mp4','video/mp4',1,repeat('c',64),'BackedUp','Set');`)
  const release=(await db.query(`insert into public.studio_records(kind,data) values('Releases','{"Artist":"1","Title":"Test master","Status":"Review","PlanShots":"[2]","Video":"00000000-0000-0000-0000-000000000126","MasterReady":"true"}') returning id,rev`)).rows[0]
  await db.exec(`insert into public.release_assets(artist_id,release_id,asset_id,purpose) values(1,${release.id},'00000000-0000-0000-0000-000000000126','video');set role service_role`)
  await assert.rejects(db.query("select public.claim_video_asset_delete(1,'00000000-0000-0000-0000-000000000126')"),/still used/)
  await db.query(`select public.detach_release_video(1,${release.id},${release.rev})`)
  const draft=(await db.query(`select data from public.studio_records where id=${release.id}`)).rows[0].data
  assert.equal(draft.Status,'Draft');assert.equal(draft.PlanShots,'[2]');assert.equal(draft.Video,undefined)
  await db.query("select public.claim_video_asset_delete(1,'00000000-0000-0000-0000-000000000126')")
  await db.query("select public.finish_video_asset_delete(1,'00000000-0000-0000-0000-000000000126')")
  assert.equal((await db.query("select id from public.artist_assets where id='00000000-0000-0000-0000-000000000126'")).rows.length,0)
  await db.exec(`set role authenticated;set test.uid='${other}'`)
  assert.equal((await db.query('select * from public.movement_takes')).rows.length,0)
  assert.equal((await db.query('select * from public.artist_scene_frames')).rows.length,0)
  await db.exec('reset role')
  console.log('PASS: migration, anonymous, non-owner, unconfirmed owner, storage, revisions, history, license, rights and duration')
} finally {await db.close()}
