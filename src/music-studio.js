import {loopSamples,musicMasterSuffix,musicRate,musicState,readMusicRecipe} from '../supabase/functions/_shared/music-recipe.ts'

const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const clock=seconds=>{const centiseconds=Math.round(seconds*100);return `${Math.floor(centiseconds/6000)}:${((centiseconds%6000)/100).toFixed(2).padStart(5,'0')}`}
const action=(label,name,style='')=>`<button type="button" data-music="${name}" class="${style}">${label}</button>`

function deleteAudioButton(asset){
  if(!asset)return ''
  const linked=asset.shared_source, deleting=asset.backup_state==='Deleting'
  const label=deleting?'Retry deletion':linked?'Remove link':'Delete'
  return `<button type="button" class="small audio-delete" data-delete-audio="${escape(asset.id)}" data-audio-artist="${escape(asset.artist_id)}"
    data-audio-name="${escape(asset.filename)}" data-audio-mode="${linked?'unlink':'delete'}" aria-label="${label} ${escape(asset.filename)}${linked?' from this artist':' from Supabase'}">${label}</button>`
}

function sourceRow(asset,track){
  const label=escape(asset.filename),id=escape(asset.id)
  if(asset.backup_state==='Deleting')return `<div class="music-library-row"><span>${label} · Deletion pending</span>${deleteAudioButton(asset)}</div>`
  return `<div class="music-source"><label><input type="checkbox" name="source" value="${id}" ${track?'checked':''}/> <span>${label}</span></label>
  <label class="music-level"><span>Level (dB)</span><input type="number" data-level="${id}" min="-30" max="0" step="1" value="${track?.db??0}" aria-label="Level for ${label}" ${track?'':'disabled'}/></label>
  <div class="actions"><button type="button" data-audition="${id}" class="small">Listen</button>${deleteAudioButton(asset)}</div></div>`
}

