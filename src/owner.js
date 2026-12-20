export function mount(api,cloud=false){

const $=s=>document.querySelector(s), msg=t=>$('output').textContent=t
const platforms=['YouTube','Twitch','Spotify','TIDAL','TikTok','Direct','Other']
const schema={
Artists:{Name:1,Genre:1,Show:0,Language:0,Portrait:'image',VoiceID:0,Persona:'notes',VisualBrief:'notes'},
Production:{Action:['Render','Music','Voice','YouTube','Twitch'],Artist:'Artists',Portrait:'image',Audio:'audio',Intro:'audio',Prompt:'notes',VoiceID:0,Release:'Releases',When:'datetime-local',Confirm:0},
Releases:{Title:1,Artist:'Artists',Format:['Listening set','Virtual concert','Themed journey','Promo','Venue loop'],BPM:'number',Seconds:'number',Video:'video',Audio:'audio',Status:['Review','Approved','Hold'],Evidence:'notes',Territories:0,Credits:'notes'},
Distribution:{Release:'Releases',Platform:platforms,Method:['Manual upload','Distributor','Live encoder','Venue delivery'],Status:['Planned','Submitted','Published','Removed'],Date:'date',Link:0,Notes:'notes'},
Licenses:{Licensee:1,Release:'Releases',Venue:1,Contact:0,Territory:1,Start:'date',Expiry:'date',FeeUSD:'number',Status:['Draft','Signed','Renewed','Closed'],Scope:'notes',Agreement:0},
Income:{Source:['Streaming','Donation','Paid chat','Licensing','Sponsor placement','Affiliate','Merchandise','Name / image / likeness','Digital collectible / NFT','Virtual ticket','Pay-per-view','Other'],Partner:1,Release:'Releases',License:'Licenses',AmountUSD:'number',Status:['Proposed','Invoiced','Received','Refunded'],Date:'date',Deliverables:'notes',Reference:0},
Events:{Name:1,City:1,Country:1,Venue:0,Artist:'Artists',When:'datetime-local',Timezone:1,Status:['Lead','Pitch','Booked','Completed'],Source:0,Notes:'notes'},
Contacts:{Name:1,Role:['Promoter','Venue','Community','Artist','Sponsor','Other'],Country:0,City:0,Contact:0,FollowUp:'date',Notes:'notes'},
Assets:{}}
if(cloud)delete schema.Production
let data,tab='Artists',editing
window.onunhandledrejection=e=>msg(e.reason.message)
function el(tag,text,parent){let n=document.createElement(tag);n.textContent=text;parent.append(n);return n}
async function start(){
 data=await api('state');$('#login').hidden=true;$('main').hidden=false;msg('')
 $('nav').replaceChildren()
 for(const k of Object.keys(schema))el('button',k,$('nav')).onclick=()=>openTab(k)
 openTab(tab)
}
$('#login').onsubmit=async e=>{e.preventDefault();if(cloud){msg(await api('login',{email:$('#login input').value.trim()}));return}await api('login',{key:$('#login input').value.trim()});$('#login').reset();start()}
$('#logout').onclick=async()=>{await api('logout',{});location.reload()}
function title(r){return r.data.Name||r.data.Title||r.data.Licensee||r.data.Partner||r.data.Platform}
function ref(id){const r=data.records.find(r=>r.id==id);return r?title(r):id}
function openTab(k,row){
 tab=k;editing=row;$('#search').value='';msg('')
 document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('on',b.textContent===k))
 $('h1').textContent=k
 const f=$('#editor');f.replaceChildren()
 el('b',row?'Editing #'+row.id+' • revision '+row.rev:k==='Assets'?'Upload private media':'New entry',f)
 if(k==='Assets'){
 const file=el('input','',f);file.type='file';file.name='file';file.required=true
 el('p','PNG, JPG, MP3, WAV or MP4 • up to '+(cloud?'49':'249')+' MB. Files receive a private ID.',f)
 }
 if(k==='Production')el('p','ElevenLabs '+(data.eleven?'key present':'offline')+' • Live destinations: '+(data.connected.join(', ')||'none')+'. Times use this computer’s local zone. Blank runs now.',f)
 for(const [key,type] of Object.entries(schema[k])){
 let label=el('label',key,f), options=Array.isArray(type)?type:null
 if(schema[type])options=data.records.filter(r=>r.kind===type).map(r=>[r.id,title(r)])
 const pattern={image:/\.(jpg|png)$/,audio:/\.(mp3|wav)$/,video:/\.mp4$/}[type]
 if(pattern)options=data.assets.filter(n=>pattern.test(n))
 let n=el(options?'select':type==='notes'?'textarea':'input','',label);n.name=key
 if(options){
 if(!Array.isArray(type))n.add(new Option('Choose…',''))
 for(const v of options)n.add(Array.isArray(v)?new Option(v[1],v[0]):new Option(v,v))
 }else if(typeof type==='string'&&type!=='notes'){n.type=type;if(type==='number'){n.step='.01';n.min=0}}
 n.required=type===1||['Release','AmountUSD','Start','Expiry'].includes(key)&&['Distribution','Licenses','Income'].includes(k)&&!(k==='Income'&&key==='Release')
 if(n.required)label.firstChild.textContent+=' *'
 if(row)n.value=row.data[key]||''
 }
 if(k==='Production'){
 const hint=el('p','',f)
 f.elements.Action.onchange=()=>{
 const a=f.elements.Action.value, paid=['Music','Voice'].includes(a)
 const fields=a==='Render'?['Portrait','Audio','Intro']:paid?['Prompt','Confirm',...(a==='Voice'?['VoiceID']:[])]:['Release','Confirm']
 for(const n of f.elements)if(n.name){n.disabled=!['Action','When','Artist',...fields].includes(n.name);n.parentElement.hidden=n.disabled}
 f.elements.Confirm.value=''
 hint.textContent=a==='Render'?'Choose portrait and soundtrack. A voice intro is optional.':paid?'Uses account credits. Type GENERATE to order '+(a==='Music'?'30 seconds of music.':'the entered script.'):'Sends an approved release once to your configured channel. Type BROADCAST to authorize.'
 }
 f.elements.Action.onchange()
 f.elements.Artist.onchange=()=>{const r=data.records.find(r=>r.id==f.elements.Artist.value);for(const key of ['Portrait','VoiceID'])f.elements[key].value=r?.data[key]||''}
 }
 el('button',k==='Production'?'Queue job':k==='Assets'?'Upload':'Save',f).type='submit'
 if(row){const b=el('button','Cancel',f);b.type='button';b.onclick=()=>openTab(k)}
 draw()
}
function draw(){
 const list=$('#list');list.replaceChildren()
 const today=new Date().toISOString().slice(0,10)
 const income=data.records.filter(r=>r.kind==='Income').reduce((v,r)=>v+Number(r.data.AmountUSD||0)*({Received:1,Refunded:-1}[r.data.Status]||0),0)
 const exp=data.records.filter(r=>r.kind==='Licenses'&&['Signed','Renewed'].includes(r.data.Status)&&r.data.Expiry>=today&&Date.parse(r.data.Expiry)-Date.now()<30*86400000)
 $('#summary').textContent='$'+income.toFixed(2)+' net receipts　 /　 '+exp.length+' licenses expiring within 30 days'
 let rows=tab==='Production'?data.jobs:tab==='Assets'?data.assets:data.records.filter(r=>r.kind===tab).reverse()
 rows=rows.filter(r=>JSON.stringify(r).toLowerCase().includes($('#search').value.toLowerCase()))
 $('#count').textContent=rows.length+' entries'
 for(const r of rows){
 const box=el('div','',list);box.className='card'
 const link=name=>{if(cloud)el('button',name,box).onclick=()=>api('download',name);else el('a',name,box).href='/api/files/'+name}
 if(tab==='Assets'){link(r);continue}
 if(tab==='Production'){
 el('b','#'+r.id+' '+r.action+' • '+r.state,box);el('p',new Date(r.due*1000).toLocaleString(),box)
 if(['Queued','Running'].includes(r.state))el('button','Stop',box).onclick=async()=>{await api('stop/'+r.id,{});await refresh()}
 else if(data.assets.includes(r.result))link(r.result);else el('p',r.result,box)
 continue
 }
 el('b','#'+r.id+'　'+title(r),box)
 if(tab==='Licenses'&&r.data.Expiry<today)el('strong','　Expired',box)
 el('p',Object.entries(r.data).filter(([k,v])=>v).map(([k,v])=>k+' — '+(schema[schema[tab][k]]?ref(v):v)).join('\n'),box)
 el('button','Edit',box).onclick=()=>{openTab(tab,r);scrollTo(0,0)}
 }
}
$('#search').oninput=draw
async function refresh(){data=await api('state');draw()}
$('#editor').onsubmit=async e=>{
 e.preventDefault();const fd=new FormData(e.target),d=Object.fromEntries(fd)
 e.submitter.disabled=true
 try{
 if(tab==='Assets')await api('upload',fd)
 else if(tab==='Production')await api('queue',{...d,due:d.When?Date.parse(d.When)/1000:0})
 else await api('save',{kind:tab,data:d,id:editing?.id,rev:editing?.rev})
 await refresh();openTab(tab);msg('Saved.')
 }finally{e.submitter.disabled=false}
}
setInterval(()=>{if(tab==='Production'&&data)refresh()},4000)
start().catch(e=>msg(e.message))

}
