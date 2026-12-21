import {createClient} from '@supabase/supabase-js'
import {createHash} from 'node:crypto'
import {readFile, writeFile} from 'node:fs/promises'
import path from 'node:path'

const url=process.env.ND_SUPABASE_URL
const secret=process.env.ND_SUPABASE_SECRET
const ownerEmail=process.env.ND_OWNER_EMAIL
const folder=process.argv[2]
if (url !== 'https://cfftjhiftudddynelabb.supabase.co' || !secret || !folder) throw Error('Night Dial project configuration required')
const client=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}})
const sha=data=>createHash('sha256').update(data).digest('hex')
const manifest=JSON.parse(await readFile(path.join(folder,'manifest.json'),'utf8'))
const receiptPath=path.join(folder,'cloud-receipt.json')
let verified=[]
try{verified=JSON.parse(await readFile(receiptPath,'utf8'))}catch(e){if(e.code!=='ENOENT')throw e}

if(ownerEmail){
  const {data,error}=await client.auth.admin.listUsers({page:1,perPage:100})
  if(error)throw Error('Auth user lookup: '+error.message)
  if(!data.users.some(u=>u.email===ownerEmail)){
    const {error:creationError}=await client.auth.admin.createUser({email:ownerEmail,email_confirm:false})
    if(creationError) throw Error('Owner account creation: '+creationError.message)
  }
  console.log('Designated owner account configured; email verification required.')
}

const parts=manifest.flatMap(asset=>asset.parts.map(part=>({...part,assetId:asset.id})))
// These cross-artist artifacts preserve the transaction-consistent SQLite snapshot
// and the exact asset/catalog mapping. Keep them separate from artist media.
const stamp=path.basename(path.resolve(folder))
if(!/^\d{8}T\d{6}Z$/.test(stamp))throw Error('Invalid backup directory name')
for(const filename of ['studio.db','manifest.json','catalog.sql']){
  const data=await readFile(path.join(folder,filename))
  parts.push({bucket:'studio-backups',key:'snapshots/'+stamp+'/'+filename,
    local:filename,bytes:data.length,sha256:sha(data),mime:'application/octet-stream',assetId:null})
}
let next=0, completed=0, failed=0
let writes=Promise.resolve()
async function verifyRemote(part){
  const {data,error}=await client.storage.from(part.bucket).download(part.key)
  if(error)return false
  const buffer=Buffer.from(await data.arrayBuffer())
  return buffer.length===part.bytes && sha(buffer)===part.sha256
}
async function handlePart(part){
  const bytes=await readFile(path.join(folder,part.local))
  if(bytes.length!==part.bytes||sha(bytes)!==part.sha256)throw Error('Local hash mismatch')
  const hasReceipt=verified.some(v=>v.bucket===part.bucket&&v.key===part.key&&v.sha256===part.sha256)
  if(!hasReceipt){
    for(let attempt=0;attempt<3;attempt++){
      const {error}=await client.storage.from(part.bucket).upload(part.key,bytes,{contentType:part.mime,upsert:false})
      if(!error || String(error.statusCode)==='409' || /already exists/i.test(error.message)){
        if(await verifyRemote(part))break
        if(attempt===2)throw Error('Object verification failed')
      }else if(attempt===2){throw Error('Upload failed: '+error.message)}
      await new Promise(resolve=>setTimeout(resolve,1500*(attempt+1)))
    }
    verified.push({assetId:part.assetId,bucket:part.bucket,key:part.key,bytes:part.bytes,sha256:part.sha256})
    writes=writes.then(()=>writeFile(receiptPath,JSON.stringify(verified,null,2),'utf8'))
    await writes
  }
}
async function worker(){
  while(next<parts.length){
    const part=parts[next++]
    try{
      await handlePart(part)
      completed++
      console.log('Verified '+completed+'/'+parts.length+' — '+path.basename(part.key))
    }catch(e){
      failed++
      console.log('FAILED '+path.basename(part.key)+': '+e.message)
    }
  }
}
await Promise.all([worker(),worker(),worker()])
await writes
console.log(JSON.stringify({completed,failed,total:parts.length,bytes:verified.reduce((n,p)=>n+p.bytes,0)}))
if(failed)process.exitCode=1
