import plan from './sol-plan.json'

export function production() {
  const $ = id => document.getElementById(id)
  const tiles = [...$('tiles').querySelectorAll('article')]
  const selected = new Set(), edit = new Set()
  let exportJob = null
  const money = cents => '$' + (cents / 100).toFixed(2)
  let library = [], current = 1, api = false, rate = 128, busy = false
  let dirty = false, lastMedia = '', showingVideo = false
  const active = () => library.find(s => s.id === current)
  const endpoint = (id, kind) => '/api/movements/' + id + '/' + kind
  async function request(path, data, raw = false) {
    const options = data === undefined ? {} : {
      method: 'POST', headers: {'X-Studio':'owner','Content-Type':raw ? 'application/octet-stream' : 'application/json'},
      body:raw ? data : JSON.stringify(data)
    }
    const response = await fetch('/api/movements' + path, options)
    if (response.status === 401) throw Error('Your session has expired. Sign in again from Admin.')
    if (!response.ok) throw Error({400:'Check your input.',409:'This action is unavailable for the current status or connection.',422:'The video must be a valid MP4 at least eight seconds long.'}[response.status] || 'Request failed. Please try again.')
    return response.json()
  }
  function notice(message) { $('notice').textContent = message }
  function media() {
    const shot = active()
    if (!shot) return
    const key = [current, shot.frame, shot.file, shot.video].join(':')
    if (lastMedia !== key) {
      $('still').src = shot.frame ? endpoint(current,'frame')+'?v='+Date.now() : '/sol.png'
      if (shot.video) $('result').src = endpoint(current,'video')+'?v='+Date.now()
      else $('result').removeAttribute('src')
      $('download').href = endpoint(current,'frame')
      $('download').hidden = !shot.frame
      lastMedia = key
    }
    $('result').hidden = !showingVideo || !shot.video
    $('still').hidden = !$('result').hidden
    $('kind').textContent = !$('result').hidden ? 'RENDERED CLIP' : shot.frame ? 'OPENING FRAME' : 'REFERENCE • FRAME NEEDED'
    if ($('result').hidden) $('result').pause()
  }
  function paint() {
    const shot = active()
    if (!shot) return
    const spec = plan[current - 1]
    const draft = shot.state === 'Draft', ready = shot.state === 'Ready'
    const editable = current >= 3 && (draft || ready)
    $('shotTitle').textContent = spec.label
    $('direction').textContent = spec.location+' · '+spec.action
    $('position').textContent = 'SHOT '+String(current).padStart(2,'0')+' / 36 · '+shot.state.toUpperCase()
    if (!dirty) $('instructions').value = shot.prompt
    $('instructions').disabled = !editable || busy
    $('savePrompt').disabled = !editable || !dirty || busy
    const enable = (id, allowed) => { $(id).hidden = !allowed; $(id).disabled = busy || !allowed }
    enable('mark',current >= 3 && draft && shot.frame && !dirty)
    enable('approve',shot.state === 'Review')
    enable('revise',current >= 3 && ['Review','Approved'].includes(shot.state))
    enable('cancel',shot.state === 'Queued')
    enable('check',shot.state === 'Check provider' && shot.submitted)
    enable('clear',shot.state === 'Check provider')
    $('generate').disabled = !ready || !api || dirty || busy
    $('generate').textContent = 'Generate shot · '+money(rate)
    $('generateArea').hidden = !editable
    $('watchShot').disabled = !shot.video
    $('replace').hidden = !editable
    $('newFrame').disabled = !editable || busy
    $('importShot').disabled = current <= 2 || !['Ready','Draft','Check provider'].includes(shot.state) || busy
    $('manual').hidden = current <= 2 || !['Ready','Draft','Check provider'].includes(shot.state)
    $('connectionTitle').textContent = api ? 'Paid fal API • connected' : 'Connect paid fal API'
    $('progress').textContent = library.filter(s=>s.state==='Approved').length+' / 36 approved · '+library.filter(s=>s.frame).length+' frames'
    for (const tile of tiles) {
      const s = library[Number(tile.dataset.id)-1]
      const picture = tile.querySelector('img')
      if (s.frame && !picture.getAttribute('src')) picture.src=endpoint(s.id,'frame')
      if (!s.frame) picture.removeAttribute('src')
      tile.querySelector('.state').textContent = s.state
      tile.classList.toggle('selected',s.id===current)
      tile.hidden = ($('setting').value && plan[s.id-1].location!==$('setting').value) ||
        ($('state').value && s.state!==$('state').value)
      const box = tile.querySelector('input')
      box.disabled = !['Ready','Approved'].includes(s.state) || busy
      if(s.state!=='Ready') selected.delete(s.id)
      if(s.state!=='Approved') edit.delete(s.id)
      box.checked = selected.has(s.id) || edit.has(s.id)
    }
    $('batch').disabled = !api || !selected.size || dirty || busy
    $('cost').textContent = selected.size+' selected · estimated '+money(selected.size*rate)
    $('allReady').disabled = busy
    $('readyVisible').disabled = busy || dirty || !tiles.some(t=>!t.hidden && library[Number(t.dataset.id)-1].state==='Draft' && library[Number(t.dataset.id)-1].frame)
    $('exportCount').textContent = edit.size+' approved clips selected for edit'
    $('previewExport').disabled = $('hourExport').disabled = busy || edit.size<2 || !!exportJob
    $('allApproved').disabled = busy
    media()
  }
  async function refresh() {
    const data = await request('')
    library = data.shots
    api = data.api
    rate = data.rate
    paint()
  }
  async function run(action, message) {
    if (busy) return
    busy = true
    paint()
    try {
      await action()
      dirty = false
      await refresh()
      notice(message)
    } catch (e) { notice(e.message) }
    finally { busy=false; paint() }
  }
  function choose(id) {
    if (busy || (dirty && !confirm('Discard unsaved motion instructions?'))) return
    current = id
    dirty = false
    showingVideo = !!active()?.video
    notice(active()?.issue || '')
    paint()
  }
  const mutate = (action, body = {}, msg = 'Saved') =>
    run(()=>request('/'+current+'/'+action,body),msg)
  function start(ids) {
    const cents = ids.length * rate
    if (!ids.length || !confirm('Start '+ids.length+' paid fal video render(s)? Estimated first-pass cost '+money(cents)+'.')) return
    run(()=>request('/generate',{ids,cents,confirm:'GENERATE'}),'Queued for generation. Leave the private studio server running.')
  }
  tiles.forEach(tile => {
    const id = Number(tile.dataset.id)
    tile.querySelector('.tile').onclick = () => {choose(id); $('viewer').scrollIntoView({behavior:'smooth',block:'start'})}
    tile.querySelector('input').onchange = e => {
      const target=library[id-1].state==='Approved' ? edit : selected
      if (e.target.checked) target.add(id)
      else target.delete(id)
      paint()
    }
  })
  $('advance').onclick = ()=>choose(current%36+1)
  $('first').onclick = ()=>{showingVideo=false;media()}
  $('watchShot').onclick = ()=>{showingVideo=true;media();$('result').play().catch(()=>{})}
  $('rehearse').onclick = ()=>{window.dispatchEvent(new CustomEvent('nd-shot',{detail:current}));document.getElementById('rehearsalStage').scrollIntoView({behavior:'smooth'})}
  $('instructions').oninput = ()=>{dirty=true;paint()}
  $('copyShot').onclick = async()=>{try{await navigator.clipboard.writeText($('instructions').value);notice('Prompt copied.')}catch{notice('Select and copy the instructions manually.')}}
  $('savePrompt').onclick = ()=>mutate('save',{prompt:$('instructions').value},'Prompt saved. Review the frame before approving.')
  $('mark').onclick = ()=>mutate('ready',{},'Opening frame approved and ready for generation.')
  $('approve').onclick = ()=>mutate('approve',{},'Clip approved.')
  $('revise').onclick = ()=>{if(confirm('Return this shot to draft for a new take?')) mutate('revise',{},'Draft restored. Previous video remains in Assets.')}
  $('cancel').onclick = ()=>mutate('cancel',{},'Removed from the queue.')
  $('check').onclick = ()=>mutate('check',{},'Checking the existing request.')
  $('clear').onclick = ()=>{if(confirm('Have you checked fal history and confirmed that the previous job cannot be recovered?')) mutate('clear',{confirm:'CHECKED'},'Review the shot before resubmitting.')}
  $('generate').onclick = ()=>start([current])
  $('readyVisible').onclick = ()=>{
    const ids=tiles.filter(t=>!t.hidden).map(t=>Number(t.dataset.id))
      .filter(id=>library[id-1].state==='Draft' && library[id-1].frame)
    if(!ids.length || !confirm('Approve '+ids.length+' visible opening frames for generation? This does not order videos.')) return
    run(async()=>{for(const id of ids){await request('/'+id+'/ready',{});selected.add(id)}},'Frames approved and selected. Review the total before starting a paid batch.')
  }
  $('allReady').onclick = ()=>{
    const visible = tiles.filter(t=>!t.hidden).map(t=>Number(t.dataset.id))
    for (const s of library) if(s.state==='Ready' && visible.includes(s.id)) selected.add(s.id)
    paint()
  }
  $('batch').onclick = ()=>start([...selected])
  $('allApproved').onclick = ()=>{
    for (const s of library) if(s.state==='Approved' && s.video) edit.add(s.id)
    paint()
  }
  function exportSet(seconds) {
    if (!confirm('Create a '+(seconds===3600?'one-hour set':'60-second preview')+' from '+edit.size+' selected approved clips? Clips will repeat to fill the running time.')) return
    run(async()=>{
      const data=await request('/export',{ids:[...edit],seconds})
      exportJob=data.job
      $('exportStatus').textContent='Rendering export. You can follow progress in Admin → Production.'
    },'Export queued.')
  }
  $('previewExport').onclick = ()=>exportSet(60)
  $('hourExport').onclick = ()=>exportSet(3600)
  async function pollExport(){
    if(!exportJob) return
    const response=await fetch('/api/state')
    if(!response.ok)return
    const row=(await response.json()).jobs.find(j=>j.id===exportJob)
    if(!row)return
    $('exportStatus').textContent='Export · '+row.state
    if(row.state==='Done'){
      const link=document.createElement('a')
      link.href='/api/files/'+row.result
      link.textContent=' · Download MP4'
      $('exportStatus').append(link)
    }
    if(!['Queued','Running'].includes(row.state)){exportJob=null;paint()}
  }
  $('setting').onchange = paint
  $('state').onchange = paint
  $('connect').onclick = ()=>run(async()=>{
    await request('/key',{key:$('apiKey').value.trim()})
    $('apiKey').value=''
  },'API key saved privately. Check your fal balance before starting a batch.')
  for (const [id,action] of [['importShot','import'],['newFrame','frame']]) {
    $(id).onchange = async e=>{
      const file=e.target.files[0]
      if(!file) return
      const shot=current
      await run(()=>request('/'+shot+'/'+action,file,true),action==='import'?'Video imported. Preview and approve it.':'Opening frame replaced. Review it before approving.')
      lastMedia=''
      const img=tiles[shot-1].querySelector('img')
      img.removeAttribute('src')
      showingVideo=action==='import'
      paint()
      e.target.value=''
    }
  }
  refresh().then(()=>choose(1)).catch(e=>notice(e.message))
  setInterval(()=>{if(!busy){refresh().catch(e=>notice(e.message));pollExport().catch(()=>{})}},5000)
}
