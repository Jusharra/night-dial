import * as T from 'three'
import {rooms} from './shots.js'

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
 const axis=v(0,1,0)
 function limb(m,a,b){m.position.lerpVectors(a,b,.5);m.scale.y=a.distanceTo(b)/2+.064;m.quaternion.setFromUnitVectors(axis,b.clone().sub(a).normalize())}
 function frame(shot,t,beatTime=t){
   const [, ,type,color]=rooms[shot.room],m=shot.move
   jacket.color.setHex(shot.wardrobe?.jacket??orange)
   undershirt.material.color.setHex(shot.wardrobe?.top??dark)
   backdrops.forEach((g,i)=>g.visible=i===['city','club','sea'].indexOf(type))
   glow.color.set(color);rim.color.set(color)
   world.background=new T.Color(color).multiplyScalar(.038)
   const beat=beatTime*Math.PI*2*(shot.bpm||120)/60, amount=Math.min(1,(1-Math.cos(t*Math.PI/2))*.8)
   person.position.x=.065*Math.sin(beat/4)*(m===5?1.9:1)
   person.position.y=.015*Math.sin(beat)
   head.rotation.set(.27+.085*Math.sin(beat)-(m===3?.32*amount:0),.18*Math.sin(beat/5),m===1?-.18*amount:.044*Math.cos(beat/2))
   eyes.forEach(e=>e.scale.y=t%3.6<.11?.002:.014)
   const smooth=x=>{const a=Math.max(0,Math.min(1,x));return a*a*(3-2*a)}
   const travel=t<4?smooth((t-2)/2):t<6?1-.5*smooth((t-4)/2):.5*(1-smooth((t-6)/2))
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
       if(m===4)hand.set(.52,.83+.045*Math.cos(beat),.865)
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
   camera.position.copy([v(.25*Math.sin(t/4),1.66,4.4),v(2.05,1.84,2.39),v(.35,2.27,2.07)][shot.angle])
   camera.lookAt(0,[1.22,1.47,.8][shot.angle],shot.angle===2?.56:0)
   renderer.render(world,camera)
 }
 frame.dispose=()=>renderer.dispose()
 return frame
}
