import {createClient} from '@supabase/supabase-js'
import {mountWorkspace} from './workspace.js'

import {supabaseUrl as url,supabaseKey as key,validatePassword} from './hosted-auth.js'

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
   const extension=file.name.split('.').pop().toLowerCase()
   const audioMime={wav:'audio/wav',mp3:'audio/mpeg'}[extension]
   const mime=audioMime||file.type||({mp4:'video/mp4',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg'}[extension])
   const sha256=await digest(await file.arrayBuffer())
   const purpose=form.get('purpose')||undefined
   const init=await call('/'+aid+'/upload/init',{filename:file.name,bytes:file.size,mime,role,sha256,purpose})
   if(init.duplicate)throw Object.assign(Error(init.message),{code:'DUPLICATE_AUDIO'})
   if(!init.uploaded){
     const {error}=await client.storage.from(init.bucket).uploadToSignedUrl(init.key,init.token,file,{contentType:init.mime||mime})
     if(error&&!(init.reserved&&/already exists|duplicate/i.test(error.message)))throw Error(error.message)
   }
   return call('/'+aid+'/upload/finish',{id:init.id,key:init.key,filename:init.filename,bytes:file.size,mime:init.mime||mime,role:init.role||role,sha256,purpose,shot_no:match?Number(match[2]):null,duration:seconds})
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
 let mounted=false
 async function enter(){
   const {data:{session}}=await client.auth.getSession()
   if(!session){$('loginPane').hidden=false;return}
   try{
     await call('')
     const {data:{user},error}=await client.auth.getUser()
     if(error||!user)throw Error('Sign in with your owner account.')
     $('loginPane').hidden=true;$('hostedShell').hidden=false
     if(mounted)return
     mounted=true
     const profile={email:user.email}
     async function verifyCurrentPassword(password){
       const current=await client.auth.getUser()
       if(current.error||!current.data.user?.email)throw Error('Sign in again.')
       const {error}=await client.auth.signInWithPassword({email:current.data.user.email,password})
       if(error)throw Error('Current password is incorrect.')
     }
     async function updateEmail(email,currentPassword){
       await verifyCurrentPassword(currentPassword)
       const {error}=await client.auth.updateUser({email},{emailRedirectTo:location.origin+'/admin/'})
       if(error)throw error
       return 'Confirm the email change using the messages sent to your current and new addresses. Your artist workspaces stay connected to your account.'
     }
     async function updatePassword(currentPassword,password,confirm){
       validatePassword(password,confirm)
       await verifyCurrentPassword(currentPassword)
       const {error}=await client.auth.updateUser({password,current_password:currentPassword})
       if(error)throw error
       return 'Password updated successfully.'
     }
     mountWorkspace({api,mediaUrl:id=>active.get(id)?.url||'',download,signOut,profile,updateEmail,updatePassword})
   }catch(err){
     await client.auth.signOut({scope:'local'});$('loginPane').hidden=false;$('loginStatus').textContent=err.message
   }
 }
 $('ownerLogin').onsubmit=async event=>{
   event.preventDefault();$('emailSubmit').disabled=true;$('loginStatus').textContent='Signing in…'
   try{
     const data=new FormData(event.currentTarget)
     const {error}=await client.auth.signInWithPassword({email:String(data.get('email')).trim(),password:String(data.get('password'))})
     if(error)throw Error('Sign-in failed. Check your email and password, or reset your password if this is your first sign-in.')
     await enter()
   }catch(err){$('loginStatus').textContent=err.message}finally{$('emailSubmit').disabled=false}
 }
 enter().catch(err=>{$('loginStatus').textContent=err.message;$('loginPane').hidden=false})
}
