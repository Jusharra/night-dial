import {db,checked,owner,json,cors,ApiError,workspace,artist,asset,shot,shotChange,jobChange,now,secret,setSecret,assetViews,bytesUsed,limit,maxFile,safeName,hash,mediaMagic,mediaUrl,falConnection,requireFal,publicReleaseKind} from "../_shared/studio.ts";
const ROOMS=["Tokyo loft","Bangkok rooftop","Seoul lounge","Chicago warehouse","Bali shore","Atlanta listening room","Osaka record shop","Paris café","Mediterranean deck","Downtown loft","Island terrace","After-hours club"];
const ANGLES=["Front wide","Side portrait","Mixer detail"];
const MOVES=["Turn the EQ knob with thumb and forefinger, then release","Hold one headphone cup against the ear and nod","Slide the channel fader smoothly","Greet the room with a relaxed wave and return to the mixer","Tap a cue pad with one finger, then lift the hand","Sway gently and nod to the beat"];
const kinds=["Artists","Releases","Events","Distribution","Licenses","Income","Contacts"];
const roles=["Reference","Opening frame","Movement clip","Music","Set","Promo","Voice","Source"];
const mediaTypes=["image/png","image/jpeg","video/mp4","audio/mpeg","audio/wav","audio/x-wav"];
const byMime=(a:any,prefix:string)=>{if(!a.mime.startsWith(prefix))throw new ApiError(400,"Choose the requested media type.");return a;};
const int=(x:any,min=1,max=100000000)=>{const n=Number(x);if(!Number.isInteger(n)||n<min||n>max)throw new ApiError(400,"Invalid numeric selection.");return n;};
async function direction(aid:number,b:any){
 const a=(await artist(aid)).data,room=int(b.room??0,0,11),angle=int(b.angle??0,0,2),move=int(b.move??5,0,5),bpm=int(b.bpm??120,60,180);
 const d={label:String(b.label||"New movement").slice(0,100),location:String(b.location||ROOMS[room]).slice(0,120),
  room,angle,move,bpm,action:String(b.action||"").slice(0,600),extra:String(b.extra||"").slice(0,600)};
 const prompt=["Eight-second cinematic 16:9 take of "+a.Name+". Preserve the attached reference identity, face, hair, wardrobe, and equipment.",
  "Setting: "+d.location+". Camera: "+ANGLES[angle]+".","Performance at "+bpm+" BPM ("+a.Genre+"): "+MOVES[move]+".",
  "Natural full-body rhythm, realistic hand contact, stable anatomy and equipment. No dialogue, titles, logos or cuts.",d.action,d.extra].filter(Boolean).join(" ").slice(0,1800);
 return {direction:d,prompt};
}
async function directory(){
 const [records,workspaces,assets,shots,used,fal,eleven]=await Promise.all([
  db.from("studio_records").select("*").order("id"),db.from("artist_workspaces").select("*").order("artist_id"),
  db.from("artist_assets").select("*").eq("media_role","Reference"),db.from("movement_shots").select("artist_id,shot_no,state"),bytesUsed(),secret("FAL_KEY"),secret("ELEVENLABS_API_KEY")]);
 const [views,falStatus]=await Promise.all([assetViews(checked(assets)),falConnection(fal)]);
 return {records:checked(records),workspaces:checked(workspaces),assets:views,shots:checked(shots),
  bytes:used,limit,hosted:true,fal:falStatus==="Connected",falStatus,falSaved:!!fal,eleven:!!eleven,connected:[]};
}
async function detail(aid:number){
 const [ws,a,records,assets,shots,jobs,links]=await Promise.all([workspace(aid),artist(aid),
  db.from("studio_records").select("*").eq("artist_id",aid).order("id",{ascending:false}),
  db.from("artist_assets").select("*").eq("artist_id",aid).order("created_at",{ascending:false}),
  db.from("movement_shots").select("*").eq("artist_id",aid).order("shot_no"),
  db.from("artist_jobs").select("*").eq("artist_id",aid).order("id",{ascending:false}).limit(80),
  db.from("release_assets").select("*").eq("artist_id",aid)]);
 return {workspace:ws,artist:a,records:checked(records),assets:await assetViews(checked(assets)),
  shots:checked(shots).map(({provider_job,...s}:any)=>({...s,submitted:!!provider_job})),
  jobs:checked(jobs).map((j:any)=>({...j,details:{title:j.details?.title,platform:j.details?.platform,
   provider_output:j.details?.provider_output,seconds:j.details?.seconds}})),release_assets:checked(links)};
}
async function saveRecord(x:any){
 const {kind,artist_id:aid,id,rev}=x;
 if(!kinds.includes(kind)||!x.data||!Object.values(x.data).every(v=>typeof v==="string"&&v.length<10000))throw new ApiError(400,"Invalid record.");
 const data={...x.data};
 // Website publication has its own explicit, checked action.
 delete data.WebsitePublished;delete data.WebsitePublishedAt;
 if(kind==="Artists"){
  if(!data.Name?.trim()||!data.Genre?.trim()||(id&&id!==aid))throw new ApiError(400,"Artist name and musical style are required.");
  for(const [field,prefix] of [["PortraitAsset","image/"],["RehearsalAudio","audio/"]])if(data[field]&&id)byMime(await asset(aid,data[field]),prefix);
 }else if(aid){await workspace(aid);data.Artist=String(aid);}else if(!["Contacts","Income"].includes(kind))throw new ApiError(400,"Choose an artist.");
 if(kind==="Releases"&&data.Status==="Approved"&&!data.Evidence?.trim())throw new ApiError(400,"Record rights before approving.");
 if(kind==="Licenses"&&(!data.Licensee||!data.Start||!data.Expiry||data.Start>data.Expiry))throw new ApiError(400,"Enter the licensee and a valid term.");
 const links:Record<string,string>={};
 if(kind==="Releases")for(const [field,purpose,prefix] of [["Video","video","video/"],["Audio","audio","audio/"]])
  if(data[field])links[purpose]=byMime(await asset(aid,data[field]),prefix).id;
 let result:any;
 if(id){
  let query=db.from("studio_records").select("*").eq("id",id).eq("kind",kind).eq("rev",rev);
  if(kind!=="Artists")query=aid?query.eq("artist_id",aid):query.is("artist_id",null);
  const prev=checked(await query.single());
  const next={...prev.data,...data};
  if(kind==="Releases"){delete next.WebsitePublished;delete next.WebsitePublishedAt;}
  result=checked(await db.from("studio_records").update({data:next}).eq("id",id).eq("rev",rev).select().single());
 }else result=checked(await db.from("studio_records").insert({kind,data}).select().single());
 for(const [purpose,asset_id] of Object.entries(links)){
  const old=checked(await db.from("release_assets").select("*").eq("release_id",result.id).eq("artist_id",aid).eq("purpose",purpose));
  if(old.length&&old[0].asset_id!==asset_id)checked(await db.from("release_assets").update({asset_id}).eq("release_id",result.id).eq("purpose",purpose));
  else if(!old.length)checked(await db.from("release_assets").insert({artist_id:aid,release_id:result.id,asset_id,purpose}));
 }
 return result;
}
async function websitePublication(aid:number,id:number,x:any){
 const release=checked(await db.from("studio_records").select("*").eq("id",id).eq("artist_id",aid).eq("kind","Releases").eq("rev",int(x.rev)).single());
 const data={...release.data};
 if(x.publish===true){
  if(data.Status!=="Approved"||!data.Evidence?.trim()||data.Archived==="true")throw new ApiError(409,"Approve the release and document its rights before publishing.");
  if(!publicReleaseKind(data))throw new ApiError(409,"Publish a 16-second vertical short, a two-minute landscape promo, or a one-hour landscape session.");
  const link=checked(await db.from("release_assets").select("asset_id").eq("artist_id",aid).eq("release_id",id).eq("purpose","video").single());
  const video=byMime(await asset(aid,link.asset_id),"video/");
  if(video.backup_state!=="BackedUp"||video.storage_parts?.length!==1)throw new ApiError(409,"Publish a verified online video from this artist's library.");
  data.WebsitePublished="true";data.WebsitePublishedAt=now();
 }else if(x.publish===false){delete data.WebsitePublished;delete data.WebsitePublishedAt;}
 else throw new ApiError(400,"Choose publish or unpublish.");
 return checked(await db.from("studio_records").update({data}).eq("id",id).eq("rev",release.rev).select().single());
}
async function initUpload(aid:number,x:any){
 await workspace(aid);
 if(!roles.includes(x.role)||!mediaTypes.includes(x.mime)||!Number.isInteger(x.bytes)||x.bytes<1||x.bytes>maxFile)throw new ApiError(400,"Choose a supported media file under 48 MB.");
 if(await bytesUsed()+x.bytes>limit)throw new ApiError(409,"The Free storage allowance is nearly full. Free space or upgrade before uploading.");
 const id=crypto.randomUUID(),filename=safeName(String(x.filename)),key="artists/"+aid+"/"+id+"/"+filename;
 const signed=checked(await db.storage.from("studio-assets").createSignedUploadUrl(key,{upsert:false}));
 return {id,key,bucket:"studio-assets",token:signed.token,filename};
}
async function finishUpload(aid:number,x:any){
 const {id,key,role,mime,filename,sha256,bytes}=x;
 if(!roles.includes(role)||!mediaTypes.includes(mime)||!Number.isInteger(bytes)||bytes<1||bytes>maxFile||
    !/^[0-9a-f-]{36}$/.test(id)||key!=="artists/"+aid+"/"+id+"/"+safeName(filename)||!(/^[0-9a-f]{64}$/).test(sha256))throw new ApiError(400,"Invalid upload confirmation.");
 if(["Reference","Opening frame"].includes(role)&&!mime.startsWith("image/"))throw new ApiError(400,"Select an image.");
 if(["Movement clip","Set","Promo"].includes(role)&&mime!=="video/mp4")throw new ApiError(400,"Select an MP4.");
 if(["Music","Voice"].includes(role)&&!mime.startsWith("audio/"))throw new ApiError(400,"Select audio.");
 const file=checked(await db.storage.from("studio-assets").download(key));
 const buffer=await file.arrayBuffer();
 if(buffer.byteLength!==bytes||await hash(buffer)!==sha256||!mediaMagic(new Uint8Array(buffer),mime))throw new ApiError(422,"Uploaded media failed integrity checks.");
 const part={bucket:"studio-assets",key,bytes,sha256,mime};
 let row=checked(await db.from("artist_assets").upsert({id,artist_id:aid,source_path:"hosted/"+aid+"/"+id+"/"+filename,filename,mime,bytes,sha256,
  media_role:role,backup_state:"BackedUp",storage_parts:[part]},{onConflict:"id"}).select().single());
 if(x.shot_no){
  if(role!=="Movement clip"||mime!=="video/mp4"||Number(x.duration)<7.75||Number(x.duration)>8.25)throw new ApiError(400,"Import an eight-second MP4.");
  const s=await shot(aid,int(x.shot_no));if(!["Draft","Ready","Check provider"].includes(s.state))throw new ApiError(409,"This take is not ready for import.");
  await shotChange(aid,s.shot_no,"Review",{video_asset_id:row.id,issue:null});
  checked(await db.from("artist_jobs").update({state:"Retired",result_message:"Owner imported an alternate take"}).eq("artist_id",aid).eq("shot_no",s.shot_no).eq("action","Movement").eq("state","Check provider"));
 }
 return (await assetViews([row]))[0];
}
async function shotAction(aid:number,i:number,action:string,x:any){
 const s=await shot(aid,i),editable=["Draft","Ready"].includes(s.state);
 if(action==="direction"&&editable)return shotChange(aid,i,"Draft",{...await direction(aid,x),issue:null});
 if(action==="frame"&&editable){const a=byMime(await asset(aid,x.asset_id),"image/");return shotChange(aid,i,"Draft",{frame_asset_id:a.id,issue:null});}
 if(action==="ready"&&s.state==="Draft"&&s.frame_asset_id){
  if((await asset(aid,s.frame_asset_id)).backup_state!=="BackedUp")throw new ApiError(409,"Back up the opening image first.");
  return shotChange(aid,i,"Ready",{issue:null});
 }
 if(action==="approve"&&s.state==="Review"&&s.video_asset_id){
  if((await asset(aid,s.video_asset_id)).backup_state!=="BackedUp")throw new ApiError(409,"A verified backup is required.");
  return shotChange(aid,i,"Approved",{issue:null});
 }
 if(action==="revise"&&["Review","Approved"].includes(s.state))return shotChange(aid,i,"Draft",{video_asset_id:null,provider_job:null,issue:null});
 const jobs=checked(await db.from("artist_jobs").select("*").eq("artist_id",aid).eq("shot_no",i).eq("action","Movement").order("id",{ascending:false}).limit(1)),j=jobs[0];
 if(action==="cancel"&&s.state==="Queued"&&j?.state==="Queued"){
  const updated=checked(await db.from("artist_jobs").update({state:"Cancelled"}).eq("id",j.id).eq("state","Queued").select().single());
  if(updated)return shotChange(aid,i,"Ready",{issue:null});
 }
 if(action==="check"&&s.state==="Check provider"&&j?.details?.provider){await jobChange(j.id,"Rendering",{result_message:null});return shotChange(aid,i,"Rendering",{issue:null});}
 if(action==="clear"&&s.state==="Check provider"&&x.confirm==="CHECKED"&&j){await jobChange(j.id,"Retired",{result_message:"Owner reviewed prior request"});return shotChange(aid,i,"Draft",{provider_job:null,issue:null});}
 throw new ApiError(409,"This action is unavailable for the current shot state.");
}
async function exportsJob(aid:number,x:any){
 const ids=x.ids,seconds=int(x.seconds,16,3600);
 if(!Array.isArray(ids)||new Set(ids).size!==ids.length||ids.length<2||ids.length>Math.floor(seconds/(seconds===3600?8:4))||![16,120,3600].includes(seconds)||x.confirm!=="RENDER"||x.cents!==Math.ceil(seconds*0.02))
  throw new ApiError(400,"Select approved footage and confirm the fal composition estimate.");
 await requireFal(await secret("FAL_KEY"));
 const a=byMime(await asset(aid,x.audio_id),"audio/");await mediaUrl(a);
 const shots=[];
 for(const i of ids){const s=await shot(aid,int(i));if(s.state!=="Approved"||!s.video_asset_id)throw new ApiError(409,"Select approved takes.");const clip=await asset(aid,s.video_asset_id);await mediaUrl(clip);shots.push({shot:i,video_asset_id:clip.id});}
 const d={shots,audio_id:a.id,seconds,title:String(x.title||"New set").slice(0,120),cents:x.cents,postprocess:seconds===16?"vertical":seconds===120?"promo":null};
 return checked(await db.from("artist_jobs").insert({artist_id:aid,action:"Export",details:d,state:"Queued",due_at:now()}).select().single());
}
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response(null,{headers:cors});
 try{
  if(req.method!=="POST")throw new ApiError(405,"Use POST.");
  await owner(req);
  const {path,body:x={}}=await req.json();
  if(path==="")return json(await directory());
  if(path==="/records")return json(await saveRecord(x));
  if(path==="/settings"){
   if(!["FAL_KEY","ELEVENLABS_API_KEY"].includes(x.name)||!(/^[A-Za-z0-9_.:-]{12,512}$/).test(x.key))throw new ApiError(400,"Enter a valid provider API key.");
   if(x.name==="FAL_KEY")await requireFal(x.key);
   await setSecret(x.name,x.key);return json({ok:true});
  }
  const p=String(path).split("/").filter(Boolean),aid=int(p[0]);
  if(p.length===1)return json(await detail(aid));
  if(p[1]==="upload"&&p[2]==="init")return json(await initUpload(aid,x));
  if(p[1]==="upload"&&p[2]==="finish")return json(await finishUpload(aid,x));
  if(p[1]==="assets"&&p[3]==="parts"){
   const a=await asset(aid,p[2]);
   if(a.backup_state!=="BackedUp")throw new ApiError(409,"A complete cloud original is unavailable.");
   const urls=await Promise.all(a.storage_parts.map(async(part:any)=>checked(await db.storage.from(part.bucket).createSignedUrl(part.key,900)).signedUrl));
   return json({urls,filename:a.filename,mime:a.mime,bytes:a.bytes,sha256:a.sha256});
  }
  if(p[1]==="assets"&&p[3]==="retry"){
   const a=await asset(aid,p[2]);if(a.backup_state!=="BackedUp")throw new ApiError(409,"This original is only on its production computer. Upload the local original when available.");
   return json((await assetViews([a]))[0]);
  }
  if(p[1]==="shots"&&p.length===2){
   await workspace(aid);const d=await direction(aid,x);
   if(x.frame_asset_id)byMime(await asset(aid,x.frame_asset_id),"image/");
   const last=checked(await db.from("movement_shots").select("shot_no").eq("artist_id",aid).order("shot_no",{ascending:false}).limit(1)),i=(last[0]?.shot_no||0)+1;
   return json(checked(await db.from("movement_shots").insert({artist_id:aid,shot_no:i,...d,state:"Draft",frame_asset_id:x.frame_asset_id||null}).select().single()));
  }
  if(p[1]==="shots"&&p.length===4)return json(await shotAction(aid,int(p[2]),p[3],x));
  if(p[1]==="generate"){
   if(x.confirm!=="GENERATE"||!Array.isArray(x.ids)||!x.ids.length||x.cents!==x.ids.length*128)throw new ApiError(400,"Confirm the selected paid render estimate.");
   await requireFal(await secret("FAL_KEY"));
   return json({queued:checked(await db.rpc("queue_workspace_renders",{p_artist:aid,p_shots:x.ids,p_cents:x.cents}))});
  }
  if(p[1]==="export")return json(await exportsJob(aid,x));
  if(p[1]==="releases"&&p[3]==="website")return json(await websitePublication(aid,int(p[2]),x));
  if(p[1]==="produce"){
   await workspace(aid);if(!["Music","Voice"].includes(x.action)||x.confirm!=="GENERATE"||!await secret("ELEVENLABS_API_KEY")||typeof x.prompt!=="string"||!x.prompt.length||x.prompt.length>2000)throw new ApiError(400,"Confirm the provider request.");
   if(x.action==="Voice"&&!/^[A-Za-z0-9_-]+$/.test(x.voice_id))throw new ApiError(400,"Enter the voice ID.");
   return json(checked(await db.from("artist_jobs").insert({artist_id:aid,action:x.action,state:"Queued",details:x,due_at:now()}).select().single()));
  }
  if(p[1]==="broadcast"){
   if(!["YouTube","Twitch"].includes(x.platform)||x.confirm!=="BROADCAST"||!Number.isFinite(Date.parse(x.due))||Date.parse(x.due)<=Date.now())throw new ApiError(400,"Choose a future scheduling time.");
   const release=checked(await db.from("studio_records").select("*").eq("artist_id",aid).eq("kind","Releases").eq("id",x.release_id).single());
   if(release.data.Status!=="Approved"||!release.data.Evidence)throw new ApiError(409,"Approve the release with rights evidence first.");
   return json(checked(await db.from("artist_jobs").insert({artist_id:aid,action:"Broadcast",state:"Awaiting encoder",due_at:x.due,details:{platform:x.platform,release_id:release.id,revision:release.rev,title:release.data.Title},
    result_message:"Schedule saved. Connect a managed livestream encoder before broadcast."}).select().single()));
  }
  if(p[1]==="jobs"&&p[3]==="cancel"){
   const j=checked(await db.from("artist_jobs").select("*").eq("artist_id",aid).eq("id",int(p[2])).single());
   if(!["Queued","Awaiting encoder"].includes(j.state)||j.action==="Movement")throw new ApiError(409,"Only pending jobs can be cancelled here.");
   return json(await jobChange(j.id,"Cancelled"));
  }
  if(p[1]==="jobs"&&p[3]==="retry"){
   const j=checked(await db.from("artist_jobs").select("*").eq("artist_id",aid).eq("id",int(p[2])).single());
   if(j.state!=="Storage required"||!j.details?.provider_output)throw new ApiError(409,"No provider output to back up.");
   return json(await jobChange(j.id,"Downloading",{result_message:null}));
  }
  throw new ApiError(404,"Workspace action not found.");
 }catch(error){return json({error:error instanceof ApiError?error.message:"The hosted studio request failed. Refresh and try again."},error instanceof ApiError?error.status:500);}
});
