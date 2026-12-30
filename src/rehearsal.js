import * as T from 'three'
import {rooms} from './shots.js'
import {rehearsalSubject} from '../supabase/functions/_shared/rehearsal-subject.ts'

export function createStage(canvas,output=null){
 const renderer=new T.WebGLRenderer({canvas,antialias:true,preserveDrawingBuffer:!!output})
 renderer.setPixelRatio(output?1:Math.min(1.6,devicePixelRatio))
 const world=new T.Scene(), camera=new T.PerspectiveCamera(34,1,.01,100)
 const v=(...a)=>new T.Vector3(...a)
 const group=(parent,x,y,z)=>{const m=new T.Group();parent.add(m);m.position.set(x,y,z);return m}
 const sphere=new T.SphereGeometry(1,20,16),cube=new T.BoxGeometry(),cylinder=new T.CylinderGeometry(1,1,1,16)
 const mats=new Map()
 function mesh(parent,geometry,c,x,y,z,w,h,d,lit=false){
   const id=c+':'+lit
   if(!mats.has(id))mats.set(id,lit?new T.MeshBasicMaterial({color:c}):new T.MeshStandardMaterial({color:c,roughness:.62}))
   const m=new T.Mesh(geometry,mats.get(id));m.scale.set(w,h,d);m.position.set(x,y,z);parent.add(m);return m
 }
 const ball=(p,...a)=>mesh(p,sphere,...a),box=(p,...a)=>mesh(p,cube,...a)
 const skin=0x864532,orange=0xdf5717,dark=0x19151c,hair=0x1b1114,ivory=0xffebcc
 world.add(new T.HemisphereLight(0xffeadf,0x513357,1.6))
 const light=new T.DirectionalLight(0xffdec8,2.4);light.position.set(-2,4,4);world.add(light)
 const rim=new T.PointLight(0xff8237,24);rim.position.set(1,2,-1);world.add(rim)
 const person=group(world,0,0,0),head=group(person,0,1.73,0)
 const jacket=ball(person,orange,0,1.02,0,.47,.55,.26).material
 const undershirt=ball(person,dark,0,1.09,.11,.25,.42,.19)
 undershirt.material=undershirt.material.clone()
 ball(person,skin,0,1.43,0,.118,.2,.11)
 ball(head,skin,0,0,.065,.247,.324,.262)
 ball(head,skin,0,-.066,.32,.045,.045,.042)
 ball(head,0x692536,0,-.152,.286,.067,.021,.019)
 const eyes=[],arms=[]
 for(let i=0;i<95;i++){
  const a=i*2.4,r=.36*Math.sqrt(i/95)
  ball(head,hair,r*Math.cos(a),.18+r*Math.sin(a),-.093+.07*Math.cos(i),.132,.14,.166)
 }
 for(const s of [-1,1]){
   eyes.push(ball(head,dark,s*.102,.003,.305,.05,.014,.015))
   ball(head,hair,s*.1,.062,.299,.059,.012,.014)
   ball(head,ivory,s*.29,-.014,.041,.068,.146,.131)
   ball(head,0xc28748,s*.344,-.01,.041,.019,.105,.091)
   const hoop=mesh(head,new T.TorusGeometry(.07,.009,7,26),0xfbbd68,s*.237,-.227,.052,1,1,1)
   hoop.rotation.y=s*.53
   const palm=group(world,0,0,0)
   ball(palm,skin,0,0,0,.078,.046,.093)
   for(let f=0;f<4;f++)ball(palm,skin,(f-1.5)*.033,-.016,.089,.016,.022,.058-Math.abs(f-1)*.005)
   ball(palm,skin,-s*.069,-.02,.042,.03,.025,.056)
   arms.push({s,palm,upper:ball(world,orange,0,0,0,.13,1,.13),lower:ball(world,orange,0,0,0,.1,1,.1)})
 }
 const deck=group(world,0,.62,.63)
 box(deck,dark,0,0,0,2.18,.19,.87)
 for(const s of [-1,1]){
   mesh(deck,cylinder,0x716779,.68*s,.105,0,.275,.04,.275)
   mesh(deck,cylinder,0x151925,.68*s,.135,0,.24,.025,.24)
   mesh(deck,cylinder,ivory,.68*s,.15,0,.054,.01,.054)
   for(let j=0;j<6;j++)box(deck,j%2?0xff8548:0x69d7fc,s*(.42+j*.1),.11,.33,.08,.03,.06,true)
 }
 for(let j=-2;j<=2;j++){
   for(let i=0;i<3;i++)mesh(deck,cylinder,0xc7b3a2,j*.115,.151,-.26+i*.115,.032,.088,.032)
   box(deck,0x564755,j*.115,.11,.17,.02,.02,.25)
 }
 const slider=box(deck,ivory,.115,.14,.17,.09,.04,.04)
 const backdrops=Array.from({length:3},()=>group(world,0,0,-3))
 const glow=box(backdrops[0],0xfca364,0,30,-1.5,1,1,1,true).material
 for(let i=0;i<30;i++){
   const x=(i-15)*.45,h=1.8+Math.sin(i*7.1)*.95
   box(backdrops[0],0x16182a,x,0,0,.43,h*2,.4)
   for(let j=0;j<h*6;j++)if((i+j)%3)box(backdrops[0],0xfca364,x,j*.16,.21,.19,.043,.01,true)
   box(backdrops[2],0xfca364,Math.sin(i)*2,-.1-i*.047,i*.08,1.4,.013,.03,true)
 }
 for(let j=0;j<8;j++)mesh(backdrops[1],new T.TorusGeometry(1.7+j*.39,.012,5,80),0xfca364,0,1.15,0,1,1,1,true)
 ball(backdrops[2],0xfca364,1.65,1.65,0,.74,.74,.2,true)
 let danceFloor,recordPlayer,water
 function createDanceFloor(){
   const floor=group(world,0,0,0)
   box(floor,0x3a2927,0,-.05,0,7.8,.1,6.1)
   for(let i=0;i<4;i++)box(floor,0x75482d,0,.001,(i-1.5)*1.35,7.4,.002,.018)
   const pairs=[[-1.95,.7,.52],[-.35,1.1,1.41],[.26,-1.42,.78],[2.08,-.36,1.13]]
   const tones=[0x6e402c,0x8c5634,0x4d2d21,0xa4694b]
   const clothes=[0xa47952,0x45323c,0x55645e,0xc8a177,0x303844,0x7c485b,0x7d786c,0x2c3945]
   const dancers=pairs.flatMap(([x,z,heading],i)=>[-1,1].map((side,j)=>{
     const index=i*2+j,skinTone=tones[(i+j)%tones.length],shirt=clothes[index]
     const root=group(floor,x+side*.48*Math.sin(heading),0,z+side*.48*Math.cos(heading))
     const torso=group(root,0,.92,0)
     ball(torso,shirt,0,.28,0,.2,.37,.115)
     ball(torso,skinTone,0,.68,.005,.105,.14,.102)
     ball(torso,hair,0,.742,-.015,.115,.101,.109)
     const limbs=[-1,1].map(s=>{
       const arm=group(torso,s*.19,.49,0)
       ball(arm,shirt,0,-.1,0,.055,.14,.057)
       const elbow=group(arm,0,-.22,0)
       elbow.rotation.x=-.95
       ball(elbow,skinTone,0,-.11,0,.046,.13,.046)
       const leg=group(root,s*.083,.99,0)
       ball(leg,dark,0,-.22,0,.077,.29,.077)
       ball(leg,dark,0,-.63,.02,.067,.24,.065)
       ball(leg,dark,0,-.906,.067,.075,.05,.116)
       return {arm,leg}
     })
     return {root,torso,limbs,x:root.position.x,z:root.position.z,heading:heading+(side>0?Math.PI:0),index}
   }))
   return {floor,dancers}
 }
 function createRecordPlayer(){
   const player=group(world,0,.7,0)
   box(player,dark,0,0,0,2,.22,1.7)
   const disc=group(player,-.22,.12,0)
   mesh(disc,cylinder,0x211d22,0,0,0,.62,.07,.62)
   for(const radius of [.22,.34,.45,.54]) {
     const groove=mesh(disc,new T.TorusGeometry(radius,.004,6,64),0x56515c,0,.042,0,1,1,1)
     groove.rotation.x=-Math.PI/2
   }
   mesh(disc,cylinder,0xb7662e,0,.044,0,.18,.012,.18)
   box(disc,ivory,0,.052,.11,.08,.005,.025)
   const tonearm=box(player,0xc7b3a2,.56,.21,.18,.04,.045,.79)
   tonearm.rotation.y=-.34
   mesh(player,cylinder,0x756778,.69,.14,-.19,.11,.16,.11)
   return {player,disc}
 }
 function createWater(){
   const surface=group(world,0,0,0)
   box(surface,0x13424d,0,-.045,-.7,8,.09,5.7)
   const waves=Array.from({length:5},(_,i)=>box(surface,i%2?0x4c9290:0x9cc7b9,0,.015,i*.7-2.25,7.7,.025,.1))
   return {surface,waves}
 }
 const axis=v(0,1,0)
 function limb(m,a,b){m.position.lerpVectors(a,b,.5);m.scale.y=a.distanceTo(b)/2+.064;m.quaternion.setFromUnitVectors(axis,b.clone().sub(a).normalize())}
 function frame(shot,t,beatTime=t){
   const [, ,type,roomColor]=rooms[shot.room],m=shot.move
   const subject=rehearsalSubject(shot),crowd=subject==='crowd',dj=subject==='dj'
   const color=crowd&&shot.room===3?0xffa047:roomColor
   if(crowd&&!danceFloor)danceFloor=createDanceFloor()
   if(danceFloor)danceFloor.floor.visible=crowd
   if(subject==='record'&&!recordPlayer)recordPlayer=createRecordPlayer()
   if(recordPlayer)recordPlayer.player.visible=subject==='record'
   if(subject==='water'&&!water)water=createWater()
   if(water)water.surface.visible=subject==='water'
   person.visible=deck.visible=dj
   for(const {palm,upper,lower} of arms)palm.visible=upper.visible=lower.visible=dj
   jacket.color.setHex(shot.wardrobe?.jacket??orange)
   undershirt.material.color.setHex(shot.wardrobe?.top??dark)
   backdrops.forEach((g,i)=>g.visible=i===['city','club','sea'].indexOf(type))
   glow.color.set(color);rim.color.set(color)
   world.background=new T.Color(color).multiplyScalar(.038)
   const beat=beatTime*Math.PI*2*(shot.bpm||120)/60, amount=Math.min(1,(1-Math.cos(t*Math.PI/2))*.8)
   if(subject==='record')recordPlayer.disc.rotation.y=-beatTime*Math.PI*2*33.333/60
   if(subject==='water')water.waves.forEach((wave,i)=>{
     wave.position.z=i*.7-2.25+.3*Math.sin(t*1.35+i*.5)
     wave.position.y=.015+.011*Math.sin(t*1.5+i)
     wave.rotation.y=.09*Math.sin(t*.7+i*.7)
   })
   if(crowd)for(const {root,torso,limbs,x,z,heading,index} of danceFloor.dancers){
     const phrase=beat/2+index*.52,sway=Math.sin(phrase),bounce=Math.cos(beat+index*.18)
     root.position.set(x+.09*sway,.018*(1-bounce),z+.055*Math.cos(phrase))
     root.rotation.y=heading+.13*sway
     torso.rotation.set(.045*bounce,0,.09*sway)
     limbs.forEach(({arm,leg},side)=>{
       const step=sway*(side?1:-1)
       arm.rotation.set(-.68+.24*step,0,(side?1:-1)*.18)
       leg.rotation.x=.14*step
     })
   }
   person.position.x=.065*Math.sin(beat/4)*(m===5?1.9:1)
   person.position.y=.015*Math.sin(beat)
   head.rotation.set(.27+.085*Math.sin(beat)-(m===3?.32*amount:0),.18*Math.sin(beat/5),m===1?-.18*amount:.044*Math.cos(beat/2))
   eyes.forEach(e=>e.scale.y=t%3.6<.11?.002:.014)
   const smooth=x=>{const a=Math.max(0,Math.min(1,x));return a*a*(3-2*a)}
   const travel=t<4?smooth((t-2)/2):t<6?1-.5*smooth((t-4)/2):.5*(1-smooth((t-6)/2))
   const reach=smooth((t-.6)/.8)*(1-smooth((t-5.7)/.85))
   const touch=smooth(1-Math.abs(t-2.5)/.25)
   const clap=smooth(1-Math.abs(t-3)/.6)
   slider.position.z=.17+(m===2?.1*travel:0)
   for(const {s,palm,upper,lower} of arms){
     const shoulder=v(s*.36,1.27,0).add(person.position)
     const hand=v(.115*s,.85,s===1?.68+slider.position.z:.48)
     palm.rotation.set(.25,0,0)
     if(s===1){
       if(m===0){hand.set(.23,.876,.295);palm.rotation.y=.55*Math.sin(t*3)}
       if(m===1)hand.lerp(v(.37,1.73,.10).add(person.position),amount)
       if(m===2)hand.set(.115,.84,.63+slider.position.z)
       if(m===3){hand.lerp(v(.74+.085*Math.sin(beat),1.92,.37),amount);palm.rotation.x=-1.5*amount}
       if(m===4)hand.lerp(v(.52,.98-.15*touch,.96),reach)
     }
     if(m===6&&s===-1){
       hand.lerp(v(-.23,.87,.485),reach)
       palm.rotation.y=reach*(-.75+1.5*smooth((t-1.5)/3.7))
     }
     if(m===7){
       const change=t-(s===1?1.3:0)
       const adjust=smooth((change-.6)/.8)*(1-smooth((change-4.3)/.85))
       hand.lerp(v(s*.71,.87,.64+.1*smooth((change-1.75)/1.2)),adjust)
       palm.rotation.y=s*.5*adjust
     }
     if(m===8&&s===1){
       const arc=-.26+.83*smooth((t-2.1)/.6)
       hand.lerp(v(.68+.21*Math.sin(arc),.855,.63+.21*Math.cos(arc)),reach)
       palm.rotation.y=arc*reach
     }
     if(m===9){
       hand.lerp(v(s*(.36-.295*clap),1.31,.37).add(person.position),reach)
       palm.rotation.z=s*1.37*reach
     }
     if(m===10){
       hand.lerp(v(s*.62,1.96+.05*Math.sin(beat),.18).add(person.position),reach)
       palm.rotation.x=-1.1*reach
       palm.rotation.z=s*.33*reach
     }
     palm.position.copy(hand)
     const line=hand.clone().sub(shoulder),len=line.length();line.normalize()
     const pole=v(s*.8,-1,-.1);pole.addScaledVector(line,-pole.dot(line)).normalize()
     const elbow=shoulder.clone().lerp(hand,.5).addScaledVector(pole,Math.sqrt(Math.max(.01,.505**2-len**2/4)))
     limb(upper,shoulder,elbow);limb(lower,elbow,hand)
   }
   const w=output?.width||canvas.clientWidth,h=output?.height||canvas.clientHeight
   if(!w||!h)return
   if(canvas.width!==Math.floor(w*renderer.getPixelRatio())||canvas.height!==Math.floor(h*renderer.getPixelRatio()))renderer.setSize(w,h,false)
   camera.aspect=w/h;camera.updateProjectionMatrix()
   if(crowd){
     camera.position.set(3.35+.28*Math.sin(t/3),6.05,7.2)
     camera.lookAt(0,.57,-.15)
   }else if(subject==='record'){
     camera.position.set(1.08,2.58,2.1)
     camera.lookAt(0,.73,0)
   }else if(!dj){
     camera.position.set(2.8+.55*Math.sin(t/3),2.8,6.2)
     camera.lookAt(0,.35,-1.05)
   }else{
     camera.position.copy([v(.25*Math.sin(t/4),1.66,4.4),v(2.05,1.84,2.39),v(.35,2.27,2.07)][shot.angle])
     camera.lookAt(0,[1.22,1.47,.8][shot.angle],shot.angle===2?.56:0)
   }
   renderer.render(world,camera)
 }
 frame.dispose=()=>renderer.dispose()
 return frame
}