export function musicStudio(artist,assets,mediaUrl,productionUrl,stableAudio){
  const state=musicState(artist.data),recipe=state.draft?.recipe,tracks=new Map(recipe?.tracks.map(track=>[track.id,track]))
  const audio=assets.filter(a=>['Source','Music'].includes(a.media_role)&&a.mime.startsWith('audio/')&&['BackedUp','Deleting'].includes(a.backup_state))
  const sources=audio.filter(a=>!a.filename.endsWith(musicMasterSuffix))
  const candidate=state.draft?.assetId,approved=state.approved.some(mix=>mix.assetId===candidate)
  const byId=new Map(audio.map(a=>[a.id,a]))
  const discarded=audio.filter(a=>a.filename.endsWith(musicMasterSuffix)&&a.id!==candidate&&!state.approved.some(mix=>mix.assetId===a.id))
  const player=(id,label)=>mediaUrl(id)?`<audio controls preload="none" aria-label="${escape(label)}" src="${escape(mediaUrl(id))}"></audio>`:''
  return `<section id="musicStudio" aria-labelledby="musicHeading">
    <div class="section-title"><div><h2 id="musicHeading">Music Studio</h2><p>Generate or import audio for ${escape(artist.data.Name)}.</p></div></div>
    <div class="two music-workbench">
      <section class="panel"><h3>Audio sources</h3>
        <details id="stableAudioPanel" class="music-provider"><summary>Generate with Stable Audio</summary>
          ${stableAudio?.connected?`<label>Source title<input id="stableTitle" maxlength="80" autocomplete="off"/></label>
          <label>Music prompt<textarea id="stablePrompt" maxlength="1600" rows="3" placeholder="Soulful deep house, warm bass, swung percussion…"></textarea></label>
          <label>Duration (seconds)<input id="stableSeconds" type="number" min="1" max="360" step="1" value="32"/></label>
          <div class="actions">${action(`Generate · ${stableAudio.credits} credits`,'stable-generate','primary')}<small>Uses the BPM from Loop and mix</small></div>
          <output id="stableAudioStatus" class="message" role="status"></output>`:`<p><a class="button small" href="#settings">Connect in Settings</a></p>`}
        </details>
        <div id="stableAudioJobs" class="music-provider-jobs" hidden></div>
        <label>Import WAV or MP3<input id="musicFiles" type="file" accept=".wav,.mp3,audio/wav,audio/mpeg" multiple/></label>
        <div class="actions">${action('Upload audio','import','small')}<small>48 MB per file</small></div>
        <p class="music-source-note">Select one mix or up to eight stems with a common start.</p>
        <div id="musicSources">${sources.map(a=>sourceRow(a,tracks.get(a.id))).join('')}</div>
        <audio id="musicSourcePlayer" controls preload="none" aria-label="Source preview" hidden></audio>
        <details id="musicLibrary" class="music-provider" open><summary>Shared audio library</summary>
          <p class="music-source-note">Import downloads from <a href="https://stableaudio.com/" target="_blank" rel="noopener noreferrer">Stable Audio ↗</a> to use them across Night Dial.</p>
          <div id="musicLibraryItems" class="music-library-items"></div>
          <div class="actions">${action('Refresh library','library-refresh','small')}<button type="button" data-music="library-more" class="small" hidden>Load more</button></div>
          <output id="musicLibraryStatus" class="message" role="status"></output>
        </details>
      </section>
      <section class="panel"><h3>Loop and mix</h3>
        <label>Mix title<input id="musicTitle" value="${escape(recipe?.title||'')}" maxlength="100" required/></label>
        <div class="music-timing">
          <label>BPM<input id="musicBpm" type="number" min="60" max="180" step="1" value="${recipe?.bpm??120}" required/></label>
          <label>Loop in (sec)<input id="musicIn" type="number" min="0" max="3600" step="0.001" value="${recipe?.start??0}" required/></label>
          <label>Bars in 4/4<input id="musicBars" type="number" min="1" max="64" step="1" value="${recipe?.bars??8}" required/></label>
        </div>
        <p>Loop out <output id="musicOut"></output></p>
        <div class="actions music-actions">${action('Save draft','save','small')}${action('Preview loop','preview','small')}${action('Build 1-hour mix','build','primary')}</div>
        <audio id="musicLoopPlayer" controls loop preload="none" aria-label="Loop preview" hidden></audio>
        <p class="storage-notice">Keep this tab open while the mix builds and backs up.</p>
      </section>
    </div>
    <output id="musicStatus" class="message music-status" role="status" aria-live="polite"></output>
    <section id="musicReview" class="panel music-review" ${candidate&&!approved?'':'hidden'}><h3>Review one-hour mix</h3>
      <p>${escape(recipe?.title||'')} · ${recipe?.bpm??''} BPM · 60:00</p>${player(candidate,'One-hour mix awaiting approval')}
      <div class="actions">${action('Approve mix','approve','primary')}${deleteAudioButton(byId.get(candidate))}</div>
    </section>
    ${state.approved.length?`<section class="panel music-review"><div class="row"><h3>Approved soundtracks</h3><a class="button small" href="${escape(productionUrl)}">Open Production</a></div>
      ${state.approved.map(mix=>`<div class="music-master"><div class="row"><p><strong>${escape(mix.recipe.title)}</strong> · ${mix.recipe.bpm} BPM · 60:00</p>${deleteAudioButton(byId.get(mix.assetId))}</div>${player(mix.assetId,mix.recipe.title)}</div>`).join('')}</section>`:''}
    ${discarded.length?`<section class="panel music-review"><h3>Unused mix renders</h3>${discarded.map(a=>`<div class="music-library-row"><span>${escape(a.filename)}</span>${deleteAudioButton(a)}</div>`).join('')}</section>`:''}
  </section>`
}

