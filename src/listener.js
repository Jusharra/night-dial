import {gsap} from 'gsap'

const catalogUrl='https://cfftjhiftudddynelabb.supabase.co/functions/v1/night-dial-listener'
const $=id=>document.getElementById(id)
const reduceMotion=matchMedia('(prefers-reduced-motion: reduce)').matches
const element=(tag,cls,text)=>{const node=document.createElement(tag);if(cls)node.className=cls;if(text!==undefined)node.textContent=text;return node}
const artistHref=artist=>'/artist/?id='+encodeURIComponent(artist.slug)
const duration=seconds=>seconds>=60?`${Math.floor(seconds/60)} min`:`${seconds} sec`

async function catalog(){
  const response=await fetch(catalogUrl,{signal:AbortSignal.timeout(12000)})
  if(!response.ok)throw Error('Release catalog unavailable')
  const data=await response.json()
  if(!Array.isArray(data.artists))throw Error('Invalid release catalog')
  return data.artists
}
function animate(){
  if(reduceMotion)return
  gsap.from('.hero-copy > *, .page-hero h1, .page-hero .eyebrow',{opacity:0,y:24,duration:.85,stagger:.10,ease:'power3.out'})
  const observer=new IntersectionObserver(entries=>{for(const entry of entries){if(entry.isIntersecting){gsap.from(entry.target,{opacity:0,y:22,duration:.65,ease:'power2.out'});observer.unobserve(entry.target)}}},{threshold:.12})
  document.querySelectorAll('[data-reveal]').forEach(node=>observer.observe(node))
  const hero=document.querySelector('.hero')
  hero?.addEventListener('pointermove',event=>{
    const bounds=hero.getBoundingClientRect()
    gsap.to('.dial-orbit',{x:(event.clientX-bounds.width/2)*.045,y:(event.clientY-bounds.height/2)*.03,duration:.7,overwrite:true})
  })
}
async function animateDial(){
  const canvas=$('dial-canvas'),hero=document.querySelector('.hero')
  if(reduceMotion||!canvas||!hero||!canvas.getContext('webgl2'))return
  try{
    const THREE=await import('three')
    const renderer=new THREE.WebGLRenderer({canvas,alpha:true,antialias:true})
    renderer.setPixelRatio(Math.min(devicePixelRatio,1.5))
    const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(45,1,.1,20),rings=new THREE.Group()
    camera.position.z=6;scene.add(rings)
    for(let i=0;i<12;i++){
      const geometry=new THREE.TorusGeometry(1.18+i*.075,.006,4,100),material=new THREE.MeshBasicMaterial({color:0xffa06b,transparent:true,opacity:.35-i*.013})
      const ring=new THREE.Mesh(geometry,material);ring.rotation.x=i*.052;rings.add(ring)
    }
    const resize=()=>{renderer.setSize(canvas.clientWidth,canvas.clientHeight,false);camera.aspect=canvas.clientWidth/canvas.clientHeight;camera.updateProjectionMatrix()}
    const sizing=new ResizeObserver(resize);sizing.observe(canvas);resize()
    let visible=true;new IntersectionObserver(([entry])=>{visible=entry.isIntersecting}).observe(hero)
    hero.addEventListener('pointermove',event=>{const rect=hero.getBoundingClientRect();gsap.to(rings.rotation,{x:(event.clientY-rect.top)/rect.height*.6-.25,y:(event.clientX-rect.left)/rect.width*.8-.4,duration:1,overwrite:true})})
    renderer.setAnimationLoop(time=>{if(visible){rings.rotation.z=time*.00008;renderer.render(scene,camera)}})
  }catch{/* The CSS dial remains available when WebGL is unavailable. */}
}
function player(){
  const dialog=$('performance-dialog'),video=$('performance-player'),motion=$('hero-motion')
  $('close-performance').addEventListener('click',()=>dialog.close())
  dialog.addEventListener('close',()=>{video.pause();video.removeAttribute('src');video.load();if(motion?.dataset.resume==='true')motion.play().catch(()=>{})})
  dialog.addEventListener('click',e=>{if(e.target===dialog)dialog.close()})
  return (release,artist)=>{
    if(motion){motion.dataset.resume=String(!motion.paused);motion.pause()}
    $('dialog-title').textContent=release.title;$('dialog-artist').textContent=artist.name+' · '+duration(release.seconds)
    video.src=release.url;dialog.showModal();video.play().catch(()=>{})
  }
}
function releaseCard(release,artist,open){
  const card=element('article','release-card'),visual=element('button','release-visual '+release.orientation)
  visual.type='button';visual.setAttribute('aria-label','Watch '+release.title+' by '+artist.name)
  const preview=element('video');preview.muted=true;preview.playsInline=true;preview.preload='metadata';preview.src=release.url+'#t=1';preview.setAttribute('aria-hidden','true')
  visual.append(preview,element('span','release-tags',release.orientation==='vertical'?'Short · '+duration(release.seconds):release.format+' · '+duration(release.seconds)),element('span','play-circle','▶'))
  visual.addEventListener('click',()=>open(release,artist));card.append(visual)
  const info=element('div','release-info'),copy=element('div');copy.append(element('h3','',release.title),element('p','',artist.name+' · '+artist.genre))
  const link=element('a','','Artist ↗');link.href=artistHref(artist);info.append(copy,link);card.append(info);return card
}
function artistRow(artist,i){
  const row=element('a','artist-row');row.href=artistHref(artist)
  const avatar=element('span','artist-avatar');avatar.style.setProperty('--artist-hue',String(i*52+16))
  if(artist.slug==='sol-vale'){const image=element('img');image.src='/sol.png';image.alt='';avatar.append(image)}
  else avatar.append(element('b','',artist.name.split(' ').map(s=>s[0]).slice(0,2).join('')))
  row.append(element('span','artist-count',String(i+1).padStart(2,'0')),avatar,element('strong','',artist.name),element('span','artist-show',artist.show||''),element('span','artist-genre',artist.genre||''),element('span','artist-arrow','↗'))
  return row
}
export async function initHome(){
  animate();animateDial();const open=player()
  try{
    const artists=await catalog(),all=artists.flatMap(artist=>artist.releases.map(release=>({artist,release})))
    all.sort((a,b)=>String(b.release.publishedAt).localeCompare(String(a.release.publishedAt)))
    $('artist-roster').replaceChildren(...artists.map(artistRow))
    if(all.length)$('release-grid').replaceChildren(...all.map(({artist,release})=>releaseCard(release,artist,open)))
    else $('release-grid').replaceChildren(element('p','release-placeholder','New performances are coming soon.'))
    const feature=all.find(({release})=>release.orientation==='landscape'&&release.format==='Promo')||all[0]
    if(!feature){$('watch-feature').textContent='Performances coming soon';$('catalog-status').textContent='No published performances yet.';return}
    const {artist,release}=feature,button=$('watch-feature'),motion=$('hero-motion'),toggle=$('motion-toggle')
    $('featured-name').textContent=artist.name+' · '+(artist.show||release.title);$('featured-duration').textContent=duration(release.seconds)
    button.replaceChildren(document.createTextNode('Watch '+(artist.show||release.title)+' '+(release.format==='Promo'?'promo':'set')),element('span','','▶'));button.disabled=false
    button.addEventListener('click',()=>open(release,artist));$('catalog-status').textContent='Published performances ready.'
    if(!reduceMotion&&release.format==='Promo'&&release.orientation==='landscape'){
      motion.src=release.url;motion.muted=true;motion.addEventListener('playing',()=>motion.classList.add('is-playing'));toggle.hidden=false
      motion.play().catch(()=>{toggle.textContent='▶';toggle.setAttribute('aria-label','Play background motion')})
      toggle.addEventListener('click',()=>{if(motion.paused){motion.play().catch(()=>{});toggle.textContent='Ⅱ';toggle.setAttribute('aria-label','Pause background motion')}else{motion.pause();toggle.textContent='▶';toggle.setAttribute('aria-label','Play background motion')}})
    }
  }catch{$('catalog-status').textContent='The release catalog is temporarily unavailable.';$('release-grid').replaceChildren(element('p','release-placeholder','The release catalog is temporarily unavailable. Please check back shortly.'));$('watch-feature').textContent='Preview temporarily unavailable'}
}
export async function initArtist(){
  animate();const open=player()
  try{
    const slug=new URLSearchParams(location.search).get('id'),artist=(await catalog()).find(a=>a.slug===slug)
    if(!artist)throw Error('Artist unavailable')
    document.title=artist.name+' — Night Dial';$('artist-name').textContent=artist.name;$('artist-description').textContent=artist.genre+' · '+artist.show
    if(artist.slug==='sol-vale'){$('artist-portrait').src='/sol.png';$('artist-portrait').alt=artist.name;$('artist-portrait').hidden=false}
    $('artist-releases').replaceChildren(...(artist.releases.length?artist.releases.map(r=>releaseCard(r,artist,open)):[element('p','release-placeholder','New performances are coming soon.')]))
  }catch{$('artist-name').textContent='Artist unavailable';$('artist-description').textContent='Please return to the resident roster.';$('artist-releases').replaceChildren(element('p','release-placeholder','The release catalog is temporarily unavailable.'))}
}
