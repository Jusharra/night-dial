const store='nightdial.demo.records.v1'
const seed=['Sol Vale','Moss Reed','Ivy Relay','Oren Clay','Nia Prism'].map((Name,i)=>({
 id:i+1,rev:1,kind:'Artists',data:{Name,Show:['Last Train','Window Seat','Shift Change','Long Table','First Light'][i],Genre:['Deep house','Jazz beats','Broken beats','Percussive soul','Synth funk'][i],Portrait:i?'':'sol.png'}
}))
seed.push({id:6,rev:1,kind:'Releases',data:{Artist:'1',Title:'Last Train',Status:'Review',Format:'Promo',Seconds:'128',Video:'last-train.mp4',BPM:'120'}},
{id:7,rev:1,kind:'Releases',data:{Artist:'1',Title:'After Hours',Status:'Review',Format:'Listening set',Seconds:'3600',Audio:'after-hours.mp3',BPM:'120'}})
const files=new Map([['sol.png','/sol.png'],...['last-train.mp4','teaser.mp4','after-hours.mp3'].map(k=>[k,'/media/'+k])])
const read=()=>JSON.parse(localStorage.getItem(store)||'null')||structuredClone(seed)
function media(method,k,file){
 return new Promise((resolve,reject)=>{
 const db=indexedDB.open('nightdial-demo-media',1)
 db.onerror=()=>reject(db.error)
 db.onupgradeneeded=()=>db.result.createObjectStore('files')
 db.onsuccess=()=>{
 const tx=db.result.transaction('files',method==='put'?'readwrite':'readonly')
 const table=tx.objectStore('files')
 const req=method==='put'?table.put(file,k):method==='get'?table.get(k):table.getAllKeys()
 tx.oncomplete=()=>{db.result.close();resolve(req.result)}
 tx.onabort=()=>reject(tx.error)
 }
 })
}
export async function preview(path,body){
 const records=read()
 if(path==='state')return {records,assets:[...files.keys(),...await media('keys')],jobs:[],connected:[],eleven:false}
 if(path==='save'){
  const {id,kind,data,rev}=body
  if(kind==='Licenses'&&data.Expiry<data.Start)throw Error('Expiry must follow the start date.')
  if(kind==='Releases'&&data.Status==='Approved'&&(!data.Evidence.trim()||(data.Format!=='Promo'&&Number(data.Seconds)<3600)))throw Error('Approval requires rights evidence and at least 3,600 seconds for a full set.')
  if(id){
    const row=records.find(r=>r.id===id)
    if(row?.rev!==rev)throw Error('Reload to see the newest draft.')
    row.data=data;row.rev++
  }else records.push({id:records.length+1,rev:1,kind,data})
  localStorage.setItem(store,JSON.stringify(records))
  return
 }
 if(path==='upload'){
  const file=body.get('file')
  if(file.size>49000000||!/[.](jpg|png|mp4|mp3|wav)$/i.test(file.name))throw Error('Choose supported media under 49 MB.')
  return media('put',crypto.randomUUID().slice(0,8)+'-'+file.name.toLowerCase(),file)
 }
 if(path==='download'){
  const a=document.createElement('a')
  a.href=files.get(body)||URL.createObjectURL(await media('get',body))
  a.download=body;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);return
 }
 throw Error('This operation needs a connected studio.')
}
export function backup(){
 const a=document.createElement('a')
 a.download='night-dial-drafts.json'
 a.href=URL.createObjectURL(new Blob([JSON.stringify(read(),null,2)],{type:'application/json'}))
 a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000)
}