export function mountMusicStudio(root,{artist,api,mediaUrl,loadAsset,onDirty,onBusy,onSaved,refresh,stableAudio,isDirty=()=>false}){
  const get=id=>root.querySelector(`#${id}`)
  const status=get('musicStatus'),sources=get('musicSources'),loopPlayer=get('musicLoopPlayer'),sourcePlayer=get('musicSourcePlayer')
  const library=get('musicLibrary')
  const abort=new AbortController()
  let record=artist,busy=false,renderer=null,previewUrl='',prepared=null,stableTimer,stableInProgress=false,stableRequest
  let libraryItems=[],libraryNext=null,libraryLoading=false
  const tell=text=>{if(!abort.signal.aborted)status.textContent=text}
  const beforeLeaving=event=>{if(busy){event.preventDefault();event.returnValue=''}}
  window.addEventListener('beforeunload',beforeLeaving)
  const timing=()=>({bpm:get('musicBpm').valueAsNumber,start:get('musicIn').valueAsNumber,bars:get('musicBars').valueAsNumber})
  const recipe=(allowEmpty=false)=>readMusicRecipe({title:get('musicTitle').value,...timing(),tracks:[...sources.querySelectorAll('input[name=source]:checked')].map(input=>({id:input.value,db:input.closest('.music-source').querySelector('[data-level]').valueAsNumber}))},allowEmpty)
  const state=()=>musicState(record.data)
  const draftMatches=()=>{try{return JSON.stringify(recipe(true))===JSON.stringify(state().draft?.recipe)}catch{return false}}
  function resetPreview(){
    loopPlayer.pause();loopPlayer.removeAttribute('src');loopPlayer.hidden=true
    if(previewUrl)URL.revokeObjectURL(previewUrl)
    previewUrl=''
  }
  function sync(){
    const {bpm,start,bars}=timing(),end=start+loopSamples({bpm,bars})/musicRate
    get('musicOut').textContent=Number.isFinite(end)&&end>=0?clock(end):'—'
    for(const input of sources.querySelectorAll('input[name=source]'))input.closest('.music-source').querySelector('[data-level]').disabled=busy||!input.checked
    const unchanged=draftMatches(),candidate=state().draft?.assetId
    get('musicReview').hidden=!unchanged||!candidate||state().approved.some(mix=>mix.assetId===candidate)
    const approve=root.querySelector('[data-music=approve]')
    if(approve)approve.disabled=busy||!mediaUrl(candidate)
    root.querySelector('[data-music=build]').disabled=busy||(unchanged&&!!candidate&&!!mediaUrl(candidate))
    root.querySelector('[data-music=save]').disabled=busy||unchanged
    const generate=root.querySelector('[data-music=stable-generate]')
    if(generate)generate.disabled=busy||stableInProgress
  }
  function setBusy(value){
    busy=value;onBusy(value)
    for(const el of root.querySelectorAll('input,textarea,button'))el.disabled=value
    sync()
  }
  async function save(value){
    record=await api(`/${artist.id}/music`,{action:'save',rev:record.rev,recipe:value})
    onSaved(record);onDirty(false)
  }
  async function make(value,forMaster){
    tell('Loading audio editor…')
    const {createMusicRenderer}=await import('./music-render.js')
    if(abort.signal.aborted)return null
    renderer=createMusicRenderer()
    try{
      await renderer.prepare(value,id=>loadAsset(id,abort.signal),tell)
      if(forMaster){tell('Encoding the one-hour soundtrack…');return await renderer.master()}
      return await renderer.preview()
    }finally{renderer?.close();renderer=null}
  }
  const upload=(file,purpose)=>{
    const body=new FormData();body.set('file',file);body.set('role','Source')
    if(purpose)body.set('purpose',purpose)
    return api(`/${artist.id}/upload`,body)
  }
  const addSource=asset=>{
    if(asset.backup_state!=='BackedUp'||sources.querySelector(`input[value="${asset.id}"]`))return false
    sources.insertAdjacentHTML('afterbegin',sourceRow(asset));return true
  }
  function paintLibrary(){
    get('musicLibraryItems').innerHTML=libraryItems.length?libraryItems.map(a=>`<div class="music-library-row"><div><strong>${escape(a.filename)}</strong><small>${escape(a.artist_name||'Night Dial')}</small></div><div class="actions">
      ${a.url?`<button type="button" class="small" data-audition="${escape(a.id)}">Listen</button>`:''}
      ${a.backup_state==='Deleting'?'<small>Deletion pending</small>':a.in_studio?'<small>In this studio</small>':`<button type="button" class="small" data-library-use="${escape(a.id)}">Add to this artist</button>`}${deleteAudioButton(a)}
      </div></div>`).join(''):'<p class="music-source-note">Upload audio to start this library.</p>'
    library.querySelector('[data-music=library-more]').hidden=libraryNext===null
  }
  async function loadLibrary(append=false){
    if(libraryLoading||abort.signal.aborted||(append&&libraryNext===null))return
    libraryLoading=true
    const info=get('musicLibraryStatus');info.textContent='Loading audio…'
    try{
      const {assets,next_offset}=await api(`/${artist.id}/music-library`,{action:'list',offset:append?libraryNext:0})
      if(abort.signal.aborted)return
      libraryItems=append?[...libraryItems,...assets]:assets
      libraryNext=next_offset
      paintLibrary();info.textContent=''
    }catch(error){if(!abort.signal.aborted)info.textContent=error.message}
    finally{libraryLoading=false}
  }
  library?.addEventListener('toggle',()=>{if(library.open)void loadLibrary()})
  const tellStable=text=>{if(!abort.signal.aborted&&get('stableAudioStatus'))get('stableAudioStatus').textContent=text}
  async function pollStableAudio(){
    clearTimeout(stableTimer)
    if(abort.signal.aborted)return
    if(busy){stableTimer=setTimeout(pollStableAudio,4000);return}
    try{
      const {jobs,assets}=await api(`/${artist.id}/stable-audio`,{action:'status'})
      if(abort.signal.aborted)return
      stableInProgress=jobs.some(job=>['Queued','Submitting','Rendering','Downloading'].includes(job.state))
      const area=get('stableAudioJobs')
      area.hidden=!jobs.length
      area.innerHTML=jobs.slice(0,4).map(job=>`<p><strong>${escape(job.title)}</strong> · ${escape(job.message||(job.state==='Queued'?'Queued for Stable Audio':job.state))}</p>`).join('')
      if(assets.map(addSource).includes(true)&&library?.open)void loadLibrary()
      if(stableInProgress)stableTimer=setTimeout(pollStableAudio,12000)
      sync()
    }catch(error){tellStable(error.message);if(!abort.signal.aborted&&stableInProgress)stableTimer=setTimeout(pollStableAudio,15000)}
  }
  async function generateSource(){
    const title=get('stableTitle').value.trim(),prompt=get('stablePrompt').value.trim(),seconds=get('stableSeconds').valueAsNumber,bpm=timing().bpm
    if(!title||!prompt||!Number.isInteger(seconds)||seconds<1||seconds>360||!Number.isInteger(bpm)||bpm<60||bpm>180){
      tellStable('Enter a title, prompt, duration of 1–360 seconds and BPM of 60–180.');return
    }
    if(!confirm(`Submit one Stable Audio generation for ${stableAudio.credits} Stability API credits?`))return
    const fingerprint=JSON.stringify([title,prompt,seconds,bpm])
    if(stableRequest?.fingerprint!==fingerprint)stableRequest={fingerprint,id:crypto.randomUUID()}
    setBusy(true);tellStable('Queuing generation…')
    try{
      await api(`/${artist.id}/stable-audio`,{action:'generate',title,prompt,seconds,bpm,request_id:stableRequest.id,credits:stableAudio.credits,confirm:'GENERATE_STABLE_AUDIO'})
      stableRequest=null;stableInProgress=true;tellStable('')
    }catch(error){tellStable(error.message)}
    finally{if(!abort.signal.aborted){setBusy(false);await pollStableAudio()}}
  }
  root.addEventListener('input',event=>{
    if(event.target===get('musicFiles')||event.target.closest?.('#stableAudioPanel'))return
    onDirty(!draftMatches());prepared=null;resetPreview();sync()
  })
  root.addEventListener('click',async event=>{
    const button=event.target.closest('button'),task=button?.dataset.music
    if(!button||busy)return
    if(button.dataset.deleteAudio){
      const {deleteAudio,audioArtist,audioName,audioMode}=button.dataset,unlink=audioMode==='unlink'
      const message=unlink?`Remove “${audioName}” from this artist? The shared backup will stay in the library.`:
        `Permanently delete “${audioName}” from Supabase and remove its links across Night Dial?`
      if(!confirm(message+(isDirty()?' Unsaved Music Studio edits will be cleared.':'')))return
      setBusy(true);sourcePlayer.pause();resetPreview();tell('Removing audio…')
      try{
        await api(`/${audioArtist||artist.id}/assets/${deleteAudio}/delete-audio`,{confirm:unlink?'UNLINK_AUDIO':'DELETE_AUDIO'})
        if(!abort.signal.aborted)await refresh(unlink?'Audio link removed from this artist.':'Audio deleted from Supabase.')
      }catch(error){tell(error.message)}
      finally{if(!abort.signal.aborted)setBusy(false)}
      return
    }
    if(button.dataset.audition){
      const url=mediaUrl(button.dataset.audition)
      if(!url)return tell('This file is stored in parts. Select it and preview your loop to listen.')
      loopPlayer.pause();sourcePlayer.src=url;sourcePlayer.hidden=false;sourcePlayer.play().catch(()=>{});return
    }
    if(button.dataset.libraryUse){
      setBusy(true)
      const info=get('musicLibraryStatus');info.textContent='Adding track…'
      try{
        const asset=await api(`/${artist.id}/music-library`,{action:'use',asset_id:button.dataset.libraryUse})
        if(abort.signal.aborted)return
        addSource(asset)
        libraryItems=libraryItems.map(item=>item.id===button.dataset.libraryUse?{...item,in_studio:true}:item)
        paintLibrary();info.textContent='Added to Audio sources.'
      }catch(error){if(!abort.signal.aborted)info.textContent=error.message}
      finally{if(!abort.signal.aborted)setBusy(false)}
      return
    }
    if(!task)return
    if(task==='library-refresh')return loadLibrary()
    if(task==='library-more')return loadLibrary(true)
    if(task==='stable-generate')return generateSource()
    setBusy(true)
    try{
      if(task==='import'){
        const picker=get('musicFiles'),files=[...picker.files]
        if(!files.length)throw Error('Choose WAV or MP3 audio to upload.')
        picker.value=''
        let count=0,duplicates=0
        const issues=[]
        for(const file of files){
          if(abort.signal.aborted)return
          if(!/^.+\.(wav|mp3)$/i.test(file.name)||file.size<1||file.size>48_000_000){issues.push(`${file.name}: Choose a WAV or MP3 up to 48 MB.`);continue}
          tell(`Backing up ${file.name}…`)
          try{const asset=await upload(file);addSource(asset);count++}
          catch(error){
            if(error.code==='DUPLICATE_AUDIO')duplicates++
            issues.push(`${file.name}: ${error.message}`)
          }
        }
        tell([`${count} ${count===1?'source':'sources'} backed up.`,duplicates?`${duplicates} ${duplicates===1?'duplicate':'duplicates'} skipped.`:'',...issues].filter(Boolean).join('\n'))
        if(library?.open)void loadLibrary()
        return
      }
      const value=recipe(task==='save')
      if(task==='save'){await save(value);tell('Draft saved.');return}
      if(task==='preview'){
        sourcePlayer.pause();resetPreview()
        const file=await make(value,false)
        if(!file||abort.signal.aborted)return
        previewUrl=URL.createObjectURL(new Blob([file],{type:'audio/wav'}))
        loopPlayer.src=previewUrl;loopPlayer.hidden=false;loopPlayer.play().catch(()=>{})
        tell('Loop ready to audition.');return
      }
      if(task==='build'){
        await save(value)
        if(!prepared?.file){
          const data=await make(value,true)
          if(!data||abort.signal.aborted)return
          const title=value.title.replace(/[^\w.-]+/g,'-').slice(0,70)
          prepared={file:new File([data],`${title||'mix'}${musicMasterSuffix}`,{type:'audio/mpeg'})}
        }
        tell('Backing up the one-hour mix…')
        prepared.asset??=await upload(prepared.file,'music-master')
        record=await api(`/${artist.id}/music`,{action:'attach',rev:record.rev,asset_id:prepared.asset.id})
        onSaved(record)
        if(!abort.signal.aborted)await refresh('One-hour mix ready for your review.')
      }
      if(task==='approve'&&draftMatches()){
        record=await api(`/${artist.id}/music`,{action:'approve',rev:record.rev,asset_id:state().draft.assetId,confirm:'APPROVE_MIX'})
        onSaved(record)
        if(!abort.signal.aborted)await refresh('Soundtrack approved and available in Production.')
      }
    }catch(error){tell(error instanceof Error?error.message:String(error))}
    finally{if(!abort.signal.aborted)setBusy(false)}
  })
  sync()
  if(library?.open)void loadLibrary()
  if(stableAudio?.connected)void pollStableAudio()
  return ()=>{clearTimeout(stableTimer);window.removeEventListener('beforeunload',beforeLeaving);abort.abort();renderer?.close();renderer=null;resetPreview();onBusy(false)}
}
