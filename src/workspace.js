import {createStage} from './rehearsal.js'
import {mountRehearsalEdit} from './rehearsal-edit.js'
import {rooms,moves,angles} from './shots.js'
import {ink} from './resident-art.js'
import {outfits,chicagoRoom,sceneWardrobe,wardrobeFrameKey} from '../supabase/functions/_shared/wardrobe.ts'
import {inactiveFrameIds,retiredFrameIds} from '../supabase/functions/_shared/scene-frame.ts'
import {rehearsalSubject,rehearsalSubjects} from '../supabase/functions/_shared/rehearsal-subject.ts'
import {musicMasterSuffix,musicState} from '../supabase/functions/_shared/music-recipe.ts'
import {musicStudio,mountMusicStudio} from './music-studio.js'

export function mountWorkspace(transport={}){
 const $=id=>document.getElementById(id)
 const screen=$('screen'), modal=$('modal')
 const e=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
 const button=(label,action,cls='',attrs='')=>'<button type="button" class="'+cls+'" data-action="'+e(action)+'" '+attrs+'>'+e(label)+'</button>'
 const aHref=(text,href,cls='button')=>'<a class="'+cls+'" href="'+e(href)+'">'+e(text)+'</a>'
 const badge=(text,theme='')=>'<span class="badge '+theme+'">'+e(text)+'</span>'
 const status=s=>badge(s,s==='BackedUp'||s==='Approved'||s==='Done'?'':s==='Pending'||s==='Backup pending'||s==='Check provider'||s==='LocalOnly'?'warn':'neutral')
 const imgUrl=id=>transport.mediaUrl?transport.mediaUrl(id):'/api/workspace/assets/'+encodeURIComponent(id)
 const image=(id,cls='',alt='')=>id&&imgUrl(id)?'<img class="'+cls+'" loading="lazy" src="'+imgUrl(id)+'" alt="'+e(alt)+'"/>':''
 const select=(name,opts,current,required=false)=>'<select name="'+e(name)+'" '+(required?'required':'')+'>'+opts.map(o=>{const [value,label]=Array.isArray(o)?o:[o,o];return '<option value="'+e(value)+'" '+(String(value)===String(current)?'selected':'')+'>'+e(label)+'</option>'}).join('')+'</select>'
 const field=(label,name,value='',type='text',required=false)=>'<label>'+e(label)+(type==='notes'?'<textarea name="'+name+'" rows="3">'+e(value)+'</textarea>':'<input name="'+name+'" type="'+type+'" value="'+e(value)+'" '+(required?'required':'')+'/>')+'</label>'
 const group=(label,html)=>'<label>'+e(label)+html+'</label>'
 const empty=(t)=>'<div class="empty">'+e(t)+'</div>'
 const size=b=>b>=1e9?(b/1e9).toFixed(2)+' GB':(b/1e6).toFixed(1)+' MB'
 const name=r=>r?.data?.Name||r?.data?.Title||'Untitled'
 const records=(kind,scope=detail?.records||[])=>scope.filter(r=>r.kind===kind&&r.data.Archived!=='true')
 const artistLink=(aid,tab='overview')=>'#artist/'+aid+'/'+tab
 const artistAsset=(id)=>detail?.assets.find(a=>a.id===id)
 let directory=null,detail=null,route=null,currentShot=null,readySelection=new Set(),editSelection=new Set(),filter='All stages',movementScene='all',productionScene='all',currentPlanId=null,motionModel='h3-max'
 let view='frame',stage=null,raf=0,dirty=false,working=false,loadSerial=0,toastTimer
 const roomOptions=rooms.map((r,i)=>[i,r[0]]),angleOptions=angles.map((x,i)=>[i,x]),moveOptions=moves.map((x,i)=>[i,x])
 const tabs=[['overview','Overview'],['creator','Artist Creator'],['music','Music Studio'],['movement','Movement Studio'],['production','Production'],['publishing','Schedule & Publishing'],['business','Licensing & Revenue']]
 const hasArtistStudios=()=>directory.hosted
 const approvedMixes=()=>hasArtistStudios()?musicState(detail.artist.data).approved:[]
 const rehearsalMixes=()=>approvedMixes().filter(mix=>artistAsset(mix.assetId)?.backup_state==='BackedUp'&&imgUrl(mix.assetId))
 let closeMusicStudio
 let rehearsalMixId=null
 function rehearsalMix(mixes=rehearsalMixes()){
   if(rehearsalMixId==='')return null
   const selected=rehearsalMixId??detail.artist.data.RehearsalAudio
   return mixes.find(mix=>mix.assetId===selected)||mixes[0]||null
 }
 let creatorRoom=chicagoRoom
 const outfitFor=room=>directory.hosted?sceneWardrobe(detail.artist.data,room):null
 const shotWardrobeKey=s=>directory.hosted&&rehearsalSubject(s.direction)==='dj'?wardrobeFrameKey(detail.artist.data,direction(s).room,s.frame_asset_id):null
 const wardrobeReview=s=>rehearsalSubject(s.direction)==='dj'&&outfitFor(direction(s).room)&&s.direction.wardrobeFrame!==shotWardrobeKey(s)
 const shotRow=()=>detail?.shots.find(s=>s.shot_no===currentShot)
 const artistId=()=>Number(route?.aid)
 const motionRate=()=>motionModel==='veo-3.1-fast'?80:128
 const motionEnabled=()=>directory.fal&&['h3-max','veo-3.1-fast'].includes(motionModel)
 const currentPlan=()=>records('Releases').find(r=>r.id===currentPlanId&&r.data.Status==='Draft')
 const planJobs=id=>detail?.jobs.filter(j=>j.action==='Export'&&Number(j.details?.release_id)===Number(id))||[]
 const planActive=id=>planJobs(id).some(j=>['Queued','Submitting','Rendering','Downloading','Storage required'].includes(j.state))
 const takeVersions=id=>detail?.take_versions?.filter(t=>t.shot_no===id)||[]
 const approvedTake=s=>directory.hosted?takeVersions(s?.shot_no).find(t=>t.status==='Approved'):s?.state==='Approved'?{asset_id:s.video_asset_id,frame_asset_id:s.frame_asset_id,direction:s.direction,prompt:s.prompt}:null
 const approvedShot=id=>artistAsset(approvedTake(detail?.shots.find(s=>s.shot_no===id))?.asset_id)?.backup_state==='BackedUp'
 const productionTake=s=>approvedTake(s)||{asset_id:s.video_asset_id,frame_asset_id:s.frame_asset_id,direction:s.direction,prompt:s.prompt}
 const productionDirection=s=>direction({...s,direction:productionTake(s).direction})
 const sceneOptions=[['all','All scenes'],...roomOptions]
 const sceneFramePending=id=>detail?.jobs.some(j=>j.shot_no===id&&j.action==='Scene frame'&&['Queued','Submitting','Rendering','Downloading','Storage required'].includes(j.state))
 const readyToRender=s=>s?.state==='Ready'&&!sceneFramePending(s.shot_no)&&!wardrobeReview(s)
 const api=transport.api|| (async(path,body)=>{
   const init=body===undefined?{}:{method:'POST',headers:{'X-Studio':'owner'},body:body instanceof FormData?body:JSON.stringify(body)}
   if(body!==undefined&&!(body instanceof FormData))init.headers['Content-Type']='application/json'
   const res=await fetch('/api/workspace'+path,init)
   if(res.status===401){location.href='/admin/';throw Error('Sign in again.')}
   const json=await res.json().catch(()=>({}))
   if(!res.ok)throw Error(json.error||'The workspace request could not be completed. Please refresh and try again.')
   return json
 })
 function notify(text,error=false){
   const t=$('toast');t.textContent=text;t.classList.toggle('error',error);t.hidden=false
   clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.hidden=true,6000)
 }
 async function act(task,message='Saved to Supabase'){
   if(working)return
   working=true
   try{const result=await task();dirty=false;await load(false);notify(typeof message==='function'?message(result):message)}
   catch(err){notify(err.message,true)}
   finally{working=false}
 }
 function modalForm(title,body,submit,handler){
   $('modalTitle').textContent=title;$('modalBody').innerHTML=body;$('modalMessage').textContent='';$('modalSubmit').textContent=submit;$('modalSubmit').disabled=false
   $('modalForm').onsubmit=async event=>{
     event.preventDefault();const btn=$('modalSubmit');btn.disabled=true;$('modalMessage').textContent='Saving…'
     try{const result=await handler(new FormData(event.currentTarget));modal.close();dirty=false;await load(false);notify(result||'Saved to Supabase')}
     catch(err){$('modalMessage').textContent=err.message;btn.disabled=false}
   }
   modal.showModal()
 }
 $('closeModal').onclick=()=>modal.close()
 modal.addEventListener('click',event=>{const el=event.target.closest('[data-action^="download:"]');if(el&&transport.download)transport.download(el.dataset.action.split(':')[1]).catch(err=>notify(err.message,true))})
 $('signOut').onclick=transport.signOut|| (async()=>{await fetch('/api/logout',{method:'POST',headers:{'X-Studio':'owner'}});location.replace('/admin/')})
 $('refresh').onclick=()=>{if(route?.tab==='music'&&working)return notify('Wait for the current music task to finish before refreshing.',true);if(!dirty||confirm('Discard unsaved studio changes?')){dirty=false;load(true)}}
 function parseRoute(){
   const p=location.hash.slice(1).split('/')
   return p[0]==='artist'&&Number(p[1])>0?{page:'artist',aid:Number(p[1]),tab:tabs.some(t=>t[0]===p[2])?p[2]:'overview'}:{page:['calendar','business','settings'].includes(p[0])?p[0]:'artists'}
 }
 function stopStage(){cancelAnimationFrame(raf);stage?.dispose?.();stage=null;$('rehearsalAudio')?.pause()}
 function portrait(r,assets=directory?.assets||[]){
   return assets.find(a=>a.id===r.data.PortraitAsset)||assets.find(a=>a.artist_id===r.id&&a.media_role==='Reference')
 }
 function updateStorage(){
   $('cloudStatus').textContent='Supabase connected';$('storageText').textContent=size(directory.bytes)+' / 1 GB'
   $('storageFill').style.width=Math.min(100,100*directory.bytes/directory.limit)+'%'
 }
 async function load(full=true){
   const serial=++loadSerial, next=parseRoute(),changed=route?.aid!==next.aid
   try{
     const [d,w]=await Promise.all([api(''),next.page==='artist'?api('/'+next.aid):Promise.resolve(null)])
     if(serial!==loadSerial)return
     directory=d;detail=w;route=next;updateStorage()
     if(changed){currentShot=null;view='frame';readySelection.clear();editSelection.clear();filter='All stages';movementScene='all';productionScene='all';currentPlanId=null;motionModel='h3-max';rehearsalMixId=null;creatorRoom=chicagoRoom}
     if(currentPlanId&&!currentPlan()){currentPlanId=null;editSelection.clear()}
     if(detail&&!detail.shots.some(s=>s.shot_no===currentShot))currentShot=detail.shots[0]?.shot_no??null
     for(const id of readySelection)if(!readyToRender(detail?.shots.find(s=>s.shot_no===id)))readySelection.delete(id)
     for(const id of editSelection)if(!detail?.shots.some(s=>s.shot_no===id))editSelection.delete(id)
     paint()
   }catch(err){if(serial===loadSerial){$('cloudStatus').textContent='Connection interrupted';screen.innerHTML=empty(err.message);notify(err.message,true)}}
 }
 function title(label,heading,desc,extra=''){return '<div class="page-title"><div><small class="overline">'+e(label)+'</small><h1>'+e(heading)+'</h1><p>'+e(desc)+'</p></div>'+extra+'</div>'}
 function directoryView(){
   const artists=records('Artists',directory.records)
   return title('Night Dial / Resident roster','Artists','Choose a resident to enter their dedicated studio.',button('+ New artist','new-artist','primary'))+
      '<div class="artist-grid">'+artists.map(r=>{
         const pic=portrait(r),shots=directory.shots.filter(s=>s.artist_id===r.id),approved=shots.filter(s=>s.has_approved??s.state==='Approved').length
         const initials=name(r).split(' ').map(x=>x[0]).join('').slice(0,2)
         return '<a class="artist-card" style="--artist-ink:'+ink(r.id)+'" href="'+artistLink(r.id)+'"><div class="artist-art '+(pic?'has-portrait':'record-sleeve')+'">'+(pic?image(pic.id,'',name(r)):('<span class="record-label"><span class="monogram">'+e(initials)+'</span></span>'))+'</div><div class="artist-meta"><h2>'+e(name(r))+'</h2><p>'+e(r.data.Genre)+' · '+e(r.data.Show||'New resident')+'</p><div class="card-line"><span>'+approved+' / '+shots.length+' approved takes</span><span>Open studio ↗</span></div></div></a>'
      }).join('')+'</div>'
 }
 function workspaceHeader(){
   const a=detail.artist,p=portrait(a,detail.assets),data=a.data
   return '<div class="hero" style="--artist-ink:'+ink(a.id)+'">'+(p?image(p.id):'<div class="studio-record" aria-hidden="true"><span></span></div>')+'<div class="hero-content"><small class="overline">Resident artist</small><h1>'+e(name(a))+'</h1><p>'+e(data.Genre)+' · '+e(data.Show||'Artist workspace')+'</p>'+button('Edit profile','edit-artist','small')+'</div></div><nav class="tabs" aria-label="Artist workspace">'+tabs.filter(([key])=>!['creator','music'].includes(key)||hasArtistStudios()).map(([k,label])=>'<a '+(route.tab===k?'class="active" aria-current="page" ':'')+'href="'+artistLink(a.id,k)+'">'+label+'</a>').join('')+'</nav>'
 }
 function creatorImage(field,solFilename){
   const id=detail.artist.data[field]
   return detail.assets.find(a=>a.backup_state==='BackedUp'&&imgUrl(a.id)&&
     (id?a.id===id:artistId()===1&&a.filename===solFilename))
 }
 const characterSheet=()=>creatorImage('CharacterSheetAsset','sol-vale-character-sheet.png')
 function creator(){
   const sheet=characterSheet(),board=creatorImage('WardrobeBoardAsset','sol-vale-chicago-wardrobe.png')
   const original=portrait(detail.artist,detail.assets),approved=outfitFor(creatorRoom)
   const reference=sheet||original,artistName=name(detail.artist)
   const signature=artistId()===1&&!detail.artist.data.CharacterSheetAsset?'<div class="creator-signature"><span>Natural curls</span><span>Ivory headphones</span><span>Gold hoops</span><span>Burnt-orange jacket</span></div>':''
   return '<section class="panel creator-sheet" aria-labelledby="sheet-heading"><div class="creator-heading"><div><h2 id="sheet-heading">Character sheet</h2><p>'+e(artistName)+'’s base look</p></div><div class="actions">'+(reference?button('View full image','play:'+reference.id,'small'):'')+button(original?'Change portrait':'Add portrait','creator-image:portrait','small')+button(sheet?'Change sheet':'Add character sheet','creator-image:sheet','small')+'</div></div>'+
     (reference?image(reference.id,'creator-model-sheet',artistName+(sheet?' character sheet':' reference portrait')):empty('Add a portrait or character sheet to define this artist’s look.'))+signature+'</section>'+
     '<form id="wardrobeForm" class="panel creator-wardrobe"><fieldset><legend>Scene wardrobe</legend><div class="creator-heading">'+group('Scene',select('wardrobe_room',roomOptions,creatorRoom))+button(board?'Change fitting board':'Add fitting board','creator-image:board','small')+'</div><p id="wardrobeStatus">'+(approved?'Approved · '+e(approved.name):'Choose an outfit for this scene.')+'</p><div class="wardrobe-grid">'+
     outfits.map((item,index)=>'<label class="wardrobe-option"><span class="wardrobe-photo wardrobe-photo-'+index+'">'+(board?image(board.id,'',''):'')+'</span><span class="wardrobe-choice"><input type="radio" name="outfit" value="'+item.id+'" required '+(approved?.id===item.id?'checked':'')+'/><span><strong>'+e(item.name)+'</strong><span class="wardrobe-description">'+e(item.description)+'</span></span></span></label>').join('')+
     '</div></fieldset><div class="actions"><button type="submit" class="primary" disabled>Approve outfit</button>'+aHref('Open Music Studio',artistLink(artistId(),'music'),'button')+'</div></form>'
 }
 function stat(label,big,sub){return '<div class="stat"><small>'+e(label)+'</small><strong>'+e(big)+'</strong><p>'+e(sub)+'</p></div>'}
 function overview(){
   const approved=detail.shots.filter(s=>approvedShot(s.shot_no)).length
   const backup=detail.assets.filter(a=>a.backup_state==='BackedUp').length
   return '<div class="stat-grid">'+stat('Movement library',approved+' / '+detail.shots.length,'Approved takes')+stat('Release catalog',records('Releases').length,'Sets and promos')+stat('Private backups',backup+' / '+detail.assets.length,'Verified cloud assets')+'</div><div class="two"><div class="panel"><h2>Movement Studio</h2><p>Build the visual performance. Rehearse a motion, direct the camera, render and approve each take.</p><div class="actions" style="margin-top:16px">'+aHref('Open movement library',artistLink(artistId(),'movement'),'button primary')+'</div></div><div class="panel"><h2>Production</h2><p>Listen, assemble approved takes into full sets, create promos and prepare release assets.</p><div class="actions" style="margin-top:16px">'+aHref('Open production',artistLink(artistId(),'production'))+'</div></div></div><div class="section-title"><h2>Release catalog</h2>'+aHref('View all',artistLink(artistId(),'production'),'button small')+'</div>'+releaseCards(records('Releases').slice(0,4))+'<div class="section-title"><h2>Recent jobs</h2></div>'+jobsList(detail.jobs.slice(0,5))
 }
 function direction(s){
   const d=s.direction||{},oldRoom=rooms.findIndex(r=>r[0].toLowerCase()===String(d.location).toLowerCase())
   return {...d,room:Number.isInteger(d.room)?d.room:oldRoom>=0?oldRoom:artistId()===1?Math.min(11,Math.floor((s.shot_no-1)/3)):0,angle:d.angle??0,move:d.move??5,bpm:d.bpm??120}
 }
 function sceneFrameRows(room,angle){
   const s=shotRow(),retired=new Set([...inactiveFrameIds(detail.shots),...retiredFrameIds(s?.direction||{})])
   const subject=rehearsalSubject(s?.direction||{}),otherSubjects=new Set(detail.shots.filter(shot=>rehearsalSubject(shot.direction)!==subject).map(shot=>shot.frame_asset_id))
   const rows=(detail.scene_frames||[]).filter(r=>r.room===Number(room)&&!retired.has(r.asset_id)&&artistAsset(r.asset_id)?.backup_state==='BackedUp'&&(r.asset_id===s?.frame_asset_id||!otherSubjects.has(r.asset_id)))
   return rows.sort((a,b)=>Number(b.angle===Number(angle)&&b.approved)-Number(a.angle===Number(angle)&&a.approved)||Number(b.approved)-Number(a.approved)||Number(b.angle===Number(angle))-Number(a.angle===Number(angle)))
 }
 function sceneFrameOptions(room,angle){
   const seen=new Set();return [['','No scene frame selected'],...sceneFrameRows(room,angle).filter(r=>{if(seen.has(r.asset_id))return false;seen.add(r.asset_id);return true}).map(r=>[r.asset_id,artistAsset(r.asset_id).filename+' · '+angles[r.angle]+(r.approved?' · approved':' · review')])]
 }
 function sceneFrameInfo(room,angle,id,subject=rehearsalSubject(shotRow().direction)){
   const rows=sceneFrameRows(room,angle),match=rows.find(r=>r.asset_id===id),profile=detail.scene_profiles?.find(r=>r.room===Number(room))
   const outfit=subject==='dj'?outfitFor(Number(room)):null,key=wardrobeFrameKey(detail.artist.data,Number(room),id)
   const verified=!outfit||key&&shotRow().direction.wardrobeFrame===key
   return '<div class="scene-frame-info">'+(match?image(id,'','Scene opening frame'):'<div class="scene-frame-placeholder">No matching frame selected</div>')+'<div><strong>'+e(rooms[room][0])+'</strong><p>'+e(match?(match.angle===Number(angle)?'Matching camera':'Same-scene reference · different camera')+' · '+(match.approved&&verified?'approved frame':'awaiting frame review'):'Choose, generate, or upload a scene frame.')+'</p>'+(outfit?'<p><strong>Wardrobe</strong> · '+e(outfit.name)+'</p>':'')+(profile?.look?'<p>'+e(profile.look)+'</p>':'')+'</div></div>'
 }
 function sceneFrameControls(s,d,editable){
   const rows=sceneFrameRows(d.room,d.angle),selected=rows.some(r=>r.asset_id===s.frame_asset_id)?s.frame_asset_id:''
   const pending=sceneFramePending(s.shot_no)
   return '<fieldset class="scene-continuity" '+(editable?'':'disabled')+'><legend>Scene continuity</legend>'+(pending?'<p role="status">Opening frame requested. It will appear here when the backup finishes.</p>':'')+'<div id="sceneFramePicker">'+group('Scene opening frame',select('scene_frame_id',sceneFrameOptions(d.room,d.angle),selected))+'</div><div id="sceneFrameInfo">'+sceneFrameInfo(d.room,d.angle,selected)+'</div><div class="actions">'+button('Edit scene look','scene-profile','small')+button(pending?'Frame request in progress':rehearsalSubject(d)==='dj'&&outfitFor(d.room)?'Generate frame with outfit':'Generate scene frame','scene-generate','small',directory.openai&&!pending?'':'disabled')+'</div></fieldset>'
 }
 function refreshSceneFrame(chooseBest=false){
   const form=$('directionForm');if(!form?.elements.scene_frame_id)return
   const room=Number(form.elements.room.value),angle=Number(form.elements.angle.value),rows=sceneFrameRows(room,angle),previous=form.elements.scene_frame_id.value
   const id=chooseBest?rows[0]?.asset_id||'':rows.some(r=>r.asset_id===previous)?previous:''
   $('sceneFramePicker').innerHTML=group('Scene opening frame',select('scene_frame_id',sceneFrameOptions(room,angle),id));$('sceneFrameInfo').innerHTML=sceneFrameInfo(room,angle,id,form.elements.subject?.value)
   const preview=$('preview');preview.querySelector('img')?.remove();preview.querySelector('.placeholder')?.remove()
   const element=document.createElement(id?'img':'div');if(id){element.src=imgUrl(id);element.alt='Opening frame'}else{element.className='placeholder';element.textContent='Choose or generate a matching scene frame'}
   element.hidden=view!=='frame';preview.prepend(element);if(view==='frame')$('previewLabel').textContent='Scene frame · unsaved direction'
   const controls=document.querySelector('.preview-controls');let download=controls?.querySelector('button[data-action^="download:"]')
   if(transport.download&&id&&!download){download=document.createElement('button');download.type='button';download.className='small';download.textContent='Save image';controls?.append(download)}
   if(download){download.hidden=!id;download.dataset.action='download:'+id}
 }
 function takePanel(s){
   if(!directory.hosted)return ''
   const versions=takeVersions(s.shot_no),approved=approvedTake(s),available=['Draft','Ready','Review','Approved'].includes(s.state)
   return '<div class="section-title"><div><h2>Take versions</h2><p>'+(approved?'The approved take remains available for production while you revise this shot.':'Review each performance before approving it for production.')+'</p></div></div>'+(versions.length?'<div class="panel list">'+versions.map((t,i)=>{
     const media=artistAsset(t.asset_id),d=direction({...s,direction:t.direction}),deleting=t.status==='Deleting',current=t.asset_id===s.video_asset_id
     const actions=(deleting?'':button('Play','play:'+t.asset_id,'small')+(transport.download?button('Download','download:'+t.asset_id,'small'):'')+(versions.length>1?button('Compare','compare-take:'+t.asset_id,'small'):'')+(t.status!=='Approved'?button('Use take','choose-take:'+t.asset_id,'small primary',available?'':'disabled'):'')+(t.status!=='Rejected'?button('Reject','reject-take:'+t.asset_id,'small',available?'':'disabled'):''))+(deleting||['Rejected','Superseded'].includes(t.status)&&!current?button(deleting?'Retry deletion':'Delete take','delete-take:'+t.asset_id,'small'):'')
     return '<div class="list-row"><div><strong>Take '+(versions.length-i)+'</strong> '+status(t.status)+'<p>'+e(d.location)+' · '+e(angles[d.angle])+' · '+size(media?.bytes||0)+'</p></div><div class="actions">'+actions+'</div></div>'
   }).join('')+'</div>':empty('Generated and imported takes will appear here for review.'))
 }
 function directionForm(d,disabled=false){
   const subject=rehearsalSubject(d)
   const camera=subject==='crowd'?[[d.angle,'Elevated wide']]:subject==='record'?[[d.angle,'Record close-up']]:angleOptions
   return '<fieldset style="border:0;margin:0;padding:0" '+(disabled?'disabled':'')+'>'+field('Shot label','label',d.label||'New movement','text',true)+
       '<div class="form-grid">'+group('Rehearsal setting',select('room',roomOptions,d.room))+(directory.hosted?group('Shot subject',select('subject',rehearsalSubjects,subject)):'')+group('Camera',select('angle',camera,d.angle))+(subject==='dj'?group('Motion',select('move',moveOptions,d.move)):'<input name="move" type="hidden" value="'+e(d.move)+'"/>')+field('BPM','bpm',d.bpm,'number')+'</div>'+
       (directory.hosted?'<input name="location" type="hidden" value="'+e(d.location)+'"/>':field('Scene / location in render prompt','location',d.location))+field('Performance notes','action',d.action,'notes')+field('Additional visual instructions','extra',d.extra,'notes')+'</fieldset>'
 }
 function rehearsalControls(){
   const mixes=rehearsalMixes()
   if(!mixes.length)return ''
   return '<div id="rehearsalSound" class="rehearsal-sound" hidden><div class="actions">'+group('Rehearsal soundtrack',select('rehearsal_mix',[
     ['', 'Silent rehearsal'],...mixes.map(mix=>[mix.assetId,`${mix.recipe.title} · ${mix.recipe.bpm} BPM`])],rehearsalMix(mixes)?.assetId||''))+
     '<button type="button" class="small" data-action="match-rehearsal-bpm" id="rehearsalMatch" hidden>Match shot BPM</button></div><audio id="rehearsalAudio" aria-label="Rehearsal soundtrack player" controls preload="none"></audio></div>'
 }
 function fillSceneControl(){
   if(!directory.hosted||movementScene==='all')return ''
   const room=Number(movementScene),count=detail.shots.filter(s=>direction(s).room===room).length
   return badge(count+' shots')+(count<12?button('Add '+(12-count)+' drafts','fill-scene','small'):'')
 }
 function movement(){
   const s=shotRow()
   if(!s)return '<div class="panel"><h2>Movement library</h2><div class="actions" style="margin-top:15px">'+(directory.hosted?group('Scene',select('movement_scene',sceneOptions,movementScene))+fillSceneControl():'')+button('+ New shot','new-shot','primary')+button('Upload reference','upload-reference')+'</div></div>'
   const d=direction(s),a=artistAsset(s.frame_asset_id),video=artistAsset(s.video_asset_id||approvedTake(s)?.asset_id),editable=['Draft','Ready'].includes(s.state)
   const subject=rehearsalSubject(d),review=editable&&wardrobeReview(s),outfit=subject==='dj'?outfitFor(d.room):null
   const summary=subject==='dj'?[angles[d.angle],moves[d.move]]:subject==='crowd'?['Elevated wide','Crowd cutaway']:[rehearsalSubjects.find(([id])=>id===subject)[1]+' cutaway']
   let controls=button('Opening frame','view-frame','small')+button('3D rehearsal','view-3d','small')+button('Play take','view-video','small',video?'':'disabled')
   const primary=s.state==='Draft'||review?button('Approve frame','ready','primary',a?.backup_state==='BackedUp'&&!sceneFramePending(s.shot_no)?'':'disabled'):
      s.state==='Ready'&&['h3-max','veo-3.1-fast'].includes(motionModel)?button('Generate · $'+(motionRate()/100).toFixed(2),'generate-one','primary',motionEnabled()&&readyToRender(s)?'':'disabled'):
      s.state==='Review'?button('Approve take','approve','primary',video?.backup_state==='BackedUp'?'':'disabled'):''
   const stateActions=primary+(editable?'<details><summary>Change opening frame</summary><div class="actions">'+button('Choose frame','choose-frame','small')+button('Upload frame','upload-frame','small')+'</div></details>':'')+
       (['Draft','Ready','Check provider'].includes(s.state)?button('Import MP4','import','small'):'')+
       (['Review','Approved'].includes(s.state)?button(directory.hosted?'Start revision':'New draft','revise','small'):'')+(directory.hosted?button('Duplicate to scene','duplicate-shot','small'):'')+
       (s.state==='Queued'?button('Cancel queued','cancel','small'):'')+
       (s.state==='Check provider'?button('Check request','check','small',s.submitted?'':'disabled')+button('Resolve issue','clear','small'):'')
   return '<div class="section-title"><div><h2>Movement library</h2><p>'+detail.shots.length+' shots · '+detail.shots.filter(s=>approvedShot(s.shot_no)).length+' approved takes · '+detail.shots.filter(s=>s.state==='Ready').length+' ready opening frames</p></div>'+button('+ New shot','new-shot','primary')+'</div><div class="shot-editor"><div class="panel"><div class="preview" id="preview">'+(a?image(a.id,'','Opening frame'): '<div class="placeholder">Choose or upload an opening frame</div>')+
       (video?'<video id="takeVideo" controls playsinline loop hidden preload="metadata" src="'+imgUrl(video.id)+'"></video>':'')+'<canvas id="rehearsalCanvas" hidden></canvas><span class="preview-label" id="previewLabel">Opening frame</span></div><div class="actions preview-controls">'+controls+(a?(transport.download?button('Save image','download:'+a.id,'small'):aHref('Save image',imgUrl(a.id)+'?download=1','button small')):'')+'</div>'+rehearsalControls()+
       '<div class="shot-caption"><div class="row"><h3>Shot '+String(s.shot_no).padStart(2,'0')+' · '+e(d.label)+'</h3>'+status(review?'Wardrobe review':s.state)+'</div><p>'+e([d.location,...summary].join(' · '))+'</p>'+(outfit?'<p>'+e(outfit.name)+(review?' · Review the outfit in the opening frame before rendering.':'')+'</p>':'')+ (video?'<p>Take backup '+status(video.backup_state)+(video.backup_state!=='BackedUp'?button('Retry backup','retry:'+video.id,'small'):'')+'</p>':'')+'<p>'+e(s.issue||'')+'</p><div class="actions" style="margin-top:12px">'+stateActions+'</div></div></div>'+
       '<div class="panel"><div class="row"><h2>Direct the performance</h2>'+status(editable?'Editable':s.state)+'</div>'+(directory.hosted?group('Motion model / workflow',select('motion_model',[['h3-max','fal · H3 Max · $1.28 / take'],['veo-3.1-fast','fal · Veo 3.1 Fast · $0.80 / take'],['astra','GPT-6.3 Astra · direction + 3D rehearsal'],['manual','External generation / import MP4']],motionModel)):'')+'<form id="directionForm">'+directionForm(d,!editable)+(directory.hosted?sceneFrameControls(s,d,editable):'')+'<div class="actions">'+button('Save direction','save-direction','primary',editable?'':'disabled')+(directory.hosted&&motionModel==='astra'?button('Ask Astra','astra-direct','small',editable?'':'disabled'):'')+button('Copy render prompt','copy-prompt','small')+'</div></form><details style="margin-top:12px"><summary>Actual generation prompt</summary><div class="prompt-box" id="promptText">'+e(s.prompt)+'</div></details><p class="storage-notice">The opening frame is the visual reference for the rendered take.</p>'+
       (motionModel==='astra'?'<p class="message">Astra drafts choreography and camera instructions using your connected OpenAI API. You can enter direction manually and use the 3D rehearsal for free. Realistic video takes require a video renderer.</p>':motionModel==='manual'?'<p class="message">Save the frame and copy the prompt for your chosen video generator, then import the eight-second MP4. Use Astra for prompt development and shot direction.</p>':!directory.fal?'<p class="message">'+e(directory.falStatus==='API key rejected'?'fal rejected the saved API key.':directory.falStatus==='Connection check unavailable'?'fal connection could not be verified.':'Connect fal to start paid renders.')+' '+aHref('Settings','#settings','button small')+'</p>':'')+'</div></div>'+takePanel(s)+
       '<div class="section-title"><div><h2>Select shots</h2><p id="batchCount">'+readySelection.size+' ready selected'+(['manual','astra'].includes(motionModel)?' · rehearsal / import':' · $'+(readySelection.size*motionRate()/100).toFixed(2))+'</p></div><div class="filters">'+(directory.hosted?group('Scene',select('movement_scene',sceneOptions,movementScene))+fillSceneControl():'')+select('filter',['All stages','Draft','Ready','Queued','Rendering','Review','Approved','Check provider'],filter)+button('Select ready','select-ready')+button('Generate selected','generate-batch','primary',readySelection.size&&motionEnabled()?'':'disabled')+'</div></div><div class="shot-grid">'+detail.shots.filter(x=>(filter==='All stages'||x.state===filter||filter==='Approved'&&approvedShot(x.shot_no))&&(movementScene==='all'||direction(x).room===Number(movementScene))).map(x=>'<article class="shot '+(x.shot_no===currentShot?'selected':'')+'"><button class="tile" type="button" data-action="shot:'+x.shot_no+'"><div class="thumb">'+(x.frame_asset_id?image(x.frame_asset_id):'No frame')+'</div><b>'+String(x.shot_no).padStart(2,'0')+' · '+e(x.direction.label)+'</b><small>'+e(x.direction.location||'')+'</small></button><label><input type="checkbox" data-ready="'+x.shot_no+'" '+(readySelection.has(x.shot_no)?'checked':'')+' '+(readyToRender(x)?'':'disabled')+'/> '+status(x.state==='Ready'&&wardrobeReview(x)?'Wardrobe review':x.state)+'</label></article>').join('')+'</div>'+(directory.hosted?'<div class="section-title"><h2>Render queue</h2></div>'+jobsList(detail.jobs.filter(j=>j.action==='Movement'||j.action==='Scene frame'&&!retiredFrameIds(detail.shots.find(s=>s.shot_no===j.shot_no)?.direction||{}).includes(j.result_asset_id))):'')
 }
 function releaseCards(rows){
   return rows.length?'<div class="release-grid">'+rows.map(r=>{
     const d=r.data,links=detail.release_assets.filter(l=>l.release_id===r.id),a=artistAsset(links.find(l=>l.purpose==='video')?.asset_id),art=links.find(l=>l.purpose==='artwork')?.asset_id||portrait(detail.artist,detail.assets)?.id
     const duration=Number(d.Seconds),vertical=d.Orientation==='Vertical'
     const publicFormat=d.Format==='Promo'?((duration===16&&vertical)||(duration===120&&!vertical)):duration===3600&&!vertical
     const youtube=/^[A-Za-z0-9_-]{11}$/.test(d.YouTubeId||''),published=d.WebsitePublished==='true'
     const readyToPublish=publicFormat&&(youtube||(a?.backup_state==='BackedUp'&&!a.archived))
     const canPublish=readyToPublish&&d.Status==='Approved'&&d.Evidence?.trim()
     const publishHint=directory.hosted&&!published&&readyToPublish&&!canPublish?'<p>In Edit, approve the release and document its rights. Then select Publish to website.</p>':''
     const publication=directory.hosted?(published?button('Unpublish','website-unpublish:'+r.id,'small'):canPublish?button('Publish to website','website-publish:'+r.id,'small primary'):''):''
     const master=planJobs(r.id).find(j=>j.state==='Done'&&j.details.provider_output&&Number(d.Seconds)===3600)
     const canRemove=directory.hosted&&!planActive(r.id)&&(a||youtube||master||planJobs(r.id).some(j=>j.details.provider_output))
     const workflow=directory.hosted?((d.Status==='Draft'&&d.PlanShots!==undefined?button('Open plan','open-plan:'+r.id,'small'):'')+button(youtube?'Edit YouTube link':'YouTube link','youtube:'+r.id,'small')+(youtube?'<a class="button small" href="https://www.youtube.com/watch?v='+e(d.YouTubeId)+'" target="_blank" rel="noopener noreferrer">Watch on YouTube ↗</a>':'')+button('Launch copy','launch-copy:'+r.id,'small')+(canRemove?button('Delete video','delete-release-video:'+r.id,'small'):'')):''
     const download=a&&transport.download&&a.backup_state==='BackedUp'?button('Download','download:'+a.id,'small'):''
     const masterLink=master?'<a class="button small primary" href="'+e(master.details.provider_output)+'" target="_blank" rel="noopener noreferrer">Download premiere master ↗</a>':''
     return '<article class="release-card"><div class="thumb">'+(art?image(art):'Session')+'</div><div class="content">'+status(d.Status||'Review')+(published?status('On website'):'')+(youtube?status('YouTube linked'):'')+'<h3>'+e(d.Title)+'</h3><p>'+e(d.Format)+' · '+String(Math.floor(Number(d.Seconds||0)/60)).padStart(2,'0')+':'+String(Number(d.Seconds||0)%60).padStart(2,'0')+'</p><div class="actions">'+(a?button('Play','play:'+a.id,'small'):'')+download+masterLink+button('Edit','record:Releases:'+r.id,'small')+workflow+publication+'</div>'+publishHint+(a?'<p style="margin-top:8px">Backup '+status(a.backup_state)+'</p>':master?'<p>Download while the provider link is valid, then upload to YouTube.</p>':'')+'</div></article>'
   }).join('')+'</div>':empty('No releases yet. Assemble a set or create a release from your media.')
 }
 function jobsList(rows){
   return rows.length?'<div class="panel list">'+rows.map(j=>'<div class="list-row"><div><strong>'+e(j.action)+(j.shot_no?' · Shot '+j.shot_no:'')+'</strong><p>'+e(j.result_message||j.details?.title||j.due_at&&new Date(j.due_at).toLocaleString()||'')+'</p></div><div class="actions">'+status(j.state)+(j.result_asset_id?button('Open asset','play:'+j.result_asset_id,'small'):'')+(directory.hosted&&j.state==='Storage required'?button('Retry backup','retry-job:'+j.id,'small'):'')+(directory.hosted&&j.details?.provider_output?aHref('Provider output',j.details.provider_output,'button small'):'')+(j.action!=='Movement'&&['Queued','Awaiting encoder'].includes(j.state)?button('Cancel','cancel-job:'+j.id,'small'):'')+'</div></div>').join('')+'</div>':empty('No jobs in this workspace.')
 }
 function assetRows(rows){
   return rows.length?'<div class="panel asset-list">'+rows.map(a=>{
     const links=detail.release_assets.filter(l=>l.asset_id===a.id),linked=links.length>0,removable=directory.hosted&&a.mime==='video/mp4'&&['Set','Promo','Source'].includes(a.media_role)
     const release=links.length===1&&links[0].purpose==='video'?records('Releases').find(r=>r.id===links[0].release_id):null
     const remove=removable&&(!linked||release&&!planActive(release.id))?button(a.deletion_pending?'Retry deletion':'Delete video',release?'delete-release-video:'+release.id:'delete-video-asset:'+a.id,'small'):''
     return '<div class="list-row"><div><strong>'+e(a.filename)+'</strong><p>'+e(a.media_role)+' · '+size(a.bytes)+(linked?' · linked release':'')+'</p></div><div class="actions">'+status(a.backup_state)+(a.deletion_pending?'':button('Open','play:'+a.id,'small')+(transport.download?button('Download','download:'+a.id,'small'):aHref('↓',imgUrl(a.id)+'?download=1','button small'))+(a.backup_state!=='BackedUp'?button('Retry','retry:'+a.id,'small'):''))+remove+'</div></div>'
   }).join('')+'</div>':empty('Add media to this artist.')
 }
 function productionCard(s,locked){
   const t=productionTake(s),d=productionDirection(s),approved=approvedShot(s.shot_no)
   return '<article class="shot" data-production-room="'+d.room+'" '+(productionScene!=='all'&&Number(productionScene)!==d.room?'hidden':'')+'><div class="thumb">'+image(t.frame_asset_id)+'</div><label><input type="checkbox" data-edit="'+s.shot_no+'" '+(editSelection.has(s.shot_no)?'checked':'')+' '+(locked?'disabled':'')+'/> '+e(d.label)+'</label><small class="shot-scene">'+e(d.location||rooms[d.room][0])+'</small><div class="actions" style="padding:0 10px 10px">'+status(approved?'Approved':s.state)+(t.asset_id?button('Play','play:'+t.asset_id,'small'):'')+'</div></article>'
 }
 function production(){
   const approved=detail.shots.filter(s=>approvedShot(s.shot_no)),choices=directory.hosted?detail.shots:approved,plan=currentPlan(),locked=plan&&planActive(plan.id)
   const audios=detail.assets.filter(a=>a.mime.startsWith('audio/')&&a.media_role==='Music')
   const mixes=approvedMixes().filter(mix=>artistAsset(mix.assetId)?.backup_state==='BackedUp')
   const media=detail.assets.filter(a=>['Reference','Music','Voice','Set','Promo','Movement clip','Source'].includes(a.media_role)&&
     (!hasArtistStudios()||a.media_role!=='Source'||!a.mime.startsWith('audio/')||mixes.some(mix=>mix.assetId===a.id)))
   const plans=records('Releases').filter(r=>r.data.Status==='Draft'&&r.data.PlanShots!==undefined)
   const lastTrain=audios.find(a=>a.filename==='Last-Train-60min.mp3')
   const latest=mixes[0]
   const formValues=plan?.data||{},defaultAudio=latest?.assetId||lastTrain?.id||audios.find(a=>a.filename==='after-hours.mp3')?.id||audios[0]?.id||''
   const audioOptions=[...mixes.map(mix=>[mix.assetId,`${mix.recipe.title} · ${mix.recipe.bpm} BPM · 1 hour`]),...audios.map(a=>[a.id,a===lastTrain?'Last Train · 1-hour session mix':a.filename])]
   const planPicker=directory.hosted?group('Saved production plan',select('plan_id',[['','New plan'],...plans.map(r=>[r.id,r.data.Title+' · '+r.data.Seconds+'s'])],currentPlanId||'')):''
   return '<div class="section-title"><div><h2>Create a release</h2><p>Choose and save separate movements for each preview, promo or official premiere.</p></div><div class="actions">'+(hasArtistStudios()?aHref('Music Studio',artistLink(artistId(),'music')):button('Upload media','upload-general')+button('Generate music','gen-music','primary',directory.eleven?'':'disabled'))+'</div></div>'+
       '<div class="two"><div class="panel"><h3>Movement selections</h3><div class="actions" style="margin:12px 0">'+button('Select all approved','select-approved','small',locked?'disabled':'')+(directory.hosted?group('Scene',select('production_scene',sceneOptions,productionScene)):'')+'<small id="editCount">'+editSelection.size+' selected in edit order</small></div>'+(choices.length?'<div class="shot-grid">'+choices.map(s=>productionCard(s,locked)).join('')+'</div>':empty('Add movement shots to this artist in Movement Studio.'))+'</div>'+
       '<form id="setForm" class="panel"><h3>Production plan</h3>'+planPicker+field('Release title','title',formValues.Title||latest?.recipe.title||(lastTrain?'Last Train':detail.artist.data.Show)||'New session','text',true)+group('Soundtrack',select('audio_id',[['','Choose music'],...audioOptions],plan?formValues.PlanAudio:defaultAudio))+group('Video format',select('seconds',[[16,'Preview · 16 seconds · vertical 9:16'],[120,'Promo · 2 minutes · landscape'],[3600,'Official premiere · 1 hour · landscape']],formValues.Seconds||16))+(directory.hosted?group('Assembly workflow',select('renderer',[['fal','Hosted fal renderer'],['ffmpeg','Astra / FFmpeg · this browser'],['manual','Manual / download edit plan']],formValues.PlanRenderer||'fal')):'')+'<p class="storage-notice" id="assemblyHelp">Save your selections while you prepare movements. Render once the selected takes are approved and the music is ready. Premiere masters are downloaded and uploaded to YouTube.</p><div class="actions">'+(directory.hosted?button('Save selections','save-plan','primary',locked?'disabled':'')+button('Test 16s edit · free','test-edit','small')+(plan?button('Download edit plan','download-plan','small'):''):'')+'<button type="submit" class="'+(directory.hosted?'':'primary')+'">Render selected clips</button></div>'+(locked?'<p class="message">This plan is rendering. Follow its job below.</p>':'')+'</form></div>'+
       '<div class="section-title"><div><h2>Releases & promos</h2><p>Review and approve media before distribution.</p></div>'+button('+ Release','record:Releases:0')+'</div>'+releaseCards(records('Releases'))+
       '<div class="section-title"><h2>Production jobs</h2></div>'+jobsList(detail.jobs.filter(j=>!['Movement','Scene frame','Broadcast'].includes(j.action)))+
       '<div class="section-title"><h2>Artist media</h2><div class="actions">'+button('Generate voice','gen-voice','small',directory.eleven?'':'disabled')+button('Upload media','upload-general','small')+'</div></div>'+assetRows(media)
 }
 const schema={
   Artists:[['Name','Name','text',true],['Genre','Musical style','text',true],['Show','Series name'],['Language','Language'],['Persona','Character profile','notes'],['VisualBrief','Visual brief','notes'],['VoiceID','ElevenLabs voice ID']],
   Releases:[['Title','Title','text',true],['Format','Format',['Listening set','Virtual concert','Themed journey','Promo','Venue loop']],['Seconds','Duration in seconds','number'],['Orientation','Video orientation',['Landscape','Vertical']],['BPM','BPM','number'],['Status','Status',['Draft','Review','Approved','Hold']],['Evidence','Rights and licensed material','notes'],['Territories','Territories'],['Credits','Credits','notes']],
   Events:[['Name','Event name','text',true],['City','City'],['Country','Country'],['Venue','Venue'],['When','Date and time','datetime-local'],['Timezone','Timezone'],['Status','Status',['Lead','Pitch','Booked','Completed']],['Source','Source'],['Notes','Notes','notes']],
   Distribution:[['Release','Release','release',true],['Platform','Platform',['YouTube','Twitch','Instagram','Threads','Spotify','TIDAL','TikTok','Direct','Other']],['Method','Method',['Manual upload','Distributor','Live encoder','Venue delivery']],['Status','Status',['Planned','Submitted','Published','Removed']],['Date','Date','date'],['Link','Published URL','url'],['Notes','Notes','notes']],
   Licenses:[['Licensee','Licensee','text',true],['Release','Release','release'],['Venue','Venue'],['Contact','Contact'],['Territory','Territory'],['Start','Start date','date',true],['Expiry','Expiry date','date',true],['FeeUSD','Fee USD','number'],['Status','Status',['Draft','Signed','Renewed','Closed']],['Scope','Scope','notes'],['Agreement','Agreement reference']],
   Income:[['Source','Revenue model',['Streaming','Donation','Paid chat','Licensing','Sponsor placement','Affiliate','Merchandise','Name / image / likeness','Digital collectible / NFT','Virtual ticket','Pay-per-view','Other']],['Partner','Partner','text',true],['Release','Release','release'],['License','License','license'],['AmountUSD','Amount USD','number',true],['Status','Status',['Proposed','Invoiced','Received','Refunded']],['Date','Date','date'],['Deliverables','Deliverables','notes'],['Reference','Reference']],
   Contacts:[['Name','Name','text',true],['Role','Role',['Promoter','Venue','Community','Artist','Sponsor','Other']],['Country','Country'],['City','City'],['Contact','Contact'],['FollowUp','Follow-up','date'],['Notes','Notes','notes']]
 }
 function recordTitle(r){return r.data.Title||r.data.Name||r.data.Licensee||r.data.Partner||r.data.Platform||r.kind}
 function recordList(rows){
   return rows.length?'<div class="panel list">'+rows.map(r=>{
     const d=r.data,artistName=directory.records.find(x=>x.id===r.artist_id)?.data.Name
     const info=[route.page!=='artist'?artistName:null,d.City,d.Venue,d.Platform,d.When,d.Date,d.FeeUSD?'$'+d.FeeUSD:null,d.AmountUSD?'$'+d.AmountUSD:null].filter(Boolean).join(' · ')
     return '<div class="list-row"><div><strong>'+e(recordTitle(r))+'</strong><p>'+e(info||d.Notes||'')+'</p></div><div class="actions">'+(d.Status?status(d.Status):'')+button('Edit','record:'+r.kind+':'+r.id,'small')+'</div></div>'
   }).join('')+'</div>':empty('Nothing recorded here yet.')
 }
 function publishing(){
   return '<div class="section-title"><div><h2>Events & live scheduling</h2><p>Keep this artist’s bookings and approved streams together.</p></div><div class="actions">'+button('+ Event','record:Events:0')+button('Schedule broadcast','schedule','primary',directory.hosted||directory.connected.length?'':'disabled')+'</div></div>'+recordList(records('Events'))+
       '<div class="section-title"><h2>Scheduled streams</h2></div>'+jobsList(detail.jobs.filter(j=>j.action==='Broadcast'))+
       '<div class="section-title"><div><h2>Distribution</h2><p>Track publishing to streaming, social, and venue destinations.</p></div>'+button('+ Distribution entry','record:Distribution:0')+'</div>'+recordList(records('Distribution'))+
       '<p class="storage-notice">Hosted schedules are saved in Supabase. A continuous RTMP broadcast needs a managed encoder connection. The publishing log records uploads and delivery.</p>'
 }
 function business(scope){
   const rows=scope||detail.records
   const revenue=records('Income',rows),net=revenue.reduce((n,r)=>n+Number(r.data.AmountUSD||0)*({Received:1,Refunded:-1}[r.data.Status]||0),0)
   return '<div class="stat-grid">'+stat('Net receipts','$'+net.toFixed(2),'Received minus refunds')+stat('Licenses',records('Licenses',rows).length,'Agreements recorded')+stat('Revenue entries',revenue.length,'All revenue models')+'</div><div class="section-title"><h2>Licensing</h2>'+(route.page==='artist'?button('+ License','record:Licenses:0'):'')+'</div>'+recordList(records('Licenses',rows))+
       '<div class="section-title"><h2>Revenue</h2>'+button('+ Income','record:Income:0')+'</div>'+recordList(revenue)+'<div class="section-title"><h2>Contacts</h2>'+button('+ Contact','record:Contacts:0')+'</div>'+recordList(records('Contacts',rows))
 }
 function settings(){
   const connections=[['fal video','FAL_KEY',directory.falSaved??directory.fal,'Generate cinematic movement clips using H3 Max or Veo 3.1 Fast.',directory.falStatus],['ElevenLabs','ELEVENLABS_API_KEY',directory.eleven,'Generate preview music and voice when needed.'],...(directory.hosted?[['OpenAI assistant','OPENAI_API_KEY',directory.openai,'Optional API key for Astra motion direction and Sol or Astra launch copy. Manual direction and Studio drafts work without an API key.'],['Stable Audio','STABILITY_API_KEY',directory.stableAudio,'Generate audio sources in Music Studio using Stability Platform API credits.']]:[]),['YouTube RTMP','YOUTUBE_RTMP_URL',directory.connected.includes('YouTube'),'Send approved scheduled streams to YouTube.'],['Twitch RTMP','TWITCH_RTMP_URL',directory.connected.includes('Twitch'),'Send approved scheduled streams to Twitch.']]
   return title('Owner preferences','Settings','Manage your account, provider connections and private storage.')+(transport.profile?'<div class="panel" style="margin-bottom:18px"><div class="row"><div><h2>My profile</h2><p>Owner account · '+e(transport.profile.email)+'</p></div>'+status('Owner')+'</div><div class="actions" style="margin-top:16px">'+button('Change email','change-email','small')+button('Change password','change-password','small')+aHref('Reset password','/admin/reset/','button small')+'</div></div>':'')+'<div class="panel"><div class="row"><h2>Supabase storage</h2>'+status('Connected')+'</div><p>'+size(directory.bytes)+' used of 1 GB · Free plan</p><div class="storage-track" style="margin:15px 0"><i style="width:'+Math.min(100,100*directory.bytes/directory.limit)+'%"></i></div><p>New takes are uploaded and verified automatically. Outputs exceeding the free storage allowance remain available from the provider for download and backup retry while the provider URL is valid.</p></div><div class="section-title"><h2>Provider connections</h2></div><div class="two">'+connections.filter(c=>!directory.hosted||!c[1].endsWith('_RTMP_URL')).map(([label,key,saved,description,connection])=>'<div class="panel"><div class="row"><h3>'+e(label)+'</h3>'+badge(connection||(saved?'Key saved':'Not connected'),connection==='API key rejected'||connection==='Connection check unavailable'?'warn':saved?'':'neutral')+'</div><p style="margin:12px 0">'+e(description)+'</p>'+button(saved?'Update connection':'Connect','connect:'+key,'small')+(key==='FAL_KEY'?'<a class="button small" href="https://fal.ai/dashboard/keys" target="_blank" rel="noreferrer">fal API keys ↗</a>':'')+'</div>').join('')+'</div>'
 }
 function paint(){
   stopStage()
   closeMusicStudio?.();closeMusicStudio=null
   for(const el of document.querySelectorAll('[data-nav]'))el.classList.toggle('active',el.dataset.nav===(route.page==='artist'?'artists':route.page))
   $('breadcrumb').innerHTML=route.page==='artist'?'<a href="#artists">Artists</a> / '+e(name(detail.artist)):'Night Dial / '+e(route.page[0].toUpperCase()+route.page.slice(1))
   if(route.page==='artist'){
     const stableAudio={connected:directory.stableAudio,credits:directory.stableAudioCredits}
     const content=route.tab==='music'&&hasArtistStudios()?musicStudio(detail.artist,detail.assets,imgUrl,artistLink(artistId(),'production'),stableAudio):route.tab==='creator'&&hasArtistStudios()?creator():route.tab==='movement'?movement():route.tab==='production'?production():route.tab==='publishing'?publishing():route.tab==='business'?business():overview()
     screen.innerHTML=workspaceHeader()+content
     if($('musicStudio')){
       const aid=artistId(),root=$('musicStudio')
       closeMusicStudio=mountMusicStudio(root,{artist:detail.artist,api,mediaUrl:imgUrl,stableAudio,isDirty:()=>dirty,
         loadAsset:(id,signal)=>loadBackedUpMedia(aid,id,signal),onDirty:value=>{dirty=value},onBusy:value=>{working=value},
         onSaved:record=>{
           if(!root.isConnected)return
           detail.artist=record
           directory.records=directory.records.map(item=>item.id===record.id?record:item)
         },
         refresh:async message=>{dirty=false;await load(false);notify(message)}})
     }
     const wardrobeForm=$('wardrobeForm')
     if(wardrobeForm){
       const submit=wardrobeForm.querySelector('[type=submit]')
       wardrobeForm.onchange=event=>{
         if(event.target.name==='wardrobe_room'){creatorRoom=Number(event.target.value);paint();return}
         submit.disabled=working||!wardrobeForm.elements.outfit.value||wardrobeForm.elements.outfit.value===outfitFor(creatorRoom)?.id
       }
       wardrobeForm.onsubmit=async event=>{
         event.preventDefault()
         const outfit=wardrobeForm.elements.outfit.value
         if(!outfit||outfit===outfitFor(creatorRoom)?.id)return
         submit.disabled=true
         await act(()=>api('/'+artistId()+'/wardrobe',{room:creatorRoom,outfit,rev:detail.artist.rev,confirm:'APPROVE_WARDROBE'}),'Outfit approved for '+rooms[creatorRoom][0])
         if(wardrobeForm.isConnected)submit.disabled=false
       }
     }
     if(route.tab==='movement'&&shotRow()){
       showPreview(view)
       const form=$('directionForm')
       form.addEventListener('input',event=>{dirty=true;const field=event.target.name
         if(field==='room')form.elements.location.value=rooms[Number(form.elements.room.value)][0]
         if(['room','angle','scene_frame_id'].includes(field)&&directory.hosted){refreshSceneFrame(field!=='scene_frame_id');if(view==='video')showPreview('frame')}
         if(field==='subject'&&directory.hosted)refreshSceneFrame()
         if(field==='bpm')updateRehearsalMatch(rehearsalMix())
         $('promptText').textContent='Unsaved direction. Save to update the exact generation prompt.'
       })
     }
     if(route.tab==='production')$('setForm')?.addEventListener('submit',async event=>{
       event.preventDefault();const d=Object.fromEntries(new FormData(event.currentTarget));const secs=Number(d.seconds),cents=Math.ceil(secs*(secs===3600?.02:.04))
       const plan=currentPlan();if(directory.hosted&&(!plan||dirty||planActive(plan.id))){notify('Save your movement selections before rendering.',true);return}
       if(directory.hosted&&plan.data.PlanRenderer==='ffmpeg')return browserRender(plan)
       if(directory.hosted){try{d.audio_seconds=await soundtrackDuration(imgUrl(d.audio_id));if(secs===3600&&Math.abs(d.audio_seconds-3600)>.5)throw Error('Choose an exactly one-hour soundtrack for this premiere.');if(d.audio_seconds<secs-.1)throw Error('Choose music at least as long as the release.');if(dirty||currentPlan()?.id!==plan.id)throw Error('Your production plan changed. Save and try again.')}catch(err){return notify(err.message,true)}}
       const charge=directory.hosted?' Estimated fal assembly cost $'+(cents/100).toFixed(2)+(secs!==3600?' plus resizing at $0.001 per compute second.':'. A normalized moving reel will repeat to the one-hour soundtrack; provider encoding charges may vary.'):''
       if(!confirm('Render '+(secs===3600?'a one-hour premiere master':secs===120?'a two-minute promo':'a 16-second vertical preview')+' from '+editSelection.size+' approved clips in this order?'+charge))return
       act(()=>api('/'+artistId()+'/export',{...d,seconds:secs,ids:[...editSelection],plan_id:plan?.id,rev:plan?.rev,confirm:'RENDER',cents}),'Production job queued')
     })
     if(route.tab==='production')$('setForm')?.addEventListener('input',event=>{if(event.target.name!=='plan_id'){dirty=true;updateSelections()}})
     if(route.tab==='production')updateSelections()
   }else if(route.page==='artists')screen.innerHTML=directoryView()
   else if(route.page==='settings')screen.innerHTML=settings()
   else if(route.page==='calendar')screen.innerHTML=title('Night Dial','Schedule','Events across your resident roster.')+recordList(records('Events',directory.records))
   else screen.innerHTML=title('Night Dial','Business','Licenses, receipts and contacts across your roster.')+business(directory.records)
 }
 function soundtrackDuration(url){
   return new Promise((resolve,reject)=>{if(!url)return reject(Error('Choose an online soundtrack.'));const a=new Audio(),timer=setTimeout(()=>finish(Error('Could not verify soundtrack duration.')),12000)
     function finish(error){clearTimeout(timer);const value=a.duration;a.onloadedmetadata=null;a.onerror=null;a.removeAttribute('src');a.load();error?reject(error):resolve(value)}
     a.preload='metadata';a.onloadedmetadata=()=>finish(Number.isFinite(a.duration)?null:Error('Soundtrack duration unavailable.'));a.onerror=()=>finish(Error('Soundtrack could not be opened.'));a.src=url
   })
 }
 function updateRehearsalMatch(mix){
   const match=$('rehearsalMatch'),bpm=$('directionForm')?.elements.bpm
   if(match)match.hidden=!mix||!bpm||bpm.matches(':disabled')||Number(bpm.value)===mix.recipe.bpm
 }
 function showPreview(which){
   const canvas=$('rehearsalCanvas'), vid=$('takeVideo'),pic=document.querySelector('#preview img'),placeholder=document.querySelector('#preview .placeholder')
   if(!canvas)return
   if(which==='video'&&!vid)which='frame'
   view=which;stopStage()
   if(pic)pic.hidden=which!=='frame';if(placeholder)placeholder.hidden=which!=='frame'
   canvas.hidden=which!=='3d';if(vid){vid.hidden=which!=='video';if(which!=='video')vid.pause()}
   const panel=$('rehearsalSound'),audio=$('rehearsalAudio'),mix=which==='3d'&&audio?rehearsalMix():null
   if(panel)panel.hidden=which!=='3d'
   if(audio&&which==='3d'){
     audio.hidden=!mix
     if(mix&&audio.getAttribute('src')!==imgUrl(mix.assetId))audio.src=imgUrl(mix.assetId)
     audio.onerror=()=>notify('The rehearsal soundtrack could not load. Refresh the studio and try again.',true)
   }
   updateRehearsalMatch(mix)
   const s=shotRow()
   $('previewLabel').textContent=which==='3d'?(mix?'3D rehearsal · '+mix.recipe.bpm+' BPM':'3D choreography rehearsal'):which==='video'?'Rendered take':dirty&&directory.hosted?'Scene frame · unsaved direction':sceneFramePending(s.shot_no)?'Opening frame · replacement pending':wardrobeReview(s)?'Opening frame · wardrobe review':'Opening frame'
   if(which==='video')vid.play().catch(()=>{})
   if(which==='3d'){
     try{stage=createStage(canvas);const start=performance.now(),wardrobes=rooms.map((_,room)=>outfitFor(room));function loop(t){
       const form=$('directionForm');if(!form||!stage)return
       const bpm=mix?.recipe.bpm??Number(form.elements.bpm.value)
       const clock=mix?audio.currentTime:(t-start)/1000
       // The rig's eight-second gestures span four bars. Keep the beat phase on the audio clock across phrase boundaries.
       const pose=mix?(clock*bpm/120)%8:clock%8
       const room=Number(form.elements.room.value)
       stage({subject:form.elements.subject?.value,room,angle:Number(form.elements.angle.value),move:Number(form.elements.move.value),bpm,wardrobe:wardrobes[room]},pose,mix?clock:pose)
       raf=requestAnimationFrame(loop)
     }raf=requestAnimationFrame(loop)}catch{notify('3D rehearsal requires WebGL support.',true)}
   }
 }
 function recordModal(kind,id){
   const r=id?(detail?.records.find(r=>r.id===id)||directory.records.find(r=>r.id===id)):null
   const aid=kind==='Artists'?(r?.id||null):r?.artist_id||route.aid||null,d=r?.data||{}
   let body=schema[kind].map(([key,label,type='text',required=false])=>{
     if(Array.isArray(type))return group(label,select(key,type,d[key]||type[0]))
     if(type==='release'||type==='license'){
       const opts=directory.records.filter(r=>r.kind===(type==='release'?'Releases':'Licenses')&&r.artist_id===aid).map(r=>[r.id,recordTitle(r)])
       return group(label,select(key,[['','Choose…'],...opts],d[key],required))
     }
     return field(label,key,d[key],type,required)
   }).join('')
   if(kind==='Artists'&&r){
     let assets=detail?.assets||directory.assets.filter(a=>a.artist_id===r.id)
     body+=group('Reference portrait',select('PortraitAsset',[['','Use artist reference'],...assets.filter(a=>a.mime.startsWith('image/')).map(a=>[a.id,a.filename])],d.PortraitAsset||portrait(r,assets)?.id))
     const mixes=musicState(d).approved.filter(mix=>assets.some(a=>a.id===mix.assetId&&a.backup_state==='BackedUp'))
     body+=group('Rehearsal soundtrack',select('RehearsalAudio',[['','Default / silent'],...mixes.map(mix=>[mix.assetId,mix.recipe.title]),...assets.filter(a=>a.media_role==='Music').map(a=>[a.id,a.filename])],d.RehearsalAudio))
   }
   if(kind==='Releases'&&detail){
     if(d.WebsitePublished==='true')body+='<p class="storage-notice">Saving changes removes the release from the website. Publish the updated version when approved.</p>'
     const links=detail.release_assets.filter(l=>l.release_id===id)
     for(const [label,key,purpose,prefix] of [['Video','Video','video','video/'],['Soundtrack','Audio','audio','audio/']]){
       const opts=detail.assets.filter(a=>a.mime.startsWith(prefix)&&(!a.filename.endsWith(musicMasterSuffix)||approvedMixes().some(mix=>mix.assetId===a.id))).map(a=>[a.id,a.filename])
       body+=group(label,select(key,[['','Choose…'],...opts],links.find(a=>a.purpose===purpose)?.asset_id||d[key]))
     }
   }
   modalForm((r?'Edit ':'New ')+kind.replace(/s$/,''),body,'Save',async fd=>{
     const data=Object.fromEntries(fd)
     const saved=await api('/records',{id:r?.id,rev:r?.rev,artist_id:aid,kind,data})
     if(kind==='Artists'&&!r)location.hash=artistLink(saved.id)
     return 'Saved to private artist catalog'
   })
 }
 function openPlan(id){
   if(dirty&&!confirm('Discard unsaved production selections?')){if($('setForm'))$('setForm').elements.plan_id.value=currentPlanId||'';return}
   currentPlanId=Number(id)||null;editSelection.clear();dirty=false
   const plan=currentPlan();if(plan){try{for(const shot of JSON.parse(plan.data.PlanShots||'[]'))if(detail.shots.some(s=>s.shot_no===shot))editSelection.add(shot)}catch{notify('Could not read saved selections.',true)}}
   paint()
 }
 function savePlan(){
   const form=$('setForm'),plan=currentPlan();if(!form?.reportValidity())return
   const data=Object.fromEntries(new FormData(form))
   act(async()=>{const saved=await api('/'+artistId()+'/plans',{id:plan?.id,rev:plan?.rev,title:data.title,seconds:Number(data.seconds),audio_id:data.audio_id,renderer:data.renderer,ids:[...editSelection]});currentPlanId=saved.id},'Production selections saved')
 }
 function downloadPlan(){
   const plan=currentPlan();if(!plan||dirty)return notify('Save your selections before downloading the edit plan.',true)
   const ids=JSON.parse(plan.data.PlanShots||'[]'),seconds=Number(plan.data.Seconds),audio=artistAsset(plan.data.PlanAudio),cut=seconds<3600&&ids.length>Math.ceil(seconds/8)?4:8
   const shots=ids.map(i=>{const s=detail.shots.find(x=>x.shot_no===i),take=productionTake(s),clip=artistAsset(take.asset_id);return {shot:i,label:take.direction?.label,scene:productionDirection(s).location,prompt:take.prompt,video:clip?.filename||null,asset_id:clip?.id||null}})
   const manifest={artist:name(detail.artist),title:plan.data.Title,seconds,orientation:plan.data.Orientation,bpm:plan.data.BPM,audio:audio?.filename||null,shots,camera_cut_seconds:cut,output:'MP4 with soundtrack; use the selected order and repeat until the target duration.'}
   const url=URL.createObjectURL(new Blob([JSON.stringify(manifest,null,2)],{type:'application/json'})),link=document.createElement('a');link.href=url;link.download=(plan.data.Title||'night-dial').replace(/[^\w.-]+/g,'-')+'-edit-plan.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
 }
 async function loadBackedUpMedia(aid,id,signal){
   const {urls,bytes}=await api('/'+aid+'/assets/'+id+'/parts')
   if(bytes>150_000_000)throw Error('This source exceeds the browser render limit of 150 MB. Choose a smaller file.')
   const file=new Uint8Array(bytes);let offset=0
   for(const url of urls){
     const response=await fetch(url,{signal})
     if(!response.ok)throw Error('A backed-up source could not be opened. Try again.')
     const part=new Uint8Array(await response.arrayBuffer())
     file.set(part,offset);offset+=part.length
   }
   if(offset!==bytes)throw Error('A backed-up source was incomplete.')
   return file
 }
 function browserRender(plan){
   const aid=artistId(),seconds=Number(plan.data.Seconds),audio=plan.data.PlanAudio
   const ids=JSON.parse(plan.data.PlanShots||'[]')
   if(ids.length<2||!ids.every(approvedShot)||artistAsset(audio)?.backup_state!=='BackedUp')return notify('Choose approved movements and an online soundtrack.',true)
   const clips=ids.map(id=>approvedTake(detail.shots.find(s=>s.shot_no===id)).asset_id)
   const filename=(plan.data.Title.replace(/[^\w.-]+/g,'-')||'night-dial')+'-'+seconds+'s.mp4'
   const abort=new AbortController(),message=$('modalMessage'),submit=$('modalSubmit')
   let renderer,rendered=false
   const loadMedia=id=>loadBackedUpMedia(aid,id,abort.signal)
   modalForm('Render '+plan.data.Title,'<p>FFmpeg assembles your approved movements in the saved order and adds your soundtrack. Keep this tab open until you save the MP4. This render uses no fal or OpenAI credits.</p><p>Upload the saved MP4 to YouTube, then add its link to this release.</p>','Start rendering',async()=>{})
   modal.addEventListener('close',()=>{abort.abort();renderer?.close()},{once:true})
   $('modalForm').onsubmit=async event=>{
     event.preventDefault();submit.disabled=true
     try{
       if(rendered){
         await renderer.save(filename)
         if(!abort.signal.aborted)message.textContent='MP4 sent to your device. Add its YouTube link from Releases & promos after uploading.'
         return
       }
       message.textContent='Loading FFmpeg…'
       const {createRenderer}=await import('./browser-render.js')
       if(abort.signal.aborted)return
       renderer=createRenderer()
       const bytes=await renderer.render({seconds,clips,loadAudio:()=>loadMedia(audio),loadClip:loadMedia,progress:text=>{if(!abort.signal.aborted)message.textContent=text}})
       if(abort.signal.aborted)return
       rendered=true;submit.textContent='Save MP4';message.textContent='Render checked and ready to save · '+size(bytes)
     }catch(err){
       if(abort.signal.aborted)return
       if(!rendered){renderer?.close();renderer=null}
       if(err.name!=='AbortError')message.textContent=err instanceof Error?err.message:String(err)
     }finally{if(!abort.signal.aborted)submit.disabled=false}
   }
 }
 function astraModal(){
   if(!directory.openai)return notify('Connect OpenAI in Settings to use Astra. You can enter choreography and run the 3D rehearsal for free.',true)
   modalForm('Astra movement director',field('Describe the take','brief',direction(shotRow()).action||'','notes',true)+'<p>One OpenAI API request drafts the eight-second choreography and camera instructions. Review the controls before saving.</p>','Draft direction',async()=> '')
   $('modalForm').onsubmit=async event=>{
     event.preventDefault();if(!confirm('Use your OpenAI API credits for one Astra direction request?'))return
     const submit=$('modalSubmit');submit.disabled=true;$('modalMessage').textContent='Astra is directing the shot…'
     try{
       const form=$('directionForm'),data=await api('/'+artistId()+'/direct',{brief:new FormData(event.currentTarget).get('brief'),subject:form.elements.subject?.value,confirm:'DIRECT'})
       for(const [key,value] of Object.entries(data.direction))if(form.elements[key])form.elements[key].value=value
       refreshSceneFrame(true);dirty=true;$('promptText').textContent='Unsaved Astra direction. Save to update the exact generation prompt.';modal.close();showPreview('3d');notify('Astra direction is ready to review and save.')
     }catch(err){$('modalMessage').textContent=err.message;submit.disabled=false}
   }
 }
 function sceneProfileModal(){
   if(dirty)return notify('Save the scene selection before editing its look.',true)
   const d=direction(shotRow()),profile=detail.scene_profiles?.find(p=>p.room===d.room),references=detail.assets.filter(a=>a.mime.startsWith('image/')&&a.backup_state==='BackedUp')
   modalForm('Scene look · '+rooms[d.room][0],field('Continuity notes','look',profile?.look||'','notes')+group('Character reference',select('reference_asset_id',[['','Default artist portrait'],...references.map(a=>[a.id,a.filename])],profile?.reference_asset_id||''))+'<p>Save the wardrobe, lighting, booth and equipment details to reuse when directing or generating frames for this setting.</p>','Save scene look',async fd=>{await api('/'+artistId()+'/scene-profile',{...Object.fromEntries(fd),room:d.room});return 'Artist scene look saved'})
 }
 function duplicateShot(){
   if(dirty)return notify('Save this direction before duplicating the movement.',true)
   const d=direction(shotRow())
   modalForm('Duplicate movement into a scene',field('New shot label','label',d.label+' — variant','text',true)+group('Scene',select('room',roomOptions,d.room))+group('Camera',select('angle',angleOptions,d.angle))+'<p>Creates a separate draft with the same choreography and a matching opening frame if available.</p>','Create scene variant',async fd=>{const saved=await api('/'+artistId()+'/shots',{...d,...Object.fromEntries(fd)});currentShot=saved.shot_no;view='frame';return 'Scene variant created'})
 }
 function sceneGenerateModal(){
   if(dirty)return notify('Save the scene and camera before requesting a frame.',true)
   const s=shotRow(),d=direction(s),profile=detail.scene_profiles?.find(p=>p.room===d.room),references=detail.assets.filter(a=>a.mime.startsWith('image/')&&a.backup_state==='BackedUp'),fallback=portrait(detail.artist,detail.assets)?.id||characterSheet()?.id||''
   const frames=sceneFrameRows(d.room,d.angle),sceneAnchor=frames.find(r=>r.asset_id===s.frame_asset_id)?.asset_id||frames.find(r=>r.approved)?.asset_id,outfit=rehearsalSubject(d)==='dj'?outfitFor(d.room):null
   modalForm('Generate scene frame · '+rooms[d.room][0],(outfit?'<p>Approved outfit · '+e(outfit.name)+'</p>':'')+group('Character or scene reference',select('reference_asset_id',references.map(a=>[a.id,a.filename]),sceneAnchor||profile?.reference_asset_id||fallback,true))+field('Additional frame instructions','notes','','notes')+'<p>One medium-quality 16:9 image using GPT-Image-2.6 Flare. OpenAI bills image output at $30 per million tokens, image input at $8 per million, and text input at $5 per million. Total cost depends on the reference and output. Review the generated frame before approving it.</p>','Queue paid image request',async fd=>{
     if(!confirm('Use your OpenAI API credits for one scene-frame generation?'))throw Error('Request cancelled.')
     await api('/'+artistId()+'/scene-frame/'+currentShot,{...Object.fromEntries(fd),confirm:'GENERATE_FRAME'});return 'Scene-frame request queued'
   })
 }
 function compareTake(id){
   const versions=takeVersions(currentShot),selected=versions.find(t=>t.asset_id===id),other=versions.find(t=>t.asset_id!==id&&t.status==='Approved')||versions.find(t=>t.asset_id!==id&&t.status!=='Deleting')
   if(!selected||!other)return notify('Add another take before comparing.',true)
   const player=t=>'<div><h3>'+e(t.status)+'</h3><p>'+e(t.direction.location||'')+' · '+e(angles[t.direction.angle])+'</p><video controls playsinline preload="metadata" src="'+e(imgUrl(t.asset_id))+'"></video></div>'
   modalForm('Compare movement takes','<div class="take-comparison">'+player(other)+player(selected)+'</div>','Close',async()=> '')
   modal.addEventListener('close',()=>{$('modalBody').replaceChildren()},{once:true})
 }
 function versionAction(action,id){
   if(dirty)return notify('Save direction before changing a take version.',true)
   const choices={choose:['APPROVE','Use this take as the approved performance for this movement?','Approved take updated'],reject:['REJECT','Reject this take? It stays backed up for review or removal.','Take rejected'],delete:['DELETE_TAKE','Permanently remove this retired take from Supabase? Download it first if you want a copy.','Retired take deleted']}
   const [confirmValue,message,success]=choices[action];if(!confirm(message))return
   if(action==='choose')view='video';else if(action==='reject')view='frame'
   act(()=>api('/'+artistId()+'/shots/'+currentShot+'/takes/'+id+'/'+action,{confirm:confirmValue}),success)
 }
 function testEdit(){
   const plan=currentPlan();if(!plan||dirty||!editSelection.size)return notify('Save your movement selections before testing the edit.',true)
   const audioUrl=imgUrl(plan.data.PlanAudio);if(!audioUrl)return notify('Choose a playable soundtrack.',true)
   const shots=[...editSelection].map(id=>{
     const shot=detail.shots.find(s=>s.shot_no===id),take=productionTake(shot),asset=artistAsset(take.asset_id)
     return {id,label:take.direction.label,direction:productionDirection(shot),url:asset?.backup_state==='BackedUp'?imgUrl(asset.id):''}
   }),aid=artistId()
   let saved=false
   modalForm('Private edit test · '+plan.data.Title,'<div class="edit-proof"><p>Record the first 16 seconds of the saved camera order with your soundtrack. Available takes play as video and unfinished shots use the 3D rig. The browser assembles this rehearsal sample without fal.</p><canvas aria-label="Edit rehearsal canvas"></canvas><video controls playsinline hidden></video><progress max="16" value="0" aria-label="Recording progress"></progress><output aria-live="polite"></output><div class="actions"><button type="button" data-test-start>Record 16s test</button><a class="button" data-test-download hidden>Download test</a><button type="button" data-test-save hidden>Back up test to artist media</button></div></div>','Close',async()=> '')
   let cleanup
   try{cleanup=mountRehearsalEdit($('modalBody').querySelector('.edit-proof'),{shots,audioUrl,seconds:Number(plan.data.Seconds),vertical:plan.data.Orientation==='Vertical',title:plan.data.Title,save:async file=>{const form=new FormData();form.set('file',file);form.set('role','Source');await api('/'+aid+'/upload',form);saved=true}})}
   catch(err){$('modalMessage').textContent=err.message}
   modal.addEventListener('close',()=>{cleanup?.();if(saved)load(false)},{once:true})
 }
 function youtubeModal(release){
   const d=release.data,stamp=d.PremiereAt?new Date(d.PremiereAt):null
   const local=stamp&&Number.isFinite(stamp.getTime())?new Date(stamp.getTime()-stamp.getTimezoneOffset()*60000).toISOString().slice(0,16):''
   modalForm('YouTube video',field('YouTube video or premiere URL','url',d.YouTubeUrl||'','url')+field('Premiere date and time (local)','premiere',local,'datetime-local')+'<p>Upload the final video to YouTube, allow embedding, then paste its URL here. Approve the release and publish it to play on Night Dial.</p>','Save YouTube link',async fd=>{
     const when=String(fd.get('premiere')||'');await api('/'+artistId()+'/releases/'+release.id+'/youtube',{url:fd.get('url'),premiere:when?new Date(when).toISOString():null,rev:release.rev});return 'YouTube link saved'
   })
 }
 function copyModal(release){
   const d=release.data;let copy={};try{copy=JSON.parse(d.LaunchCopy||'{}')}catch{}
   const keys=[['title','YouTube title'],['description','YouTube description'],['community','Premiere community post'],['hashtags','Hashtags'],['tags','YouTube search tags'],['shortCaption','Short caption']]
   const models=[['studio-draft','Studio draft · free'],['gpt-6.2-sol','GPT-6.2 Sol · OpenAI API'],['gpt-6.3-astra','GPT-6.3 Astra · OpenAI API']]
   modalForm('Launch copy · '+d.Title,group('Copy assistant',select('model',models,d.CopyModel||'studio-draft'))+field('Additional music or launch details','notes','','notes')+'<div class="actions">'+button('Generate draft','copy-generate','small primary')+button('Copy all','copy-bundle','small')+'</div><p class="storage-notice">Review and edit the draft before posting. Paid models require your OpenAI API key.</p>'+keys.map(([key,label])=>field(label,key,copy[key]||'',key==='title'?'text':'notes')).join(''),'Save launch copy',async fd=>{
     const out=Object.fromEntries(keys.map(([key])=>[key,String(fd.get(key)||'')]));await api('/'+artistId()+'/releases/'+release.id+'/copy/save',{copy:out,model:fd.get('model'),rev:release.rev});return 'Launch copy saved'
   })
   const form=$('modalForm'),generate=form.querySelector('[data-action="copy-generate"]'),bundle=form.querySelector('[data-action="copy-bundle"]')
   generate.onclick=async()=>{
     const fd=new FormData(form),model=String(fd.get('model'));if(model!=='studio-draft'&&!directory.openai){$('modalMessage').textContent='Connect OpenAI in Settings or choose Studio draft.';return}
     if(model!=='studio-draft'&&!confirm('Generate launch copy with your OpenAI API credits?'))return
     generate.disabled=true;$('modalSubmit').disabled=true;$('modalMessage').textContent='Preparing launch copy…'
     try{const result=await api('/'+artistId()+'/releases/'+release.id+'/copy/generate',{model,notes:fd.get('notes'),confirm:'GENERATE_COPY'});for(const [key] of keys)form.elements[key].value=result.copy[key]||'';$('modalMessage').textContent='Review or edit the draft, then save.'}
     catch(err){$('modalMessage').textContent=err.message}finally{generate.disabled=false;$('modalSubmit').disabled=false}
   }
   bundle.onclick=async()=>{const fd=new FormData(form);try{await navigator.clipboard.writeText(keys.map(([key,label])=>label+'\n'+String(fd.get(key)||'')).join('\n\n'));$('modalMessage').textContent='Launch copy copied.'}catch{$('modalMessage').textContent='Select the text and copy it manually.'}}
 }
 function newShot(){
   const d={label:'New movement',room:0,angle:0,move:5,bpm:approvedMixes()[0]?.recipe.bpm??120,location:rooms[0][0],action:'',extra:''}
   const pic=portrait(detail.artist,detail.assets)
   const options=detail.assets.filter(a=>a.mime.startsWith('image/')&&a.backup_state==='BackedUp').map(a=>[a.id,a.filename])
   modalForm('New movement',directionForm(d)+(directory.hosted?'<p>The matching scene opening frame is selected if available. Generate or upload a frame for a new scene.</p>':group('Opening frame',select('frame_asset_id',[['','Attach later'],...options],pic?.id))),'Create shot',async fd=>{
     const data=Object.fromEntries(fd);data.frame_asset_id=data.frame_asset_id||null
     const saved=await api('/'+artistId()+'/shots',data);currentShot=saved.shot_no;view='frame';return 'New shot saved'
   })
 }
 function uploadModal(role,onUpload){
   const allowed=role==='Reference'||role==='Opening frame'?'image/png,image/jpeg':role==='Movement clip'?'video/mp4':'image/png,image/jpeg,audio/mpeg,audio/wav,video/mp4'
   const fields=(role==='Source'?group('Media type',select('role',['Music','Reference','Promo','Voice','Set','Source'],'Music')):'')+'<label>Choose file<input name="file" type="file" accept="'+allowed+'" required/></label><p class="storage-notice">The original stays on this computer. Supabase receives a private, checksum-verified backup when space is available.</p>'
   modalForm(role==='Movement clip'?'Import eight-second take':'Upload '+role.toLowerCase(),fields,'Upload and back up',async fd=>{
     if(role==='Movement clip'){
       const a=await api('/'+artistId()+'/shots/'+currentShot+'/import',fd);view='video';return a.backup_state==='BackedUp'?'Take imported and backed up':'Take imported locally; retry backup before approval'
     }
     fd.set('role',role==='Source'?fd.get('role'):role)
     const a=await api('/'+artistId()+'/upload',fd)
     if(onUpload)await onUpload(a)
     return a.backup_state==='BackedUp'?'Media uploaded and verified':'Media saved locally; backup needs attention'
   })
 }
 function creatorImageModal(kind){
   const fields={portrait:['Portrait','PortraitAsset'],sheet:['Character sheet','CharacterSheetAsset'],board:['Fitting board','WardrobeBoardAsset']}
   if(!hasArtistStudios()||!Object.hasOwn(fields,kind))return
   const [label,key]=fields[kind],aid=artistId(),rev=detail.artist.rev
   const options=detail.assets.filter(a=>a.mime.startsWith('image/')&&a.backup_state==='BackedUp'&&!a.archived).map(a=>[a.id,a.filename])
   const existing=options.length?group('Use an existing image',select('asset_id',[['','Choose image'],...options],detail.artist.data[key]||'')):''
   const boardNote=kind==='board'?'<p>Use three equal columns ordered Black Moto, Oxblood Satin, then Indigo Utility.</p>':''
   modalForm(label,existing+'<label>Upload PNG or JPEG<input type="file" name="file" accept="image/png,image/jpeg"/></label>'+boardNote,'Save image',async fd=>{
     let id=fd.get('asset_id'),file=fd.get('file')
     if(file?.size){
       fd.set('role',kind==='portrait'?'Reference':'Source')
       id=(await api('/'+aid+'/upload',fd)).id
     }
     if(!id)throw Error('Choose an image or upload a file.')
     await api('/'+aid+'/creator-image',{kind,asset_id:id,rev})
     return label+' saved to this artist'
   })
 }
 function play(id){
   const a=artistAsset(id)||directory.assets.find(x=>x.id===id)
   if(!a)return notify('Asset unavailable',true)
   const url=imgUrl(id)
   const player=!url?'<p>This file is archived in parts or is available only on the production computer. Use Download if a complete cloud backup exists.</p>':a.mime.startsWith('video/')?'<video controls playsinline autoplay style="width:100%" src="'+url+'"></video>':a.mime.startsWith('audio/')?'<audio controls autoplay style="width:100%" src="'+url+'"></audio>':a.mime.startsWith('image/')?'<img style="width:100%" src="'+url+'" alt="'+e(a.filename)+'"/>':'<p>Download the original file.</p>'
   modalForm(a.filename,player+'<div class="row" style="margin:12px 0">'+status(a.backup_state)+(transport.download?button('Download original','download:'+id,'small'):aHref('Download original',url+'?download=1','button small'))+'</div>','Close',async()=> '')
   $('modal').addEventListener('close',()=>{$('modalBody').replaceChildren()},{once:true})
 }
 function queue(ids){
   if(!ids.length)return
   const cents=ids.length*motionRate()
   if(!confirm('Start '+ids.length+' paid fal video render(s)? Estimated first-pass cost $'+(cents/100).toFixed(2)+'.'))return
   act(()=>api('/'+artistId()+'/generate',{ids,cents,model:motionModel,confirm:'GENERATE'}),'Render jobs queued in Supabase')
 }
 function shotAction(action,data={}){
   if(dirty&&action!=='direction'){notify('Save rehearsal changes before this action.',true);return}
   act(()=>api('/'+artistId()+'/shots/'+currentShot+'/'+action,data),'Movement updated')
 }
 screen.addEventListener('click',event=>{
   const el=event.target.closest('[data-action]');if(!el||el.disabled)return
   const [action,arg,id]=el.dataset.action.split(':')
   if(action==='save-plan')return savePlan()
   if(action==='download-plan')return downloadPlan()
   if(action==='test-edit')return testEdit()
   if(action==='astra-direct')return astraModal()
   if(action==='scene-profile')return sceneProfileModal()
   if(action==='scene-generate')return sceneGenerateModal()
   if(action==='fill-scene'){
     if(dirty)return notify('Save direction before adding drafts.',true)
     const room=Number(movementScene)
     view='frame';currentShot=detail.shots.find(s=>direction(s).room===room)?.shot_no??null
     return act(()=>api('/'+artistId()+'/shots/fill-scene',{room}),result=>result.added?result.added+' movement drafts added':'This scene already has 12 or more shots')
   }
   if(action==='duplicate-shot')return duplicateShot()
   if(action==='compare-take')return compareTake(arg)
   if(['choose-take','reject-take','delete-take'].includes(action))return versionAction(action.split('-')[0],arg)
   if(action==='delete-release-video'){
     const r=records('Releases').find(r=>r.id===Number(arg));if(!r||dirty)return notify('Save current selections before removing a video.',true)
     if(!confirm('Permanently remove this release video from Night Dial and its available storage? The saved movement selections remain. Any attached public link will be removed.'))return
     return act(()=>api('/'+artistId()+'/releases/'+r.id+'/delete-video',{rev:r.rev,confirm:'DELETE_VIDEO'}),result=>result.message)
   }
   if(action==='delete-video-asset'){
     if(!confirm('Permanently delete this video from Supabase? Download a copy first if needed.'))return
     return act(()=>api('/'+artistId()+'/assets/'+arg+'/delete-video',{confirm:'DELETE_VIDEO'}),'Video deleted from artist media')
   }
   if(action==='open-plan'){openPlan(arg);if(route.tab!=='production')location.hash=artistLink(artistId(),'production');return}
   if(action==='youtube'||action==='launch-copy'){
     if(dirty&&route.tab==='production')return notify('Save your production selections first.',true)
     const release=records('Releases').find(r=>r.id===Number(arg));if(release)return action==='youtube'?youtubeModal(release):copyModal(release)
     return
   }
   if(action==='new-artist')return recordModal('Artists',0)
   if(action==='edit-artist')return recordModal('Artists',artistId())
   if(action==='record')return recordModal(arg,Number(id))
   if(action==='website-publish'||action==='website-unpublish'){
     const release=records('Releases').find(r=>r.id===Number(arg)),publish=action==='website-publish'
     if(release&&confirm((publish?'Publish ':'Remove from the public website: ')+release.data.Title+'?'))return act(()=>api('/'+artistId()+'/releases/'+release.id+'/website',{rev:release.rev,publish}),publish?'Published to Night Dial':'Removed from website')
     return
   }
   if(action==='new-shot'){if(dirty)return notify('Save direction first.',true);return newShot()}
   if(action==='shot'){
     if(dirty&&!confirm('Discard unsaved direction changes?'))return
     dirty=false;currentShot=Number(arg);view=shotRow()?.video_asset_id||approvedTake(shotRow())?'video':'frame';paint()
     document.querySelector('.shot-editor')?.scrollIntoView({behavior:'smooth',block:'start'})
     return
   }
   if(action.startsWith('view-'))return showPreview(action.slice(5))
   if(action==='match-rehearsal-bpm'){
     const bpm=$('directionForm')?.elements.bpm,mix=rehearsalMix()
     if(mix&&bpm&&!bpm.matches(':disabled')){bpm.value=mix.recipe.bpm;bpm.dispatchEvent(new Event('input',{bubbles:true}))}
     return
   }
   if(action==='save-direction'){
     const data=Object.fromEntries(new FormData($('directionForm'))),s=shotRow(),d=direction(s)
     if(directory.hosted&&Number(data.room)===d.room&&Number(data.angle)===d.angle&&(data.scene_frame_id||null)===(s.frame_asset_id||null))delete data.scene_frame_id
     return shotAction('direction',data)
   }
   if(action==='copy-prompt'){
     if(dirty)return notify('Save direction before copying the updated prompt.',true)
     if(wardrobeReview(shotRow()))return notify('Approve an opening frame that shows the scene outfit first.',true)
     return navigator.clipboard.writeText(shotRow().prompt).then(()=>notify('Prompt copied')).catch(()=>notify('Copy the text under Actual generation prompt.',true))
   }
   if(action==='choose-frame'){
     if(dirty)return notify('Save direction before assigning a scene frame.',true)
     const s=shotRow(),d=direction(s),mapped=detail.scene_frames||[],retired=new Set([...inactiveFrameIds(detail.shots),...retiredFrameIds(s.direction)])
     const options=detail.assets.filter(a=>a.mime.startsWith('image/')&&!retired.has(a.id)&&(!directory.hosted||!mapped.some(f=>f.asset_id===a.id)||mapped.some(f=>f.asset_id===a.id&&f.room===d.room))).map(a=>[a.id,a.filename+' · '+a.backup_state])
     return modalForm(directory.hosted?'Assign frame · '+rooms[d.room][0]:'Choose opening frame',group('Artist image',select('asset_id',[['','Choose image'],...options],shotRow().frame_asset_id,true))+(directory.hosted?'<p>Confirm that the selected image depicts this scene and preserves the artist’s identity. The frame will need your approval.</p>':''),'Use image',async fd=>{await api('/'+artistId()+'/shots/'+currentShot+'/frame',Object.fromEntries(fd));view='frame';return 'Opening frame saved'})
   }
   if(action==='upload-frame')return dirty?notify('Save the scene selection before uploading its frame.',true):uploadModal('Opening frame',a=>api('/'+artistId()+'/shots/'+currentShot+'/frame',{asset_id:a.id}))
   if(action==='upload-reference')return uploadModal('Reference')
   if(action==='creator-image')return creatorImageModal(arg)
   if(action==='upload-general')return uploadModal('Source')
   if(action==='import')return uploadModal('Movement clip')
   if(action==='generate-one')return dirty?notify('Save direction first.',true):queue([currentShot])
   if(action==='generate-batch')return dirty?notify('Save direction first.',true):queue([...readySelection])
   if(action==='select-ready'){detail.shots.filter(s=>readyToRender(s)&&(filter==='All stages'||filter==='Ready')&&(movementScene==='all'||direction(s).room===Number(movementScene))).forEach(s=>readySelection.add(s.shot_no));document.querySelectorAll('[data-ready]').forEach(n=>n.checked=readySelection.has(Number(n.dataset.ready)));return updateSelections()}
   if(action==='select-approved'){detail.shots.filter(s=>approvedShot(s.shot_no)&&(productionScene==='all'||productionDirection(s).room===Number(productionScene))).forEach(s=>editSelection.add(s.shot_no));document.querySelectorAll('[data-edit]').forEach(n=>n.checked=editSelection.has(Number(n.dataset.edit)));dirty=true;return updateSelections()}
   if(action==='ready'){
     if(dirty)return notify('Save direction before approving the frame.',true)
     const s=shotRow(),key=shotWardrobeKey(s)
     if(key&&!confirm('Does this opening frame show '+outfitFor(direction(s).room).name+'?'))return
     return shotAction(action,key?{wardrobe_frame:key}:{})
   }
   if(['approve','cancel','check'].includes(action))return shotAction(action)
   if(action==='revise'&&confirm('Start a revision? Existing versions stay available and an approved take remains available in Production.'))return shotAction(action)
   if(action==='clear'&&confirm('Have you checked the previous fal request and confirmed it is safe to start over?'))return shotAction(action,{confirm:'CHECKED'})
   if(action==='retry')return act(()=>api('/'+artistId()+'/assets/'+arg+'/retry',{}),'Backup checked')
   if(action==='play')return play(arg)
   if(action==='download'&&transport.download)return transport.download(arg).catch(err=>notify(err.message,true))
   if(action==='retry-job')return act(()=>api('/'+artistId()+'/jobs/'+arg+'/retry',{}),'Backup retry queued; no new render requested')
   if(action==='cancel-job'&&confirm('Cancel this queued or running job?'))return act(()=>api('/'+artistId()+'/jobs/'+arg+'/cancel',{}),'Job cancelled')
   if(action==='change-email'&&transport.updateEmail){
     return modalForm('Change your email',field('New email address','email','','email',true)+field('Current password','current','','password',true)+'<p>Confirm the change using the messages sent to the current and new email addresses.</p>','Send confirmation links',async fd=>{
       const email=String(fd.get('email')).trim(),current=String(fd.get('current'))
       if(email.toLowerCase()===transport.profile.email.toLowerCase())throw Error('Enter a different email address.')
       return transport.updateEmail(email,current)
     })
   }
   if(action==='change-password'&&transport.updatePassword){
     return modalForm('Change your password',field('Current password','current','','password',true)+field('New password (12+ characters)','password','','password',true)+field('Confirm new password','confirm','','password',true),'Update password',async fd=>{
       return transport.updatePassword(String(fd.get('current')),String(fd.get('password')),String(fd.get('confirm')))
     })
   }
   if(action==='connect'){
     if(arg==='STABILITY_API_KEY')return modalForm('Connect Stable Audio',field('Stability Platform API key','key','','password',true)+
       '<p><a href="https://platform.stability.ai/dashboard/api-keys" target="_blank" rel="noopener noreferrer">Open Stability API keys ↗</a></p>','Verify and save',async fd=>{
       const result=await api('/settings',{name:arg,key:String(fd.get('key')).trim()})
       return `Stable Audio connected · ${result.credits.toLocaleString(undefined,{maximumFractionDigits:2})} API credits available`
     })
     return modalForm('Provider connection',field(arg==='FAL_KEY'?'fal API key':'Key or RTMP URL','key','','password',true)+(arg==='FAL_KEY'&&directory.hosted?'<p>The API key is verified before saving. Paid generation also requires fal credits.</p>':'<p>Saved securely on the production backend.</p>'),'Save connection',async fd=>{await api('/settings',{name:arg,key:String(fd.get('key')).trim()});return 'Connection saved'})
   }
   if(action==='gen-music'||action==='gen-voice'){
     const kind=action==='gen-music'?'Music':'Voice'
     return modalForm('Generate '+kind.toLowerCase(),field('Prompt','prompt','','notes',true)+(kind==='Voice'?field('Voice ID','voice_id',detail.artist.data.VoiceID||'','text',true):'')+'<p>This uses paid ElevenLabs credits. Music creates a 30-second track.</p>'+field('Type GENERATE to authorize','confirm','','text',true),'Generate',async fd=>{
       if(fd.get('confirm')!=='GENERATE')throw Error('Type GENERATE to authorize this provider request.')
       await api('/'+artistId()+'/produce',{...Object.fromEntries(fd),action:kind});return 'Production queued'
     })
   }
   if(action==='schedule'){
     const approved=records('Releases').filter(r=>r.data.Status==='Approved'&&detail.release_assets.some(a=>a.release_id===r.id&&a.purpose==='video'))
     if(!approved.length)return notify('Approve a release with documented rights first.',true)
     return modalForm('Schedule broadcast',group('Approved release',select('release_id',approved.map(r=>[r.id,r.data.Title]),approved[0].id,true))+group('Platform',select('platform',directory.hosted?['YouTube','Twitch']:directory.connected,directory.hosted?'YouTube':directory.connected[0]))+field('Local date and time','due','','datetime-local',true)+field(directory.hosted?'Type SCHEDULE to save the plan':'Type BROADCAST to authorize','confirm','','text',true)+(directory.hosted?'<p>This saves the schedule in Supabase. A managed encoder must be connected before streaming.</p>':'<p>The private production computer must remain on and connected.</p>'),'Schedule',async fd=>{
       const x=Object.fromEntries(fd);if(x.confirm!==(directory.hosted?'SCHEDULE':'BROADCAST'))throw Error(directory.hosted?'Type SCHEDULE to save the plan.':'Type BROADCAST to authorize.');x.confirm='BROADCAST'
       x.due=new Date(x.due).toISOString();await api('/'+artistId()+'/broadcast',x);return directory.hosted?'Schedule saved; encoder connection required':'Broadcast scheduled'
     })
   }
 })
 function updateSelections(){
   if($('batchCount'))$('batchCount').textContent=readySelection.size+' ready selected'+(['manual','astra'].includes(motionModel)?' · rehearsal / import':' · $'+(readySelection.size*motionRate()/100).toFixed(2))
   const generate=document.querySelector('[data-action="generate-batch"]');if(generate)generate.disabled=!motionEnabled()||!readySelection.size||[...readySelection].some(id=>!readyToRender(detail.shots.find(s=>s.shot_no===id)))
   const form=$('setForm'),seconds=Number(form?.elements.seconds.value||3600),max=Math.floor(seconds/(seconds===3600?8:4))
   if($('editCount')){const scenes=new Set([...editSelection].map(id=>detail.shots.find(s=>s.shot_no===id)).filter(Boolean).map(s=>productionDirection(s).room));$('editCount').textContent=editSelection.size+' selected in edit order'+(scenes.size?' · '+scenes.size+(scenes.size===1?' scene':' scenes'):'')+(editSelection.size>max?' · select up to '+max+' for this length':'')}
   const plan=currentPlan(),locked=plan&&planActive(plan.id),submit=form?.querySelector('[type=submit]'),renderer=form?.elements.renderer?.value
   if(submit){
     submit.disabled=editSelection.size<2||!form.elements.audio_id.value||editSelection.size>max||![...editSelection].every(approvedShot)||(directory.hosted&&(!plan||dirty||locked||renderer==='manual'||(renderer==='fal'&&!directory.fal)))
     submit.textContent=renderer==='ffmpeg'?'Render in this browser':'Render selected clips'
     $('assemblyHelp').textContent=renderer==='ffmpeg'?'Use Astra in Movement Studio to direct takes. FFmpeg assembles approved takes and music in this tab. Save your selections before rendering.':'Save your selections while you prepare movements. Render once the selected takes are approved and the music is ready. Premiere masters are downloaded and uploaded to YouTube.'
   }
   const save=form?.querySelector('[data-action="save-plan"]');if(save)save.disabled=!!locked||editSelection.size>max
   const test=form?.querySelector('[data-action="test-edit"]');if(test)test.disabled=!plan||dirty||!editSelection.size||!imgUrl(form.elements.audio_id.value)||editSelection.size>max
 }
 screen.addEventListener('change',event=>{
   const n=event.target
   if(n.dataset.ready){if(n.checked)readySelection.add(Number(n.dataset.ready));else readySelection.delete(Number(n.dataset.ready));updateSelections()}
   else if(n.dataset.edit){if(n.checked)editSelection.add(Number(n.dataset.edit));else editSelection.delete(Number(n.dataset.edit));dirty=true;updateSelections()}
   else if(n.name==='plan_id')openPlan(n.value)
   else if(n.name==='motion_model'){if(dirty){n.value=motionModel;return notify('Save direction before changing the video model.',true)}motionModel=n.value;paint()}
   else if(n.name==='rehearsal_mix'){rehearsalMixId=n.value;showPreview('3d')}
   else if(n.name==='filter'){if(dirty){n.value=filter;notify('Save direction before filtering.',true);return}filter=n.value;paint()}
   else if(n.name==='movement_scene'){if(dirty){n.value=movementScene;notify('Save direction before filtering.',true);return}movementScene=n.value;if(movementScene!=='all'&&direction(shotRow()||{direction:{}}).room!==Number(movementScene)){const match=detail.shots.find(s=>direction(s).room===Number(movementScene));if(match){currentShot=match.shot_no;view='frame'}}paint()}
   else if(n.name==='production_scene'){productionScene=n.value;document.querySelectorAll('[data-production-room]').forEach(card=>card.hidden=productionScene!=='all'&&card.dataset.productionRoom!==productionScene);updateSelections()}
   else if(n.name==='audio_id'||n.name==='seconds'){dirty=true;updateSelections()}
 })
 window.addEventListener('hashchange',()=>{
   if(route?.tab==='music'&&working){notify('Wait for the current music task to finish before leaving.',true);history.replaceState(null,'',artistLink(route.aid,route.tab));return}
   if(dirty&&!confirm('Discard unsaved studio changes?')){history.replaceState(null,'',artistLink(route.aid,route.tab));return}
   dirty=false;load(true)
 })
 setInterval(async()=>{
   if(working||dirty||modal.open||route?.page!=='artist'||route?.tab==='music'||!detail||$('rehearsalAudio')?.paused===false)return
   try{
     const next=await api('/'+route.aid)
     const prev=JSON.stringify([detail.shots.map(s=>[s.shot_no,s.state,s.video_asset_id,s.issue]),detail.jobs.map(j=>[j.id,j.state,j.result_asset_id])])
     const current=JSON.stringify([next.shots.map(s=>[s.shot_no,s.state,s.video_asset_id,s.issue]),next.jobs.map(j=>[j.id,j.state,j.result_asset_id])])
     if(prev!==current&&!dirty&&!(document.querySelector('video')&&!document.querySelector('video').paused))await load(false)
   }catch{/* Reconnect on the next refresh; keep the current view. */}
 },10000)
 load()
}
