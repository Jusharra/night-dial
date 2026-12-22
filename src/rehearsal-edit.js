import {createStage} from './rehearsal.js'

// Short, private editing proof. The production worker still renders approved masters.
export function mountRehearsalEdit(root,{shots,audioUrl,seconds,vertical,title,save}){
 const length=16,cut=seconds<3600&&shots.length>Math.ceil(seconds/8)?4:8
 const width=vertical?540:960,height=vertical?960:540
 const canvas=root.querySelector('canvas'),status=root.querySelector('output')
 const start=root.querySelector('[data-test-start]'),download=root.querySelector('[data-test-download]'),backup=root.querySelector('[data-test-save]'),result=root.querySelector('video')
 canvas.width=width;canvas.height=height
 const context=canvas.getContext('2d'),stageCanvas=document.createElement('canvas')
 const stage=createStage(stageCanvas,{width,height})
 const audio=new Audio();audio.crossOrigin='anonymous';audio.src=audioUrl;audio.preload='auto'
 const selected=Array.from({length:length/cut},(_,i)=>shots[i%shots.length])
 const clips=new Map()
 for(const shot of selected){
   if(!shot.url||clips.has(shot.id))continue
   const video=document.createElement('video');video.crossOrigin='anonymous';video.muted=true;video.playsInline=true;video.preload='auto';video.src=shot.url
   clips.set(shot.id,video)
 }
 let raf=0,record=null,stream=null,audioContext=null,destination=null,source=null,closed=false,finished=false,blob=null,objectUrl='',active=null
 const format=()=>['video/mp4;codecs=avc1.42E01E,mp4a.40.2','video/mp4','video/webm;codecs=vp8,opus','video/webm'].find(type=>MediaRecorder.isTypeSupported(type))
 const cover=(image,w,h)=>{const scale=Math.max(width/w,height/h);context.drawImage(image,(width-w*scale)/2,(height-h*scale)/2,w*scale,h*scale)}
 function draw(shot,t){
   const clip=clips.get(shot.id),real=clip&&clip.readyState>=2&&!clip.error&&clip.videoWidth&&clip.videoHeight
   if(real){
     if(active!==clip){active?.pause();active=clip;clip.currentTime=Math.min(t,Math.max(0,clip.duration-.1));clip.play().catch(()=>{})}
     cover(clip,clip.videoWidth,clip.videoHeight)
   }else{
     active?.pause();active=null;stage(shot.direction,t);cover(stageCanvas,width,height)
   }
   context.fillStyle='#101015d9';context.fillRect(12,12,width-24,44)
   context.fillStyle='#fff3e3';context.font='600 20px sans-serif';context.fillText(real?'Recorded take · private edit test':'3D choreography · rehearsal only',25,40)
   status.textContent=shot.label+' · '+(real?'recorded take':'3D rehearsal')
 }
 draw(selected[0],0)
 active?.pause();active=null
 function stop(){
   cancelAnimationFrame(raf);audio.pause();active?.pause();active=null
   if(record?.state==='recording')record.stop()
   stream?.getVideoTracks().forEach(t=>t.stop())
 }
 start.onclick=async()=>{
   if(closed)return
   start.disabled=true;download.hidden=true;backup.hidden=true;backup.disabled=false;result.hidden=true;canvas.hidden=false;finished=false
   if(objectUrl){URL.revokeObjectURL(objectUrl);objectUrl='';result.removeAttribute('src')}
   try{
     if(!globalThis.MediaRecorder||!canvas.captureStream)throw Error('This browser does not support video capture. Try current Chrome or Edge.')
     const mime=format();if(!mime)throw Error('This browser has no supported recording format.')
     if(!audioContext){audioContext=new AudioContext();source=audioContext.createMediaElementSource(audio);destination=audioContext.createMediaStreamDestination();source.connect(destination);source.connect(audioContext.destination)}
     await audioContext.resume()
     audio.currentTime=0;await audio.play();audio.pause();audio.currentTime=0
     if(!Number.isFinite(audio.duration)||audio.duration<length)throw Error('Choose a soundtrack at least 16 seconds long.')
     // The camera footage is loaded before capture; pending shots use the 3D rig.
     await Promise.all([...clips.values()].map(video=>video.readyState>=2?Promise.resolve():new Promise(resolve=>{const timer=setTimeout(resolve,5000);video.addEventListener('loadeddata',()=>{clearTimeout(timer);resolve()},{once:true});video.addEventListener('error',()=>{clearTimeout(timer);resolve()},{once:true})})))
     if(closed)return
     active?.pause();active=null;draw(selected[0],0);stream=canvas.captureStream(30);destination.stream.getAudioTracks().forEach(track=>stream.addTrack(track))
     record=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:2_500_000,audioBitsPerSecond:128_000})
     const chunks=[];record.ondataavailable=event=>{if(event.data.size)chunks.push(event.data)}
     record.onstop=()=>{
       if(closed||!finished)return
       blob=new Blob(chunks,{type:record.mimeType.split(';')[0]});if(!blob.size){status.textContent='Recording was empty. Try again.';start.disabled=false;return}
       objectUrl=URL.createObjectURL(blob);result.src=objectUrl;result.hidden=false;canvas.hidden=true;download.href=objectUrl
       download.download=title.replace(/[^\w.-]+/g,'-')+'-rehearsal-test.'+(blob.type==='video/mp4'?'mp4':'webm');download.hidden=false
       backup.hidden=blob.type!=='video/mp4'||!save;start.disabled=false;start.textContent='Record again';status.textContent='16-second private test ready. Review, download or back up to artist media.'
     }
     record.onerror=()=>{finished=false;stop();start.disabled=false;status.textContent='Recording failed. Try again.'}
     record.start(250);await audio.play()
     let previous=-1
     const animate=()=>{
       if(closed||record.state!=='recording')return
       const t=audio.currentTime
       if(t>=length){finished=true;stop();return}
       const index=Math.min(selected.length-1,Math.floor(t/cut));if(index!==previous){active?.pause();active=null;previous=index}draw(selected[index],t-index*cut)
       root.querySelector('progress').value=t;raf=requestAnimationFrame(animate)
     };animate()
   }catch(err){finished=false;stop();status.textContent=err.message;start.disabled=false}
 }
 backup.onclick=async()=>{
   if(!blob||blob.type!=='video/mp4'||closed)return
   backup.disabled=true;status.textContent='Backing up the private test to Supabase…'
   try{await save(new File([blob],download.download,{type:'video/mp4'}));status.textContent='Test backed up to this artist’s media.'}
   catch(err){status.textContent=err.message;backup.disabled=false}
 }
 return ()=>{closed=true;finished=false;stop();audio.removeAttribute('src');audio.load();for(const clip of clips.values()){clip.pause();clip.removeAttribute('src');clip.load()}audioContext?.close().catch(()=>{});stage.dispose();if(objectUrl)URL.revokeObjectURL(objectUrl)}
}
