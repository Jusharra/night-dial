import {createClient} from '@supabase/supabase-js'
import {supabaseUrl,supabaseKey,validatePassword} from './hosted-auth.js'

const $=id=>document.getElementById(id)
const locationHash=new URLSearchParams(location.hash.slice(1))
const recoveryHash=locationHash.get('type')==='recovery'&&locationHash.has('access_token')
const client=createClient(supabaseUrl,supabaseKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true,flowType:'implicit'}})
let recoveryEvent=false
function showStatus(text){$('recoveryStatus').textContent=text}
function showChange(){
 $('requestPane').hidden=true
 $('changePane').hidden=false
 showStatus('Your secure recovery link was verified. Set your new password.')
}
client.auth.onAuthStateChange((event)=>{
 if(event==='PASSWORD_RECOVERY'){recoveryEvent=true;showChange()}
})
async function initialize(){
 const {data:{session},error}=await client.auth.getSession()
 if(error){showStatus('That recovery link could not be verified. Request a new password reset link.');return}
 if((recoveryHash||recoveryEvent)&&session){
   const {data:{user},error:userError}=await client.auth.getUser()
   if(!userError&&user){showChange();return}
 }
 if(locationHash.get('error')||locationHash.get('error_code'))showStatus('That link is expired or invalid. Request a new link below.')
}
$('requestForm').onsubmit=async event=>{
 event.preventDefault();event.submitter.disabled=true;showStatus('Requesting a secure email…')
 try{
   const email=String(new FormData(event.currentTarget).get('email')).trim()
   const {error}=await client.auth.resetPasswordForEmail(email,{redirectTo:location.origin+'/admin/reset/'})
   if(error)throw error
   showStatus('If that is your authorized owner email, a password reset link has been sent. Open the message on any device.')
 }catch(error){showStatus(error.message)}finally{event.submitter.disabled=false}
}
$('changeForm').onsubmit=async event=>{
 event.preventDefault();event.submitter.disabled=true
 try{
   if(!recoveryHash&&!recoveryEvent)throw Error('Open a valid recovery link first.')
   const d=Object.fromEntries(new FormData(event.currentTarget))
   validatePassword(d.password,d.confirm)
   const {data:{session}}=await client.auth.getSession()
   if(!session)throw Error('Your recovery session has expired. Request a new link.')
   const {error}=await client.auth.updateUser({password:d.password})
   if(error)throw error
   $('changeForm').reset();$('changePane').hidden=true
   await client.auth.signOut({scope:'local'})
   showStatus('Password updated. You can now sign in with your email and new password.')
 }catch(error){showStatus(error.message)}finally{event.submitter.disabled=false}
}
initialize().catch(error=>showStatus(error.message))
