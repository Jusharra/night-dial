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
  console.log('PASS: migration, anonymous, non-owner, unconfirmed owner, storage, revisions, history, license, rights and duration')
} finally {await db.close()}
