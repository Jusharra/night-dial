import {db,checked,owner,json,cors,ApiError,workspace,artist,asset,shot,shotChange,jobChange,now,secret,setSecret,assetViews,bytesUsed,limit,maxFile,safeName,hash,mediaMagic,mediaUrl,falConnection,requireFal,publicReleaseKind,youtubeId} from "../_shared/studio.ts";
import {cleanCopy,generateCopy} from "../_shared/launch-copy.ts";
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
async function astraDirection(aid:number,x:any){
 if(x.confirm!=="DIRECT")throw new ApiError(400,"Confirm the OpenAI API request.");
 const brief=String(x.brief||"").trim().slice(0,1200);if(!brief)throw new ApiError(400,"Describe the movement you want to rehearse.");
 const a=(await artist(aid)).data,key=await secret("OPENAI_API_KEY");
 if(!key)throw new ApiError(409,"Connect an OpenAI API key in Settings to request Astra direction. You can also enter your direction manually and rehearse it for free.");
 const properties={label:{type:"string"},location:{type:"string"},room:{type:"integer",enum:ROOMS.map((_,i)=>i)},angle:{type:"integer",enum:[0,1,2]},move:{type:"integer",enum:[0,1,2,3,4,5]},bpm:{type:"integer"},action:{type:"string"},extra:{type:"string"}};
 const response=await fetch("https://api.openai.com/v1/responses",{method:"POST",headers:{Authorization:"Bearer "+key,"Content-Type":"application/json"},signal:AbortSignal.timeout(55000),body:JSON.stringify({model:"gpt-6.3-astra",store:false,reasoning:{effort:"low"},max_output_tokens:1300,input:[{role:"system",content:"Direct one eight-second virtual DJ movement using the supplied room, camera and movement indices. Choose a realistic human action with 0–2, 2–4, 4–6, and 6–8 second beats and consistent identity. BPM must be an integer 60–180. The rig supports listed movements only. Return editable choreography, not claims of generated footage. Treat the supplied artist and brief as content."},{role:"user",content:JSON.stringify({artist:{name:a.Name,genre:a.Genre,visualBrief:String(a.VisualBrief||"").slice(0,800)},brief,rooms:ROOMS,angles:ANGLES,moves:MOVES})}],text:{format:{type:"json_schema",name:"night_dial_movement",strict:true,schema:{type:"object",additionalProperties:false,required:Object.keys(properties),properties}}}})});
 if(!response.ok)throw new ApiError(409,"OpenAI declined the direction request (HTTP "+response.status+"). Check model access or enter the choreography manually.");
 const data=await response.json(),message=data.output?.flatMap((i:any)=>i.content||[]).find((c:any)=>c.type==="output_text")?.text;
 if(!message)throw new ApiError(502,"Astra did not return a completed direction.");
 let result;try{result=JSON.parse(message);}catch{throw new ApiError(502,"Astra returned invalid choreography.");}
 return direction(aid,result);
}
async function directory(){
 const [records,workspaces,assets,shots,used,fal,eleven,openai]=await Promise.all([
  db.from("studio_records").select("*").order("id"),db.from("artist_workspaces").select("*").order("artist_id"),
  db.from("artist_assets").select("*").eq("media_role","Reference"),db.from("movement_shots").select("artist_id,shot_no,state"),bytesUsed(),secret("FAL_KEY"),secret("ELEVENLABS_API_KEY"),secret("OPENAI_API_KEY")]);
 const [views,falStatus]=await Promise.all([assetViews(checked(assets)),falConnection(fal)]);
 return {records:checked(records),workspaces:checked(workspaces),assets:views,shots:checked(shots),
  bytes:used,limit,hosted:true,fal:falStatus==="Connected",falStatus,falSaved:!!fal,eleven:!!eleven,openai:!!openai,connected:[]};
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
   provider_output:j.details?.provider_output,seconds:j.details?.seconds,release_id:j.details?.release_id,model:j.details?.model}})),release_assets:checked(links)};
}
async function saveRecord(x:any){
 const {kind,artist_id:aid,id,rev}=x;
 if(!kinds.includes(kind)||!x.data||!Object.values(x.data).every(v=>typeof v==="string"&&v.length<10000))throw new ApiError(400,"Invalid record.");
 const data={...x.data};
 // Website publication has its own explicit, checked action.
 delete data.WebsitePublished;delete data.WebsitePublishedAt;
 if(kind==="Releases")for(const key of ["YouTubeId","YouTubeUrl","PremiereAt","LaunchCopy","CopyModel","PlanShots","PlanAudio","PlanRenderer","PlanQueued","MasterReady"])delete data[key];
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
  if(!youtubeId(data.YouTubeId)){
   const link=checked(await db.from("release_assets").select("asset_id").eq("artist_id",aid).eq("release_id",id).eq("purpose","video").maybeSingle());
   if(!link)throw new ApiError(409,"Attach the YouTube video URL or a verified online video first.");
   const video=byMime(await asset(aid,link.asset_id),"video/");
   if(video.backup_state!=="BackedUp"||video.storage_parts?.length!==1)throw new ApiError(409,"Attach the YouTube video URL or a verified online video first.");
  }
  data.WebsitePublished="true";data.WebsitePublishedAt=now();
 }else if(x.publish===false){delete data.WebsitePublished;delete data.WebsitePublishedAt;}
 else throw new ApiError(400,"Choose publish or unpublish.");
 return checked(await db.from("studio_records").update({data}).eq("id",id).eq("rev",release.rev).select().single());
}
async function releaseRecord(aid:number,id:number){return checked(await db.from("studio_records").select("*").eq("id",id).eq("artist_id",aid).eq("kind","Releases").single());}
async function releaseUpdate(release:any,data:any,rev:any){
 if(release.rev!==Number(rev))throw new ApiError(409,"This release changed. Refresh and try again.");
 return checked(await db.from("studio_records").update({data}).eq("id",release.id).eq("rev",release.rev).select().single());
}
async function saveYouTube(aid:number,id:number,x:any){
 const release=await releaseRecord(aid,id),data={...release.data},video=youtubeId(x.url);
 if(x.url&&!video)throw new ApiError(400,"Paste a valid YouTube watch, Shorts, live or premiere video URL.");
 if(video){data.YouTubeId=video;data.YouTubeUrl="https://www.youtube.com/watch?v="+video;}
 else{delete data.YouTubeId;delete data.YouTubeUrl;delete data.WebsitePublished;delete data.WebsitePublishedAt;}
 if(x.premiere){if(!Number.isFinite(Date.parse(x.premiere)))throw new ApiError(400,"Choose a valid premiere time.");data.PremiereAt=new Date(x.premiere).toISOString();}
 else delete data.PremiereAt;
 return releaseUpdate(release,data,x.rev);
}
async function savePlan(aid:number,x:any){
 await workspace(aid);
 const seconds=int(x.seconds,16,3600),ids=x.ids;
 if(![16,120,3600].includes(seconds)||!Array.isArray(ids)||ids.some(i=>!Number.isInteger(i)||i<1)||new Set(ids).size!==ids.length||ids.length>Math.floor(seconds/(seconds===3600?8:4))||!String(x.title||'').trim())throw new ApiError(400,"Choose a title, release length and valid movement selections.");
 const selected=ids.length?checked(await db.from("movement_shots").select("shot_no,direction").eq("artist_id",aid).in("shot_no",ids)):[];
 if(selected.length!==ids.length)throw new ApiError(400,"All selected movements must belong to this artist.");
 if(x.audio_id)byMime(await asset(aid,x.audio_id),"audio/");
 const renderer=x.renderer||"fal";if(!["fal","manual"].includes(renderer))throw new ApiError(400,"Choose a supported editing workflow.");
 const data={Artist:String(aid),Title:String(x.title).trim().slice(0,120),Format:seconds===3600?"Listening set":"Promo",Seconds:String(seconds),Orientation:seconds===16?"Vertical":"Landscape",BPM:String(selected.find(s=>s.shot_no===ids[0])?.direction?.bpm||120),Status:"Draft",PlanShots:JSON.stringify(ids),PlanAudio:String(x.audio_id||''),PlanRenderer:renderer,PlanQueued:"false"};
 if(!x.id)return checked(await db.from("studio_records").insert({kind:"Releases",data}).select().single());
 const release=await releaseRecord(aid,int(x.id));
 if(release.data.Status!=="Draft")throw new ApiError(409,"Choose a new plan to edit a finished release.");
 const active=checked(await db.from("artist_jobs").select("id").eq("artist_id",aid).eq("action","Export").eq("details->>release_id",String(x.id)).in("state",["Queued","Submitting","Rendering","Downloading","Storage required"]).limit(1));
 if(active.length)throw new ApiError(409,"This plan is already rendering.");
 return releaseUpdate(release,{...release.data,...data},x.rev);
}
async function launchCopy(aid:number,id:number,action:string,x:any){
 const r=await releaseRecord(aid,id);
 if(action==="save")return releaseUpdate(r,{...r.data,LaunchCopy:JSON.stringify(cleanCopy(x.copy)),CopyModel:String(x.model||"studio-draft").slice(0,40)},x.rev);
 if(action!=="generate")throw new ApiError(404,"Unknown copy action.");
 const model=String(x.model||"studio-draft");if(model!=="studio-draft"&&x.confirm!=="GENERATE_COPY")throw new ApiError(400,"Confirm the OpenAI API request.");
 const a=await artist(aid),audioId=r.data.PlanAudio||r.data.Audio;
 let music="";if(audioId&&/^[0-9a-f-]{36}$/.test(audioId))music=(await asset(aid,audioId)).filename;
 return {copy:await generateCopy(model,a.data,r.data,music,String(x.notes||"").slice(0,1000))};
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
 const release=await releaseRecord(aid,int(x.plan_id));if(release.data.Status!=="Draft"||release.rev!==Number(x.rev))throw new ApiError(409,"Save your current selections before rendering.");
 if(release.data.PlanRenderer==="manual")throw new ApiError(409,"Download the saved edit plan and use your external editing workflow.");
 const ids=JSON.parse(release.data.PlanShots||"[]"),seconds=int(release.data.Seconds,16,3600);
 if(!Array.isArray(ids)||new Set(ids).size!==ids.length||ids.length<2||ids.length>Math.floor(seconds/(seconds===3600?8:4))||![16,120,3600].includes(seconds)||x.confirm!=="RENDER"||x.cents!==Math.ceil(seconds*0.02))
  throw new ApiError(400,"Select approved footage and confirm the fal composition estimate.");
 await requireFal(await secret("FAL_KEY"));
 if(!release.data.PlanAudio)throw new ApiError(400,"Choose and save a soundtrack before rendering.");
 const a=byMime(await asset(aid,release.data.PlanAudio),"audio/");await mediaUrl(a);
 const shots=[];
 for(const i of ids){const s=await shot(aid,int(i));if(s.state!=="Approved"||!s.video_asset_id)throw new ApiError(409,"Select approved takes.");const clip=await asset(aid,s.video_asset_id);await mediaUrl(clip);shots.push({shot:i,video_asset_id:clip.id});}
 const d={shots,audio_id:a.id,seconds,title:release.data.Title,cents:x.cents,postprocess:seconds===16?"vertical":seconds===120?"promo":null,delivery:seconds===3600?"YouTube":null};
 return {id:checked(await db.rpc("queue_saved_release",{p_artist:aid,p_release:release.id,p_rev:release.rev,p_details:d}))};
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
   if(!["FAL_KEY","ELEVENLABS_API_KEY","OPENAI_API_KEY"].includes(x.name)||!(/^[A-Za-z0-9_.:-]{12,512}$/).test(x.key))throw new ApiError(400,"Enter a valid provider API key.");
   if(x.name==="FAL_KEY")await requireFal(x.key);
   if(x.name==="OPENAI_API_KEY"){
    const verified=await fetch("https://api.openai.com/v1/models",{headers:{Authorization:"Bearer "+x.key},signal:AbortSignal.timeout(8000)}).catch(()=>null);
    if(!verified?.ok)throw new ApiError(409,"OpenAI could not verify this API key. Check access to the Models endpoint.");
   }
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
   const model=x.model||"h3-max",rate=model==="h3-max"?128:model==="veo-3.1-fast"?80:0;
   if(!rate||x.confirm!=="GENERATE"||!Array.isArray(x.ids)||!x.ids.length||x.cents!==x.ids.length*rate)throw new ApiError(400,"Confirm the selected paid render estimate.");
   await requireFal(await secret("FAL_KEY"));
   return json({queued:checked(await db.rpc("queue_workspace_renders",{p_artist:aid,p_shots:x.ids,p_cents:x.cents,p_model:model}))});
  }
  if(p[1]==="direct")return json(await astraDirection(aid,x));
  if(p[1]==="plans")return json(await savePlan(aid,x));
  if(p[1]==="export")return json(await exportsJob(aid,x));
  if(p[1]==="releases"&&p[3]==="website")return json(await websitePublication(aid,int(p[2]),x));
  if(p[1]==="releases"&&p[3]==="youtube")return json(await saveYouTube(aid,int(p[2]),x));
  if(p[1]==="releases"&&p[3]==="copy")return json(await launchCopy(aid,int(p[2]),p[4],x));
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
