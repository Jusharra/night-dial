import {PGlite} from '@electric-sql/pglite'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const db = new PGlite()
try {
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth; create schema storage;
    create table auth.users(id uuid,email text,email_confirmed_at timestamptz,deleted_at timestamptz,banned_until timestamptz);
    create function auth.uid() returns uuid language sql as $$select current_setting('test.uid')::uuid$$;
    create table storage.buckets(id text,name text,public boolean,allowed_mime_types text[]);
    create table storage.objects(bucket_id text,name text);
    alter table storage.objects enable row level security;
    grant usage on schema storage to authenticated;
    grant select,insert on storage.objects to authenticated;
  `)
  await db.exec(readFileSync('supabase/migrations/202612200001_studio.sql','utf8'))
  const owner='00000000-0000-0000-0000-000000000001'
  const other='00000000-0000-0000-0000-000000000002'
  const count=async()=> (await db.query('select * from public.studio_records')).rows.length
  await db.exec(`insert into night_private.owner(email) values ('owner@example.org');
    insert into auth.users(id,email,email_confirmed_at) values ('${owner}','owner@example.org',null),('${other}','other@example.org',now());
    set role anon`)
  await assert.rejects(count,/permission denied/)
  await db.exec(`set role authenticated;set test.uid='${other}'`)
  assert.equal(await count(),0)
  const upload="insert into storage.objects values ('studio-assets','demo.mp4')"
  await assert.rejects(db.exec(upload),/row-level/)
  await assert.rejects(db.exec("insert into public.studio_records(kind,data) values ('Artists','{\"Name\":\"x\"}')"),/row-level/)
  await db.exec(`set test.uid='${owner}'`)
  assert.equal(await count(),0)
  await db.exec(`reset role;update auth.users set email_confirmed_at=now();set role authenticated`)
  assert.equal(await count(),6)
  await db.exec(upload)
  await db.exec("insert into public.studio_records(kind,data) values ('Artists','{\"Name\":\"x\"}')")
  const edit="update public.studio_records set data=data || '{\"Language\":\"en\"}' where id=1 and rev=1 returning rev"
  assert.equal((await db.query(edit)).rows[0].rev,2)
  assert.equal((await db.query(edit)).rows.length,0)
  await assert.rejects(db.exec("update public.studio_records set data=data || '{\"Status\":\"Approved\"}' where id=6"),/rights_required/)
  await assert.rejects(db.exec("update public.studio_records set data=data || '{\"Status\":\"Approved\",\"Evidence\":\"test\",\"Format\":\"Listening set\"}' where id=6"),/full_set_duration/)
  await assert.rejects(db.exec("insert into public.studio_records(kind,data) values ('Licenses','{\"Licensee\":\"test\"}')"),/valid_license/)
  await db.exec("reset role")
  assert.equal((await db.query("select * from night_private.history")).rows.length,1)
  console.log('PASS: migration, anonymous, non-owner, unconfirmed owner, storage, revisions, history, license, rights and duration')
} finally {await db.close()}
