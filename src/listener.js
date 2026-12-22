import {gsap} from 'gsap'
import {ink,drawSleeve} from './resident-art.js'

const catalogUrl='https://cfftjhiftudddynelabb.supabase.co/functions/v1/night-dial-listener'
const $=id=>document.getElementById(id)
const reduceMotion=matchMedia('(prefers-reduced-motion: reduce)')
const artistHref=artist=>'/artist/?id='+encodeURIComponent(artist.slug)
const duration=seconds=>seconds===3600?'1 hour':seconds>=60?`${Math.floor(seconds/60)} min`:`${seconds} sec`
const releaseOrder=r=>r.seconds===16?0:r.seconds===120?1:2
const youtubeId=r=>/^[A-Za-z0-9_-]{11}$/.test(r.youtubeId||'')?r.youtubeId:null
const thumbnail=id=>'https://i.ytimg.com/vi/'+id+'/hqdefault.jpg'
const number=n=>String(n).padStart(2,'0')
function element(tag,cls,text){
  const node=document.createElement(tag)
  if(cls)node.className=cls
  if(text!==undefined)node.textContent=text
  return node
}

async function catalog(){
  const response=await fetch(catalogUrl,{signal:AbortSignal.timeout(12000)})
  if(!response.ok)throw Error('Release catalog unavailable')
  const data=await response.json()
  if(!Array.isArray(data.artists))throw Error('Invalid release catalog')
  return data.artists
}
function animate(){
  if(reduceMotion.matches)return
  gsap.from('.hero-copy > *',{opacity:0,y:14,duration:.6,stagger:.065,ease:'power3.out',clearProps:'opacity,transform'})
  const observer=new IntersectionObserver(entries=>{
    for(const entry of entries)if(entry.isIntersecting){
      gsap.from(entry.target,{opacity:0,y:16,duration:.55,ease:'power2.out',clearProps:'opacity,transform'})
      observer.unobserve(entry.target)
    }
  },{threshold:.1})
  document.querySelectorAll('[data-reveal]').forEach(node=>observer.observe(node))
}
function player(syncMotion){
  const dialog=$('performance-dialog'),video=$('performance-player'),embed=$('youtube-player'),watch=$('youtube-watch')
  $('close-performance').addEventListener('click',()=>dialog.close())
  dialog.addEventListener('close',()=>{
    video.pause()
    video.removeAttribute('src')
    video.load()
    embed.replaceChildren();embed.hidden=true;watch.hidden=true
    syncMotion()
  })
  dialog.addEventListener('click',event=>{if(event.target===dialog)dialog.close()})
  video.addEventListener('error',()=>{
    if(!video.hidden&&video.getAttribute('src'))$('player-status').textContent='This playback link is unavailable. Refresh the page for the latest releases.'
  })
  return (release,artist)=>{
    $('player-status').textContent=''
    $('dialog-title').textContent=release.title
    $('dialog-artist').textContent=artist.name+' · '+duration(release.seconds)
    dialog.showModal()
    syncMotion()
    const id=youtubeId(release)
    video.hidden=!!id;embed.hidden=!id;watch.hidden=!id
    if(id){
      const frame=element('iframe');frame.title=release.title+' on YouTube';frame.src='https://www.youtube-nocookie.com/embed/'+id+'?autoplay=1&rel=0';frame.allow='autoplay; fullscreen; encrypted-media; picture-in-picture';frame.allowFullscreen=true;frame.referrerPolicy='strict-origin-when-cross-origin'
      embed.replaceChildren(frame);watch.href='https://www.youtube.com/watch?v='+id
      if(release.premiereAt&&Date.parse(release.premiereAt)>Date.now())$('player-status').textContent='Premieres '+new Date(release.premiereAt).toLocaleString()
    }else{video.src=release.url;video.muted=false;video.play().catch(()=>{/* Native playback controls remain available. */})}
  }
}
function releaseCard(release,artist,open){
  const card=element('article','release-card'),visual=element('button','release-visual '+release.orientation)
  visual.type='button'
  visual.setAttribute('aria-label','Watch '+release.title+' by '+artist.name)
  visual.style.setProperty('--ink',ink(artist.id))
  const id=youtubeId(release),preview=element(id?'img':'video')
  if(id){preview.alt='';preview.loading='lazy';preview.src=thumbnail(id)}else{
  preview.muted=true
  preview.playsInline=true
  preview.preload='metadata'
  preview.setAttribute('aria-hidden','true')
  // Keep offscreen releases from downloading as the catalog grows.
  const observer=new IntersectionObserver(entries=>{
    if(!entries.some(e=>e.isIntersecting))return
    preview.src=release.url+'#t=1'
    observer.disconnect()
  },{rootMargin:'300px'})
  observer.observe(visual)
  }
  const tag=release.seconds===16?'Short':release.seconds===120?'Promo':'Session'
  visual.append(preview,element('span','release-tags',tag+' · '+duration(release.seconds)),element('span','play-circle','▶'))
  visual.addEventListener('click',()=>open(release,artist))
  const info=element('div','release-info'),copy=element('div')
  copy.append(element('h3','',release.title),element('p','',[artist.name,artist.genre].filter(Boolean).join(' · ')))
  if(release.premiereAt&&Date.parse(release.premiereAt)>Date.now())copy.append(element('p','','Premiere · '+new Date(release.premiereAt).toLocaleString()))
  const link=element('a','','Artist ↗')
  link.href=artistHref(artist)
  info.append(copy,link)
  card.append(visual,info)
  return card
}
function residentButton(artist,index,choose){
  const button=element('button','resident')
  button.type='button'
  button.style.setProperty('--ink',ink(artist.id))
  button.setAttribute('aria-controls','booth')
  const disc=element('span','mini-record'),info=element('span','resident-label')
  disc.setAttribute('aria-hidden','true')
  disc.append(element('i','',number(index+1)))
  info.append(element('strong','',artist.name),element('span','',artist.genre))
  button.append(disc,info)
  button.addEventListener('click',()=>choose(index))
  return button
}
function createBooth(mode){
  const hero=$('booth'),motion=$('hero-motion'),toggle=$('motion-toggle'),deck=$('deck')
  const sleeve=element('canvas')
  $('sleeve').append(sleeve)
  let active={id:1,name:'Night Dial',show:'Night Dial'},scene,selectBy=()=>{}
  let visible=true,paused=reduceMotion.matches,autoPreview=false,drag=null
  const canMove=()=>visible&&!document.hidden&&!paused&&!$('performance-dialog').open
  function syncMotion(){
    const play=canMove()
    scene?.setPlaying(play)
    if(play&&autoPreview)motion.play().catch(()=>{/* Poster or first frame remains visible. */})
    else motion.pause()
    hero.classList.toggle('is-paused',paused)
    toggle.setAttribute('aria-label',paused?'Play booth motion':'Pause booth motion')
  }
  const open=player(syncMotion)
  drawSleeve(sleeve,active)
  toggle.hidden=false
  toggle.addEventListener('click',()=>{paused=!paused;syncMotion()})
  reduceMotion.addEventListener('change',()=>{paused=reduceMotion.matches;syncMotion()})
  document.addEventListener('visibilitychange',syncMotion)
  new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;syncMotion()}).observe(hero)
  syncMotion()
  // Rendering never blocks playback, artist selection or keyboard controls.
  const canvas=$('deck-canvas')
  function fallback(){scene?.dispose();scene=null;deck.classList.remove('has-webgl')}
  canvas.addEventListener('webglcontextlost',fallback)
  if(canvas.getContext('webgl2',{alpha:true,antialias:true})){
    import('./turntable.js').then(({createDeck})=>{
      scene=createDeck(canvas)
      scene.setArtist(active)
      scene.setPlaying(canMove())
      deck.classList.add('has-webgl')
    }).catch(fallback)
  }
  hero.addEventListener('pointermove',event=>{
    if(!scene||!canMove()||reduceMotion.matches||event.pointerType==='touch')return
    const rect=hero.getBoundingClientRect()
    scene.look((event.clientX-rect.left)/rect.width-.5,(event.clientY-rect.top)/rect.height-.5)
  })
  hero.addEventListener('pointerleave',()=>scene?.look(0,0))
  deck.addEventListener('pointerdown',event=>{
    if(!event.isPrimary||event.button!==0||$('tuner').hidden)return
    drag={id:event.pointerId,start:event.clientX}
    deck.setPointerCapture(event.pointerId)
  })
  function jog(amount){
    scene?.jog(amount)
    deck.style.setProperty('--jog',amount+'rad')
  }
  deck.addEventListener('pointermove',event=>{
    if(event.pointerId===drag?.id)jog((event.clientX-drag.start)*.02)
  })
  deck.addEventListener('pointerup',event=>{
    if(event.pointerId!==drag?.id)return
    const delta=event.clientX-drag.start
    if(Math.abs(delta)>26)selectBy(delta<0?1:-1)
  })
  deck.addEventListener('lostpointercapture',()=>{drag=null;jog(0)})
  function enableTuner(change){
    selectBy=change
    $('tuner').hidden=false
    deck.classList.add('tunable')
    $('next-dj').onclick=()=>selectBy(1)
    $('previous-dj').onclick=()=>selectBy(-1)
  }
  function tune(artist,release){
    active=artist
    scene?.setArtist(artist)
    $('disc-label').textContent=artist.name
    document.documentElement.style.setProperty('--accent',ink(artist.id))
    drawSleeve(sleeve,artist)
    motion.pause()
    motion.removeAttribute('src')
    motion.removeAttribute('poster')
    if(artist.slug==='sol-vale')motion.poster='/sol.png'
    autoPreview=Boolean(release?.url&&release.format==='Promo'&&release.seconds<=120)
    if(release?.url)motion.src=release.url
    else if(release&&youtubeId(release))motion.poster=thumbnail(youtubeId(release))
    motion.load()
    hero.classList.toggle('with-media',Boolean(release?.url||motion.poster))
    hero.classList.toggle('portrait-video',release?.orientation==='vertical')
    motion.onerror=()=>hero.classList.remove('with-media')
    if(!paused&&!reduceMotion.matches)gsap.fromTo('.hero-media',{opacity:.5},{opacity:1,duration:.55,overwrite:true})
    const watch=$('watch-feature'),link=$('artist-link'),featured=$('featured-name')
    const artistPage=mode==='artist'
    const title=artist.show||release?.title||artist.genre
    featured.replaceChildren(element('strong','',artistPage?title:artist.name))
    if(artist.genre&&(!artistPage||title!==artist.genre))featured.append(element('span','',artist.genre))
    if(release)featured.append(element('span','',duration(release.seconds)))
    else {if(!artistPage&&artist.show)featured.append(element('span','',artist.show));featured.append(element('span','','Releases coming soon'))}
    if(mode==='home'){
      link.href=artistHref(artist)
      link.textContent='Artist profile ↗'
    }
    if(release){
      $('watch-label').textContent='Watch '+(title||'performance')+(release.seconds===120?' promo':release.seconds===16?' short':' session')
      watch.disabled=false
      watch.hidden=false
      watch.onclick=()=>open(release,artist)
      $('catalog-status').textContent='Ready to watch '+release.title+' by '+artist.name+'.'
    }else{
      watch.hidden=true
      watch.onclick=null
      $('catalog-status').textContent=artist.name+' has no published performances yet.'
      if(artistPage){
        link.href='/#performances'
        link.textContent='Watch the collective ↗'
      }
    }
    syncMotion()
  }
  return {open,tune,enableTuner}
}
function preferred(releases){
  return releases.find(({release:r})=>r.seconds===120&&r.orientation==='landscape')||releases.find(({release:r})=>r.seconds===3600)||releases[0]
}
export async function initListener(mode){
  animate()
  const {open,tune,enableTuner}=createBooth(mode)
  const grid=$('release-grid')||$('artist-releases'),roster=$('artist-roster')
  const profile=mode==='artist'
  try{
    const artists=await catalog()
    if(!artists.length)throw Error('Empty catalog')
    const slug=new URLSearchParams(location.search).get('id')
    const current=profile?artists.find(a=>a.slug===slug):null
    if(profile&&!current){
      $('artist-name').textContent='Artist unavailable'
      $('featured-name').textContent='Choose another DJ from the roster.'
      $('watch-feature').hidden=true
      $('artist-link').hidden=true
      $('catalog-status').textContent='Artist unavailable.'
      grid.replaceChildren(element('a','text-link','Back to residents ↗'))
      grid.firstChild.href='/#residents'
      return
    }
    let all=(profile?[current]:artists).flatMap(artist=>artist.releases.map(release=>({artist,release})))
    all.sort((a,b)=>(profile?releaseOrder(a.release)-releaseOrder(b.release):0)||String(b.release.publishedAt).localeCompare(String(a.release.publishedAt)))
    if(profile){
      const currentShort=all.find(row=>row.release.seconds===16),currentPromo=all.find(row=>row.release.seconds===120)
      all=[currentShort,currentPromo,...all.filter(row=>row.release.seconds===3600)].filter(Boolean)
    }
    if(grid)grid.replaceChildren(...(all.length?all.map(({artist,release})=>releaseCard(release,artist,open)):[
      element('p','release-placeholder',profile?'No releases from '+current.name+' yet.':'New performances are coming soon.')
    ]))
    const first=current||preferred(all)?.artist||artists[0]
    let index=artists.indexOf(first)
    function choose(i,fromRoster=false){
      index=i
      const artist=artists[i]
      tune(artist,preferred(all.filter(row=>row.artist===artist))?.release)
      if(roster){
        for(const [n,node] of Array.from(roster.children).entries())node.setAttribute('aria-pressed',String(n===index))
        const selected=roster.children[index]
        roster.scrollTo({left:selected.offsetLeft-(roster.clientWidth-selected.clientWidth)/2,behavior:reduceMotion.matches?'instant':'smooth'})
        if(fromRoster&&$('booth').getBoundingClientRect().top< -80)$('booth').scrollIntoView({block:'start'})
      }
    }
    if(roster){
      $('resident-count').textContent=number(artists.length)
      roster.replaceChildren(...artists.map((artist,i)=>residentButton(artist,i,index=>choose(index,true))))
    }
    if(profile){
      document.title=current.name+' — Night Dial'
      $('artist-index').textContent='Resident DJ / '+number(index+1)
      $('artist-name').textContent=current.name
    }
    if(artists.length>1&&mode!=='venues')enableTuner(delta=>{
      const i=(index+delta+artists.length)%artists.length
      if(profile)location.assign(artistHref(artists[i]))
      else choose(i)
    })
    choose(index)
  }catch{
    const message='The release catalog is temporarily unavailable.'
    $('catalog-status').textContent=message
    $('featured-name').textContent=message
    $('watch-feature').hidden=true
    if(grid)grid.replaceChildren(element('p','release-placeholder',message))
    if(roster&&roster.querySelector('button'))roster.prepend(element('p','loading','Please try again later.'))
    if(profile)$('artist-name').textContent='Residents'
  }
}
