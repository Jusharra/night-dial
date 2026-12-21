import {createClient} from '@supabase/supabase-js'
import {mountWorkspace} from './workspace.js'

const url=import.meta.env.PUBLIC_SUPABASE_URL||'https://cfftjhiftudddynelabb.supabase.co'
const key=import.meta.env.PUBLIC_SUPABASE_PUBLISHABLE_KEY||'sb_publishable_-z4dFe9NoDEzuMyuqDEmAg_Dai2YDdH'
const $=id=>document.getElementById(id)
const active=new Map()
if(!url||!key?.startsWith('sb_publishable_')){
 $('loginStatus').textContent='Hosted authentication is not configured.'
 $('emailSubmit').disabled=true
}else{
 const client=createClient(url,key,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}})
 const edge=url+'/functions/v1/night-dial-studio'
 function recordAssets(result){
   for(const a of result?.assets||[])active.set(a.id,a)
   if(result?.id&&result?.mime)active.set(result.id,result)
 }
 async function call(path,body={}){
   const {data:{session}}=await client.auth.getSession()
   if(!session)throw Error('Sign in with your verified owner email.')
   const r=await fetch(edge,{method:'POST',headers:{apikey:key,Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},body:JSON.stringify({path,body})})
   const data=await r.json().catch(()=>({}))
   if(!r.ok)throw Error(data.error||'The hosted studio request could not be completed.')
   recordAssets(data)
   return data
 }
 const digest=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(b=>b.toString(16).padStart(2,'0')).join('')
 function duration(file){
   return new Promise((resolve,reject)=>{
     const video=document.createElement('video'),src=URL.createObjectURL(file)
     const timeout=setTimeout(()=>{URL.revokeObjectURL(src);reject(Error('Could not read MP4 duration.'))},10000)
     video.preload='metadata';video.src=src
     video.onloadedmetadata=()=>{clearTimeout(timeout);URL.revokeObjectURL(src);resolve(video.duration)}
     video.onerror=()=>{clearTimeout(timeout);URL.revokeObjectURL(src);reject(Error('Invalid MP4 video.'))}
   })
 }
 async function upload(path,form){
   const file=form.get('file')
   if(!(file instanceof File)||!file.size||file.size>48_000_000)throw Error('Select a supported file under 48 MB.')
   const match=path.match(/^\/(\d+)\/shots\/(\d+)\/import$/),aid=match?Number(match[1]):Number(path.split('/')[1])
   const role=match?'Movement clip':String(form.get('role')||'Source')
   const seconds=match?await duration(file):null
   if(match&&(seconds<7.75||seconds>8.25))throw Error('Choose an eight-second MP4. Generate the eight-second version in fal Agent before importing.')
   const mime=file.type||({mp4:'video/mp4',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',wav:'audio/wav',mp3:'audio/mpeg'}[file.name.split('.').pop().toLowerCase()])
   const sha256=await digest(await file.arrayBuffer())
   const init=await call('/'+aid+'/upload/init',{filename:file.name,bytes:file.size,mime,role})
   const {error}=await client.storage.from(init.bucket).uploadToSignedUrl(init.key,init.token,file,{contentType:mime})
   if(error)throw Error(error.message)
   return call('/'+aid+'/upload/finish',{id:init.id,key:init.key,filename:init.filename,bytes:file.size,mime,role,sha256,shot_no:match?Number(match[2]):null,duration:seconds})
 }
 async function api(path,body){return body instanceof FormData?upload(path,body):call(path,body)}
 async function download(id){
   const a=active.get(id)
   if(!a)throw Error('Load the artist workspace first.')
   const parts=await call('/'+a.artist_id+'/assets/'+id+'/parts')
   if(parts.bytes>200_000_000)throw Error('This large original is archived in parts. Use the provider download or storage management.')
   const blocks=await Promise.all(parts.urls.map(async url=>{const r=await fetch(url);if(!r.ok)throw Error('A backup part could not be retrieved.');return r.arrayBuffer()}))
   const blob=new Blob(blocks,{type:parts.mime})
   if(blob.size!==parts.bytes||await digest(await blob.arrayBuffer())!==parts.sha256)throw Error('Downloaded backup did not match the original checksum.')
   const link=document.createElement('a');link.href=URL.createObjectURL(blob);link.download=parts.filename;link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000)
 }
 async function signOut(){await client.auth.signOut({scope:'local'});location.replace('/admin/')}
 async function enter(){
   const {data:{session}}=await client.auth.getSession()
   if(!session){$('loginPane').hidden=false;return}
   try{
     await call('')
     $('loginPane').hidden=true;$('hostedShell').hidden=false
     mountWorkspace({api,mediaUrl:id=>active.get(id)?.url||'',download,signOut})
   }catch(err){
     await client.auth.signOut({scope:'local'});$('loginPane').hidden=false;$('loginStatus').textContent=err.message
   }
 }
 $('ownerLogin').onsubmit=async event=>{
   event.preventDefault();$('emailSubmit').disabled=true;$('loginStatus').textContent='Sending secure link…'
   try{
     const email=new FormData(event.currentTarget).get('email').trim()
     const {error}=await client.auth.signInWithOtp({email,options:{shouldCreateUser:false,emailRedirectTo:location.origin+'/admin/'}})
     if(error)throw error
     $('loginStatus').textContent='Check your inbox for the sign-in link. Open it on any device.'
   }catch(err){$('loginStatus').textContent=err.message+' Check your authorized owner email.'}finally{$('emailSubmit').disabled=false}
 }
 enter().catch(err=>{$('loginStatus').textContent=err.message;$('loginPane').hidden=false})
}
