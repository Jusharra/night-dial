import {createClient} from "npm:@supabase/supabase-js@2.120.1";
export const project=Deno.env.get("SUPABASE_URL")!;
const service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const anon=Deno.env.get("SUPABASE_ANON_KEY")!;
export const db=createClient(project,service,{auth:{persistSession:false,autoRefreshToken:false}});
export const limit=1_000_000_000, maxFile=48_000_000;
export class ApiError extends Error{status:number;constructor(status:number,message:string){super(message);this.status=status;}}
export const now=()=>new Date().toISOString();
export function publicReleaseKind(data:any){
 const seconds=Number(data.Seconds),vertical=data.Orientation==="Vertical";
 if(data.Format==="Promo"&&seconds===16&&vertical)return "short";
 if(data.Format==="Promo"&&seconds===120&&!vertical)return "promo";
 if(data.Format!=="Promo"&&seconds===3600&&!vertical)return "session";
 return null;
}
export function youtubeId(value:unknown):string|null{
 if(typeof value!=="string"||!value.trim())return null;
 if(/^[A-Za-z0-9_-]{11}$/.test(value))return value;
 try{
  const u=new URL(value),host=u.hostname.toLowerCase(),parts=u.pathname.split("/").filter(Boolean);
  if(!["https:","http:"].includes(u.protocol)||u.username||u.password)return null;
  let id:string|null=null;
  if(host==="youtu.be")id=parts[0];
  else if(["youtube.com","www.youtube.com","m.youtube.com","www.youtube-nocookie.com","youtube-nocookie.com"].includes(host))id=parts[0]==="watch"?u.searchParams.get("v"): ["embed","shorts","live"].includes(parts[0])?parts[1]:null;
  return id&&/^[A-Za-z0-9_-]{11}$/.test(id)?id:null;
 }catch{return null;}
}
export function checked<T>(r:{data:T,error:any}):T{
 if(r.error)throw new ApiError(r.error.code==="23505"?409:400,r.error.message||"Database request failed");
 return r.data;
}
export const cors={
 "Access-Control-Allow-Origin":"https://nightdial.netlify.app",
 "Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info",
 "Access-Control-Allow-Methods":"POST,OPTIONS","Vary":"Origin"
};
export const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store",...cors}});
export async function owner(req:Request){
 const token=req.headers.get("Authorization")?.replace(/^Bearer\s+/i,"");
 if(!token)throw new ApiError(401,"Sign in as the Night Dial owner.");
 const user=await db.auth.getUser(token);
 if(user.error||!user.data.user||!user.data.user.email_confirmed_at)throw new ApiError(401,"Verify your owner email and sign in.");
 const caller=createClient(project,anon,{global:{headers:{Authorization:"Bearer "+token}},auth:{persistSession:false,autoRefreshToken:false}});
 const permitted=await caller.from("artist_workspaces").select("artist_id").limit(1);
 if(permitted.error||!permitted.data?.length)throw new ApiError(403,"This account does not have owner access.");
 return user.data.user;
}
export async function secret(name:string){return checked(await db.rpc("studio_get_secret",{p_name:name})) as string|null;}
export async function setSecret(name:string,value:string){checked(await db.rpc("studio_set_secret",{p_name:name,p_value:value}));}
export async function falConnection(key:string|null){
 if(!key)return "Not connected";
 try{
  const response=await fetch("https://api.fal.ai/v1/models?limit=1",{headers:{Authorization:"Key "+key},signal:AbortSignal.timeout(5000)});
  if(response.ok)return "Connected";
  if(response.status===401||response.status===403)return "API key rejected";
 }catch{/* A transient provider outage is distinct from an invalid credential. */}
 return "Connection check unavailable";
}
export async function requireFal(key:string|null){
 const state=await falConnection(key);
 if(state!=="Connected")throw new ApiError(409,state==="API key rejected"?"fal rejected this API key. Update it in Settings.":state==="Not connected"?"Connect your fal API key in Settings.":"fal connection could not be verified. Try again shortly.");
}
export async function artist(aid:number){return checked(await db.from("studio_records").select("*").eq("id",aid).eq("kind","Artists").single());}
export async function workspace(aid:number){return checked(await db.from("artist_workspaces").select("*").eq("artist_id",aid).single());}
export async function asset(aid:number,id:string){return checked(await db.from("artist_assets").select("*").eq("artist_id",aid).eq("id",id).single());}
export async function shot(aid:number,i:number){return checked(await db.from("movement_shots").select("*").eq("artist_id",aid).eq("shot_no",i).single());}
export async function shotChange(aid:number,i:number,state:string,fields:any={}){
 const row=checked(await db.from("movement_shots").update({state,updated_at:now(),...fields}).eq("artist_id",aid).eq("shot_no",i).select().single());
 checked(await db.from("movement_history").insert({artist_id:aid,shot_no:i,action:state,occurred_at:now(),detail:fields.issue||null}));
 return row;
}
export async function jobChange(id:number,state:string,fields:any={}){return checked(await db.from("artist_jobs").update({state,...fields}).eq("id",id).select().single());}
export async function bytesUsed(){return Number(checked(await db.rpc("workspace_storage_bytes")));}
export async function hash(bytes:ArrayBuffer|Uint8Array){const buffer=bytes instanceof Uint8Array?bytes.slice().buffer:bytes;return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",buffer))).map(b=>b.toString(16).padStart(2,"0")).join("");}
export function safeName(text:string){return text.replace(/[^a-zA-Z0-9._-]+/g,"-").slice(0,120)||"media";}
export function providerUrl(value:string){
 const u=new URL(value);
 if(u.protocol!=="https:"||!(u.hostname==="fal.media"||u.hostname.endsWith(".fal.media")||(u.hostname==="storage.googleapis.com"&&u.pathname.startsWith("/falserverless/"))))throw new ApiError(400,"Unexpected media provider URL.");
 return u.href;
}
export async function mediaUrl(a:any,seconds=3600){
 if(a.deletion_pending)throw new ApiError(409,"This asset is being removed.");
 if(a.source_path==="renders/after-hours.mp3"&&a.artist_id===1)return "https://nightdial.netlify.app/media/after-hours.mp3";
 if(a.backup_state!=="BackedUp"||a.storage_parts?.length!==1)throw new ApiError(409,"This original requires an online media copy.");
 const p=a.storage_parts[0];
 return checked(await db.storage.from(p.bucket).createSignedUrl(p.key,seconds)).signedUrl;
}
export async function assetViews(rows:any[]){
 const result=rows.map(a=>({id:a.id,artist_id:a.artist_id,filename:a.filename,mime:a.mime,bytes:Number(a.bytes),
   media_role:a.media_role,backup_state:a.deletion_pending?"Deleting":a.backup_state,created_at:a.created_at,url:null as string|null,archived:a.storage_parts?.length>1,deletion_pending:!!a.deletion_pending,
   shared_source:a.source_path?.startsWith("music-library/")===true}));
 const paths:Record<string,{index:number,key:string}[]>={};
 rows.forEach((a,i)=>{
   if(a.deletion_pending)return;
   if(a.source_path==="renders/after-hours.mp3"&&a.artist_id===1){result[i].url="https://nightdial.netlify.app/media/after-hours.mp3";return;}
   if(a.backup_state==="BackedUp"&&a.storage_parts?.length===1){const p=a.storage_parts[0];(paths[p.bucket]??=[]).push({index:i,key:p.key});}
 });
 await Promise.all(Object.entries(paths).map(async ([bucket,items])=>{
   const r=await db.storage.from(bucket).createSignedUrls(items.map(x=>x.key),3600);
   if(r.error)return;
   r.data?.forEach((x,i)=>{if(x.signedUrl)result[items[i].index].url=x.signedUrl;});
 }));
 return result;
}
export function mediaMagic(bytes:Uint8Array,mime:string){
 if(mime==="image/png")return bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71;
 if(mime==="image/jpeg")return bytes[0]===255&&bytes[1]===216;
 if(mime==="video/mp4")return new TextDecoder().decode(bytes.slice(4,8))==="ftyp";
 if(mime==="audio/mpeg")return bytes[0]===255||new TextDecoder().decode(bytes.slice(0,3))==="ID3";
 if(mime==="audio/wav"||mime==="audio/x-wav")return new TextDecoder().decode(bytes.slice(0,4))==="RIFF";
 return mime==="application/octet-stream";
}
export async function backupBytes(aid:number,role:string,filename:string,mime:string,buffer:ArrayBuffer,source?:string,stableId?:string){
 const bytes=new Uint8Array(buffer);
 if(bytes.length>maxFile||await bytesUsed()+bytes.length>limit)throw new ApiError(409,"The output exceeds remaining private storage.");
 if(!mediaMagic(bytes,mime))throw new ApiError(400,"Media format could not be verified.");
 const id=stableId||crypto.randomUUID(),key="artists/"+aid+"/"+id+"/"+safeName(filename),checksum=await hash(bytes);
 const part={bucket:"studio-assets",key,bytes:bytes.length,sha256:checksum,mime};
 const put=await db.storage.from(part.bucket).upload(key,bytes,{contentType:mime,upsert:false});
 if(put.error&&!/already exists|duplicate/i.test(put.error.message))throw new ApiError(409,put.error.message);
 const downloaded=checked(await db.storage.from(part.bucket).download(key));
 if(await hash(await downloaded.arrayBuffer())!==checksum)throw new ApiError(502,"Backup checksum mismatch.");
 const a=checked(await db.from("artist_assets").insert({id,artist_id:aid,source_path:source||"hosted/"+aid+"/"+id+"/"+safeName(filename),filename,mime,bytes:bytes.length,sha256:checksum,media_role:role,backup_state:"BackedUp",storage_parts:[part]}).select().single());
 return a;
}
export async function fal(url:string,key:string,body?:any){
 const u=new URL(url);
 if(u.protocol!=="https:"||u.hostname!=="queue.fal.run")throw new ApiError(400,"Unexpected fal queue endpoint.");
 const r=await fetch(u,{method:body?"POST":"GET",headers:{Authorization:"Key "+key,"Content-Type":"application/json"},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(35000)});
 if(!r.ok){
  let message="fal returned HTTP "+r.status+". Review the provider account.";
  if(r.status===401)message="fal rejected the API key. Update the connection in Settings.";
  if(r.status===402||r.status===403){
   const error=await r.json().catch(()=>null);
   const detail=[error?.detail,error?.type,error?.error_type,error?.error?.message].filter(x=>typeof x==="string").join(" ");
   if(r.status===402||/credit|balance|billing|payment|insufficient fund|spend limit/i.test(detail))message="fal refused the request because of account credits or billing. Check the fal billing dashboard.";
   else if(/permission|scope|access denied|not permitted|not authorized|forbidden|allowed models/i.test(detail))message="fal refused access to this model. Check that the key has the API preset and permits H3 Max.";
   else if(/locked|disabled|suspended/i.test(detail))message="fal reports the account is locked or disabled. Check the fal dashboard.";
   else message="fal refused the request (HTTP 403). Check account credits and API key permissions.";
  }
  throw new ApiError(r.status,message);
 }
 return await r.json();
}
