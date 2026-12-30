import {db,checked,json,ApiError,secret,jobChange,shotChange,asset,artist,shot,mediaUrl,backupBytes,bytesUsed,providerUrl,fal,limit,maxFile,now,requireFal} from "../_shared/studio.ts";
import {readMp4Metadata,verifyDuration} from "../_shared/mp4.ts";
import {readStableAudio,stableAudioAction,stabilityKey,StabilityError,submitStableAudio} from "../_shared/stable-audio.ts";
import {canAttachSceneFrame,replacedFrameDirection} from "../_shared/scene-frame.ts";
const H3="https://queue.fal.run/minimax/h3-max/image-to-video",VEO="https://queue.fal.run/fal-ai/veo3.1/fast/image-to-video",COMPOSE="https://queue.fal.run/fal-ai/ffmpeg-api/compose",SCALE="https://queue.fal.run/fal-ai/workflow-utilities/scale-video";
const MERGE="https://queue.fal.run/fal-ai/ffmpeg-api/merge-videos",SOUNDTRACK="https://queue.fal.run/fal-ai/ffmpeg-api/merge-audio-video";
const safeError=(e:any)=>e instanceof ApiError?e.message:"The cloud worker could not complete this step.";
async function fail(j:any,message:string,requestRejected=false){
 await jobChange(j.id,j.action==="Movement"&&!requestRejected?"Check provider":"Failed",{result_message:message});
 if(j.action==="Movement"){
  await shotChange(j.artist_id,j.shot_no,requestRejected?"Ready":"Check provider",{issue:message});
  const waiting=checked(await db.from("artist_jobs").select("id,shot_no").eq("artist_id",j.artist_id).eq("action","Movement").eq("state","Queued"));
  for(const q of waiting){await jobChange(q.id,"Cancelled",{result_message:"Batch paused after a provider issue"});await shotChange(j.artist_id,q.shot_no,"Ready",{issue:"Batch paused after a provider issue"});}
 }
}
async function pauseStorage(j:any,message:string){
 await jobChange(j.id,"Storage required",{result_message:message});
 if(j.action==="Movement")await shotChange(j.artist_id,j.shot_no,"Downloading",{issue:message});
}
async function resultBytes(url:string){
 const r=await fetch(providerUrl(url),{signal:AbortSignal.timeout(55000)});
 if(!r.ok)throw new ApiError(r.status,"Could not fetch provider output.");
 const length=Number(r.headers.get("content-length")||0);
 if(length>maxFile)throw new ApiError(413,"The full export exceeds the Free project's individual-object limit. Download the provider output before its URL expires.");
 const reader=r.body?.getReader();if(!reader)throw new ApiError(502,"Provider output is empty.");
 let total=0;const chunks:Uint8Array[]=[];
 try{
  while(true){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>maxFile){await reader.cancel();throw new ApiError(413,"Provider output exceeds the 48 MB cloud upload limit.");}chunks.push(value);}
 }finally{reader.releaseLock();}
 if(await bytesUsed()+total>limit)throw new ApiError(409,"Insufficient Supabase storage. Download the provider output and free space before retrying backup.");
 const bytes=new Uint8Array(total);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
 return bytes.buffer;
}
async function finishRelease(j:any,d:any,a:any=null){
 let release=d.release_id?checked(await db.from("studio_records").select("*").eq("id",d.release_id).eq("artist_id",j.artist_id).eq("kind","Releases").single()):null;
 const data={...release?.data,Artist:String(j.artist_id),Title:String(d.title||"New set"),Format:d.seconds===3600?"Listening set":"Promo",Seconds:String(d.seconds),Orientation:d.postprocess==="vertical"?"Vertical":"Landscape",BPM:release?.data?.BPM||"120",Status:release?.data?.Status==="Approved"?"Approved":"Review",Audio:d.audio_id,PlanQueued:"false",MasterReady:"true"};
 if(a)data.Video=a.id;
 if(!release){release=checked(await db.from("studio_records").insert({kind:"Releases",data}).select().single());await jobChange(j.id,"Downloading",{details:{...d,release_id:release.id}});}
 else release=checked(await db.from("studio_records").update({data}).eq("id",release.id).eq("rev",release.rev).select().single());
 const links=[{artist_id:j.artist_id,release_id:release.id,asset_id:d.audio_id,purpose:"audio"}];
 if(a)links.push({artist_id:j.artist_id,release_id:release.id,asset_id:a.id,purpose:"video"});
 checked(await db.from("release_assets").upsert(links,{onConflict:"release_id,asset_id"}));
 return release;
}
async function attachOutput(j:any,url:string){
 const d={...j.details,provider_output:providerUrl(url),result_asset_id:j.details.result_asset_id||crypto.randomUUID()};
 if(j.action==="Export"){
  try{const meta=await readMp4Metadata(d.provider_output);d.actual_duration_seconds=meta.seconds;if(!verifyDuration(meta,Number(d.seconds))){await jobChange(j.id,"Failed",{details:d,result_message:"Export rejected: video/audio runtime did not match "+d.seconds+" seconds. Open or delete the provider output before retrying."});return;}}
  catch{await jobChange(j.id,"Failed",{details:d,result_message:"Could not verify the exported MP4 duration. Review or delete the provider output before retrying."});return;}
 }
 j=await jobChange(j.id,"Downloading",{details:d,result_message:"Saving and verifying the provider output."});
 if(j.action==="Movement")await shotChange(j.artist_id,j.shot_no,"Downloading");
 try{
  if(j.action==="Export"&&d.seconds===3600&&d.delivery==="YouTube"){
   const release=await finishRelease(j,d);
   await jobChange(j.id,"Done",{details:{...d,release_id:release.id},result_message:"Premiere master ready to download. Upload to YouTube and attach the video link to this release."});return;
  }
  const existing=checked(await db.from("artist_assets").select("*").eq("id",d.result_asset_id).maybeSingle());
  const bytes=existing?null:await resultBytes(url);
  const role=j.action==="Movement"?"Movement clip":d.seconds===3600?"Set":"Promo";
  const filename=j.action==="Movement"?"Shot "+String(j.shot_no).padStart(2,"0")+" - take.mp4":String(d.title||"Night Dial set")+".mp4";
  const a=existing||await backupBytes(j.artist_id,role,filename,"video/mp4",bytes!,undefined,d.result_asset_id);
  if(j.action==="Movement"){
    await shotChange(j.artist_id,j.shot_no,"Review",{video_asset_id:a.id,issue:null});
  }else{const release=await finishRelease(j,d,a);j=await jobChange(j.id,"Downloading",{details:{...d,release_id:release.id}});}
  await jobChange(j.id,"Done",{result_asset_id:a.id,result_message:"Cloud backup verified."});
 }catch(e){
  if(j.action==="Export"&&d.delivery==="YouTube")await jobChange(j.id,"Downloading",{result_message:safeError(e)+" Retrying release record only."});
  else await pauseStorage(j,safeError(e)+" The render itself will not be charged again on backup retry.");
 }
}
async function submitVisual(j:any,key:string){
 if(j.action==="Movement"&&await bytesUsed()+18_000_000>limit){
  await fail(j,"Storage capacity is too low for another take. No provider request was submitted.",true);return;
 }
 try{await requireFal(key);}catch(e){await fail(j,safeError(e)+" No provider request was submitted.",true);return;}
 let body:any, endpoint:string,details={...j.details};
 if(j.action==="Movement"){
  const frame=await asset(j.artist_id,j.details.frame_asset_id);
  if(j.details.model==="veo-3.1-fast"){
   if(Number(frame.bytes)>8_000_000){await fail(j,"Veo requires an opening image below 8 MB. No render was submitted.",true);return;}
   body={image_url:await mediaUrl(frame,21600),prompt:j.details.prompt,duration:"8s",resolution:"1080p",aspect_ratio:"16:9",generate_audio:false};endpoint=VEO;
  }else{body={image_url:await mediaUrl(frame,21600),prompt:j.details.prompt,duration:8,resolution:"1080P"};endpoint=H3;}
 }else{
  const d=j.details,seconds=d.seconds,videoUrls=await Promise.all(d.shots.map(async(s:any)=>mediaUrl(await asset(j.artist_id,s.video_asset_id),21600)));
  details.postprocess_stage="reel";
  if(seconds===3600){body={video_urls:videoUrls,target_fps:30,resolution:{width:1280,height:720}};endpoint=MERGE;}
  else{
   const cutSeconds=videoUrls.length>Math.ceil(seconds/8)?4:8;
   const frames=Array.from({length:Math.ceil(seconds/cutSeconds)},(_,i)=>({timestamp:i*cutSeconds*1000,duration:Math.min(cutSeconds*1000,seconds*1000-i*cutSeconds*1000),url:videoUrls[i%videoUrls.length]}));
   body={tracks:[{id:"performance",type:"video",keyframes:frames}]};endpoint=COMPOSE;
  }
 }
 // Claim before submitting. A timeout or interrupted submission never causes
 // an automatic second billable request.
 const claim=checked(await db.from("artist_jobs").update({state:"Submitting",details}).eq("id",j.id).eq("state","Queued").select().single());
 if(j.action==="Movement")await shotChange(j.artist_id,j.shot_no,"Submitting");
 try{
  const remote=await fal(endpoint,key,body);
  if(!remote.status_url||!remote.response_url)throw new ApiError(502,"Provider returned no queue handle.");
  await jobChange(claim.id,"Rendering",{details:{...details,provider:remote},result_message:null});
  if(j.action==="Movement")await shotChange(j.artist_id,j.shot_no,"Rendering",{provider_job:remote,issue:null});
 }catch(e){
  const rejected=e instanceof ApiError&&[401,402,403].includes(e.status);
  await fail(claim,safeError(e)+(rejected?" The provider rejected the request.":" Check fal account history before retrying."),rejected);
 }
}
async function submitSoundtrack(j:any,url:string,key:string){
 const source=providerUrl(url),d=j.details,target=d.seconds===3600?d.shots.length*8:Number(d.seconds);
 // Reject a reel with missing or stretched footage before paying to add audio.
 try{const m=await readMp4Metadata(source);if(Math.abs(m.video-target)>Math.max(.3,d.seconds===3600?d.shots.length*.15:.3))throw Error("Unexpected reel runtime");}
 catch{await jobChange(j.id,"Failed",{details:{...d,provider_output:source},result_message:"The visual reel did not match the selected movement timing. Review or delete its output before retrying."});return;}
 const audio=await mediaUrl(await asset(j.artist_id,d.audio_id),21600);
 const details={...d,reel_provider:d.provider,reel_output:source,postprocess_stage:"soundtrack"};delete details.provider;
 j=await jobChange(j.id,"Submitting",{details,result_message:"Matching the moving visual reel to the soundtrack."});
 try{
  const remote=await fal(SOUNDTRACK,key,{video_url:source,audio_url:audio,start_offset:0,video_fill:d.seconds===3600?"loop":"none"});
  if(!remote.status_url||!remote.response_url)throw new ApiError(502,"The soundtrack request returned no queue handle.");
  await jobChange(j.id,"Rendering",{details:{...details,provider:remote},result_message:"Encoding the soundtrack and moving footage."});
 }catch(e){await jobChange(j.id,"Failed",{details:{...details,provider_output:source},result_message:safeError(e)+" The visual reel is available; check fal history before retrying."});}
}
async function submitScale(j:any,url:string,key:string){
 const source=providerUrl(url),vertical=j.details.postprocess==="vertical";
 try{const metadata=await readMp4Metadata(source);if(!verifyDuration(metadata,Number(j.details.seconds)))throw Error("Unexpected composition duration");}
 catch{await jobChange(j.id,"Failed",{details:{...j.details,provider_output:source},result_message:"The composed video and audio durations do not match the release. Review or delete the output before resizing."});return;}
 const details={...j.details,composition_provider:j.details.provider,composition_output:source,postprocess_stage:"scale"};
 delete details.provider;
 // Store the completed composition and claim the separate resize before paying.
 j=await jobChange(j.id,"Submitting",{details,result_message:vertical?"Reframing for vertical social video.":"Encoding the two-minute promo."});
 try{
  const remote=await fal(SCALE,key,{video_url:source,width:vertical?720:1280,height:vertical?1280:720,mode:vertical?"crop":"pad",codec:"libx264",preset:"fast",crf:26});
  if(!remote.status_url||!remote.response_url)throw new ApiError(502,"The resize request returned no queue handle.");
  await jobChange(j.id,"Rendering",{details:{...details,provider:remote},result_message:vertical?"Rendering the vertical short.":"Encoding the promo."});
 }catch(e){await jobChange(j.id,"Failed",{details:{...details,provider_output:source},result_message:safeError(e)+" Composition is available. Check the resize request before retrying."});}
}
async function advanceVisual(j:any,key:string){
 if(j.state==="Submitting"){
  if(j.details.provider)await jobChange(j.id,"Rendering");
  else if(j.details.postprocess_stage==="scale")await jobChange(j.id,"Failed",{details:{...j.details,provider_output:j.details.composition_output},result_message:"Resize submission is uncertain. The original composition is available; check fal history before retrying."});
  else if(j.details.postprocess_stage==="soundtrack")await jobChange(j.id,"Failed",{details:{...j.details,provider_output:j.details.reel_output},result_message:"Soundtrack submission is uncertain. The visual reel is available; check fal history before retrying."});
  else await fail(j,"The previous request has no confirmed provider handle. Check fal history before resubmitting.");
  return;
 }
 if(j.state==="Downloading"&&j.details.provider_output){await attachOutput(j,j.details.provider_output);return;}
 const p=j.details.provider;
 if(!p){await fail(j,"Provider job handle unavailable.");return;}
 try{
  const status=await fal(p.status_url,key);
  if(["IN_QUEUE","IN_PROGRESS"].includes(status.status))return;
  if(status.status!=="COMPLETED"){await fail(j,"The provider returned an unsuccessful job status.");return;}
  const result=await fal(p.response_url,key);
  const stage=j.details.postprocess_stage,scaled=stage==="scale";
  const url=result.video?.url||result.video_url;
  if(!url)throw new ApiError(502,"Provider output is missing.");
  if(j.action==="Export"&&stage==="reel"){await submitSoundtrack(j,url,key);return;}
  if(j.action==="Export"&&j.details.postprocess&&!scaled){await submitScale(j,url,key);return;}
  if(scaled){
   const vertical=j.details.postprocess==="vertical";
   if(result.scaled_width!==(vertical?720:1280)||result.scaled_height!==(vertical?1280:720)){
    await jobChange(j.id,"Failed",{details:{...j.details,provider_output:providerUrl(url)},result_message:"Provider returned unexpected output dimensions. Review the output before trying again."});return;
   }
  }
  await attachOutput(j,url);
 }catch(e){
  // Polling is read-only. A transient poll error can be tried later.
  await jobChange(j.id,"Rendering",{result_message:safeError(e)});
 }
}
async function produceAudio(j:any,key:string){
 const d=j.details;const claim=checked(await db.from("artist_jobs").update({state:"Submitting"}).eq("id",j.id).eq("state","Queued").select().single());
 try{
  const route=j.action==="Music"?"music":"text-to-speech/"+encodeURIComponent(d.voice_id);
  const body=j.action==="Music"?{prompt:d.prompt,music_length_ms:30000,force_instrumental:true}:{text:d.prompt,model_id:"eleven_multilingual_v2"};
  const r=await fetch("https://api.elevenlabs.io/v1/"+route,{method:"POST",headers:{"xi-api-key":key,"Content-Type":"application/json"},body:JSON.stringify(body),signal:AbortSignal.timeout(110000)});
  if(!r.ok||!r.headers.get("content-type")?.startsWith("audio/"))throw new ApiError(r.status,"ElevenLabs did not return audio.");
  const a=await backupBytes(j.artist_id,j.action,j.action+" - "+j.id+".mp3","audio/mpeg",await r.arrayBuffer());
  await jobChange(j.id,"Done",{result_asset_id:a.id,result_message:"Cloud backup verified."});
 }catch(e){await fail(claim,safeError(e)+" No automatic paid retry.");}
}
async function finishSceneFrame(j:any,a:any){
 const d=j.details;
 const existing=checked(await db.from("artist_scene_frames").select("approved").eq("artist_id",j.artist_id).eq("room",d.room).eq("angle",d.angle).eq("asset_id",a.id).maybeSingle());
 if(!existing)checked(await db.from("artist_scene_frames").insert({artist_id:j.artist_id,room:d.room,angle:d.angle,asset_id:a.id,approved:false}));
 let attached=false;
 for(let attempt=0;attempt<2;attempt++){
  const [current,owner]=await Promise.all([shot(j.artist_id,j.shot_no),artist(j.artist_id)]);
  if(current.frame_asset_id===a.id){attached=true;break;}
  if(!canAttachSceneFrame(j,current,owner.data))break;
  const saved=checked(await db.from("movement_shots").update({state:"Draft",frame_asset_id:a.id,
   direction:replacedFrameDirection(current.direction,current.frame_asset_id,a.id),issue:null,updated_at:now()})
   .eq("artist_id",j.artist_id).eq("shot_no",j.shot_no).eq("updated_at",current.updated_at).in("state",["Draft","Ready"]).select("shot_no"));
  if(!saved.length)continue;
  attached=true;
  checked(await db.from("movement_history").insert({artist_id:j.artist_id,shot_no:j.shot_no,action:"Draft",occurred_at:now(),detail:"Generated scene frame awaits owner approval"}));
  break;
 }
 await jobChange(j.id,"Done",{result_asset_id:a.id,result_message:attached?"New opening frame backed up and ready for review.":"Frame backed up to the scene library because the shot’s visual setup changed."});
}
async function produceSceneFrame(j:any){
 const d=j.details,existing=checked(await db.from("artist_assets").select("*").eq("artist_id",j.artist_id).eq("id",d.result_asset_id).maybeSingle());
 if(existing){await finishSceneFrame(j,existing);return;}
 if(j.state!=="Queued"){await jobChange(j.id,"Failed",{result_message:"Previous image generation was interrupted. Check OpenAI billing before requesting again."});return;}
 const key=await secret("OPENAI_API_KEY");if(!key){await jobChange(j.id,"Failed",{result_message:"OpenAI key required. No request submitted."});return;}
 if(await bytesUsed()+8_000_000>limit){await jobChange(j.id,"Failed",{result_message:"Insufficient private storage. No request submitted."});return;}
 const ref=await asset(j.artist_id,d.reference_asset_id),part=ref.storage_parts?.[0];
 if(ref.backup_state!=="BackedUp"||ref.storage_parts.length!==1||!ref.mime.startsWith("image/")){await jobChange(j.id,"Failed",{result_message:"Artist reference unavailable. No request submitted."});return;}
 const original=checked(await db.storage.from(part.bucket).download(part.key));
 const claim=checked(await db.from("artist_jobs").update({state:"Submitting"}).eq("id",j.id).eq("state","Queued").select().single());
 try{
  const form=new FormData();form.set("model","gpt-image-2.6-flare");form.set("image",new Blob([original],{type:ref.mime}),ref.filename);form.set("prompt",d.prompt);form.set("size","2048x1152");form.set("quality","medium");form.set("output_format","jpeg");form.set("output_compression","90");
  const r=await fetch("https://api.openai.com/v1/images/edits",{method:"POST",headers:{Authorization:"Bearer "+key},body:form,signal:AbortSignal.timeout(110000)});
  if(!r.ok)throw new ApiError(r.status,"OpenAI image request returned HTTP "+r.status+". Review key, model access or billing.");
  const result=await r.json(),encoded=result.data?.[0]?.b64_json;if(!encoded)throw new ApiError(502,"OpenAI returned no image.");
  const bytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
  const a=await backupBytes(j.artist_id,"Opening frame","Scene "+(d.room+1)+" - camera "+(d.angle+1)+" - "+j.id+".jpg","image/jpeg",bytes.buffer,undefined,d.result_asset_id);
  await finishSceneFrame(claim,a);
 }catch(e){
  const saved=checked(await db.from("artist_assets").select("*").eq("artist_id",j.artist_id).eq("id",d.result_asset_id).maybeSingle());
  if(saved){await jobChange(j.id,"Downloading",{result_message:"Image saved; finalizing scene reference."});return;}
  await jobChange(j.id,"Failed",{result_message:safeError(e)+" No automatic paid retry."});
 }
}
async function advanceStableAudio(j:any){
 const d=j.details;
 const saved=checked(await db.from("artist_assets").select("id").eq("artist_id",j.artist_id).eq("id",d.asset_id).maybeSingle());
 if(saved){await jobChange(j.id,"Done",{result_asset_id:saved.id,result_message:"Added to Audio sources."});return;}
 const key=await secret(stabilityKey);
 const defer=(message:string)=>jobChange(j.id,"Rendering",{due_at:new Date(Date.now()+75000).toISOString(),result_message:message});
 const failure=(e:unknown)=>e instanceof StabilityError?e.message:safeError(e);
 if(j.state==="Queued"){
  if(!key){await fail(j,"Connect the Stability API key first. No generation submitted.");return;}
  if(await bytesUsed()+d.seconds*40000+100000>limit){await fail(j,"Insufficient private storage. No generation submitted.");return;}
  const claim=checked(await db.from("artist_jobs").update({state:"Submitting"}).eq("id",j.id).eq("state","Queued").select("id").maybeSingle());
  if(!claim)return;
  try{
   const id=await submitStableAudio(key,d.prompt,d.seconds);
   await jobChange(j.id,"Rendering",{details:{...d,generation_id:id,submitted_at:now()},due_at:new Date(Date.now()+75000).toISOString(),result_message:"Generating with Stable Audio."});
  }catch(e){await fail(j,failure(e)+" Check your Stability account before trying again.");}
  return;
 }
 if(!d.generation_id){await fail(j,"The submission was interrupted. Check your Stability account before trying again.");return;}
 if(Date.now()-Date.parse(d.submitted_at)>6*60*60*1000){await fail(j,"The result was not saved within six hours. Check your Stability account before trying again.");return;}
 if(!key){await defer("Reconnect the Stability API key to retrieve this result.");return;}
 try{
  const output=await readStableAudio(key,d.generation_id,maxFile);
  if(!output){await defer("Generating with Stable Audio.");return;}
  if(await bytesUsed()+output.bytes.byteLength>limit){await defer("Free private storage so the worker can save this result.");return;}
  const title=String(d.title).slice(0,75);
  const a=await backupBytes(j.artist_id,"Source",`${title} - Stable Audio ${j.id}.mp3`,"audio/mpeg",output.bytes,`stability/${d.generation_id}`,d.asset_id);
  await jobChange(j.id,"Done",{details:{...d,seed:output.seed},result_asset_id:a.id,result_message:"Added to Audio sources."});
 }catch(e){
  if(e instanceof StabilityError&&[400,404,422].includes(e.status))await fail(j,e.message);
  else await defer(failure(e));
 }
}
Deno.serve(async req=>{
 if(req.method!=="POST")return json({error:"Use POST."},405);
 const stamp=req.headers.get("x-night-dial-timestamp")||"",signature=req.headers.get("x-night-dial-signature")||"";
 const expected=await secret("WORKER_TOKEN").catch(()=>null);
 if(!expected||!/^\d{10,12}$/.test(stamp)||Math.abs(Date.now()/1000-Number(stamp))>120||!(/^[0-9a-f]{64}$/).test(signature))
   return json({error:"Worker authentication required."},401);
 const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(expected),{name:"HMAC",hash:"SHA-256"},false,["verify"]);
 const bytes=new Uint8Array(signature.match(/../g)!.map(x=>parseInt(x,16)));
 if(!await crypto.subtle.verify("HMAC",key,bytes,new TextEncoder().encode(stamp)))return json({error:"Worker authentication required."},401);
 const claimed=checked(await db.rpc("studio_claim_worker"));if(!claimed)return json({status:"busy"});
 try{
  const [stable]=checked(await db.from("artist_jobs").select("*").eq("action",stableAudioAction)
   .in("state",["Queued","Submitting","Rendering","Downloading"]).lte("due_at",now()).order("due_at").limit(1));
  if(stable){await advanceStableAudio(stable);return json({status:"processed",job:stable.id});}
  const jobs=checked(await db.from("artist_jobs").select("*").in("action",["Movement","Export","Music","Voice","Scene frame"]).in("state",["Submitting","Rendering","Downloading","Queued"]).lte("due_at",now()).order("id").limit(45));
  const active=jobs.find(j=>j.state!=="Queued");
  const j=active||jobs[0];if(!j)return json({status:"idle"});
  if(["Movement","Export"].includes(j.action)){
    const key=await secret("FAL_KEY");if(!key)return json({status:"fal key required"});
    if(j.state==="Queued")await submitVisual(j,key);else await advanceVisual(j,key);
  }else if(j.action==="Scene frame")await produceSceneFrame(j);
  else{
    if(j.state!=="Queued")await fail(j,"Previous audio generation interrupted. Check the provider before retrying.");
    else {const key=await secret("ELEVENLABS_API_KEY");if(key)await produceAudio(j,key);}
  }
  return json({status:"processed",job:j.id});
 }catch(e){return json({error:safeError(e)},500);}
 finally{await db.rpc("studio_release_worker");}
});
