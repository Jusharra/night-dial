import * as T from 'three'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {ink} from './resident-art.js'

const tau=Math.PI*2
function texture(width,height,draw){
  const canvas=document.createElement('canvas')
  canvas.width=width
  canvas.height=height
  draw?.(canvas.getContext('2d'),width,height)
  const map=new T.CanvasTexture(canvas)
  map.colorSpace=T.SRGBColorSpace
  map.anisotropy=4
  return map
}

// Studio strip lights reflected by the spindle, platter edge and S-shaped arm.
function lightBox(){
  const faces=Array.from({length:6},(_,side)=>{
    const canvas=document.createElement('canvas')
    canvas.width=canvas.height=128
    const ctx=canvas.getContext('2d')
    const grad=ctx.createLinearGradient(0,0,side%2?0:32,128)
    const bars=side===2?['#fff4de','#565966','#e4e0e0','#2f3137','#fff']:
      ['#1c1b23','#ebf7ff','#100e14','#ffceb1','#14141b']
    bars.forEach((c,i)=>grad.addColorStop(i*.25,c))
    ctx.fillStyle=grad
    ctx.fillRect(0,0,128,128)
    ctx.fillStyle='#fff'
    ctx.fillRect(20,0,6,128)
    ctx.fillRect(80,0,20,128)
    return canvas
  })
  const cube=new T.CubeTexture(faces)
  cube.colorSpace=T.SRGBColorSpace
  cube.needsUpdate=true
  return cube
}

function faceplate(ctx,w,h){
  ctx.fillStyle='#242428'
  ctx.fillRect(0,0,w,h)
  for(let y=0;y<h;y++){
    ctx.fillStyle=y%7<2?'#ffffff06':'#00000009'
    ctx.fillRect(0,y,w,1)
  }
  ctx.scale(w/840,h/480)
  ctx.translate(420,240)
  ctx.strokeStyle='#68686c'
  ctx.lineWidth=.7
  ctx.strokeRect(-408,-230,816,460)
  ctx.strokeRect(-400,-218,155,435)
  ctx.strokeRect(244,-218,156,435)
  ctx.beginPath()
  ctx.arc(0,0,225,0,tau)
  ctx.fillStyle='#080809'
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle='#c3c1b9'
  ctx.font='bold 13px Arial'
  ctx.fillText('NIGHT DIAL',-389,-189)
  ctx.font='bold 8px monospace'
  ctx.fillText('DIRECT DRIVE',-389,-174)
  ctx.fillText('33  /  45',271,109)
  ctx.fillText('PITCH',352,80)
  ctx.fillText('ND–01',354,-195)
  for(const x of [-365,-281]){
    for(const y of [-118,-46,26]){
      ctx.beginPath()
      ctx.arc(x,y,28,.82*Math.PI,2.2*Math.PI)
      ctx.stroke()
    }
    ctx.fillText(x===-365?'CH A':'CH B',x-11,78)
    ctx.fillStyle='#060607'
    ctx.fillRect(x-3,90,6,102)
    ctx.fillStyle='#c3c1b9'
    for(let i=0;i<11;i++)ctx.fillRect(x+13,90+i*10,i%5===0?13:7,.9)
  }
  ctx.fillStyle='#080809'
  ctx.fillRect(360,-60,7,119)
  ctx.fillStyle='#c3c1b9'
  for(let i=0;i<=24;i++)ctx.fillRect(339,-60+i*5,i%4===0?12:6,1)
}
function platterRim(ctx,w,h){
  ctx.fillStyle='#1a191c'
  ctx.fillRect(0,0,w,h)
  for(let j=0;j<4;j++)for(let i=0;i<150;i++){
    ctx.beginPath()
    ctx.ellipse((i+.5)*w/150,j*16+8,j===2?5:3,j===2?6:4,0,0,tau)
    ctx.fillStyle=j===2?'#fcf7ea':'#acaead'
    ctx.fill()
  }
}
// A radial brushed surface. The reflections stay anchored to the lights while the record spins.
const vinylVertex=`
  varying vec2 surface;
  void main(){
    surface=uv*2.0-1.0;
    gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);
  }
`
const vinylFragment=`
  varying vec2 surface;
  uniform float tilt;
  uniform vec3 tint;
  void main(){
    float r=length(surface);
    float a=atan(surface.y,surface.x)+tilt;
    float streak=pow(abs(cos(a-.64)),8.0);
    float soft=pow(abs(sin(a-.96)),16.0);
    float grooves=.5+.5*cos(r*520.0);
    float edge=smoothstep(.0,.24,abs(fract(r*5.0)-.5));
    float cuts=.74+.22*edge+.14*sin(r*85.0);
    vec3 col=vec3(.008,.008,.012)+vec3(.17,.18,.20)*streak*streak+tint*.22*soft;
    col*=cuts*(.70+.48*grooves);
    if(r>.965)col*=1.8;
    gl_FragColor=vec4(col,1.0);
    #include <colorspace_fragment>
  }
`

export function createDeck(canvas){
  const renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true})
  renderer.setPixelRatio(Math.min(window.devicePixelRatio,1.65))
  const scene=new T.Scene()
  const camera=new T.PerspectiveCamera(18.5,2,.1,50)
  const envMap=lightBox()
  const chrome=new T.MeshPhongMaterial({color:0xbdbec4,envMap,combine:T.MixOperation,reflectivity:.84,shininess:90})
  const steel=new T.MeshPhongMaterial({color:0x55535a,envMap,combine:T.MixOperation,reflectivity:.36,shininess:60})
  const black=new T.MeshPhongMaterial({color:0x17161a,shininess:14,specular:0x17161a})
  const rubber=new T.MeshLambertMaterial({color:0x08070a})
  const led=new T.MeshBasicMaterial({color:0xff8644})
  const white=new T.MeshBasicMaterial({color:0xfff5da})
  const plate=new T.MeshPhongMaterial({map:texture(1024,576,faceplate),specular:0x16161e,shininess:16})
  const dots=new T.MeshPhongMaterial({map:texture(2048,64,platterRim),shininess:36})
  const labelMap=texture(512,512)
  const label=new T.MeshBasicMaterial({map:labelMap})
  const vinyl=new T.ShaderMaterial({
    vertexShader:vinylVertex,fragmentShader:vinylFragment,
    uniforms:{tilt:{value:0},tint:{value:new T.Color(0xff8644)}}
  })
  const base=new T.Group(),record=new T.Group()
  scene.add(base)
  base.add(record)
  // Bake fixed hardware into one draw per material.
  const batches=new Map()
  function part(geo,mat,x,y,z,rx=0,ry=0,rz=0){
    geo.rotateX(rx).rotateY(ry).rotateZ(rz).translate(x,y,z)
    const group=batches.get(mat)||[]
    group.push(geo.index?geo.toNonIndexed():geo)
    batches.set(mat,group)
  }
  const box=(m,x,y,z,w,h,d,r=0)=>part(r?new RoundedBoxGeometry(w,h,d,2,r):new T.BoxGeometry(w,h,d),m,x,y,z)
  const cylinder=(m,x,y,z,r,h,n=32)=>part(new T.CylinderGeometry(r,r,h,n),m,x,y,z)
  const circular=(m,y,r)=>part(new T.CircleGeometry(r,128),m,0,y,0,-Math.PI/2)
  // Rubber isolation feet, machined chassis and printed control plate.
  for(const x of [-3.6,3.6])for(const z of [-1.88,1.88]){
    cylinder(rubber,x,-.65,z,.34,.26)
    cylinder(steel,x,-.58,z,.35,.045)
  }
  box(rubber,0,-.38,0,8.45,.38,4.88,.12)
  box(steel,0,-.16,0,8.48,.25,4.92,.09)
  box(black,0,-.045,0,8.47,.11,4.9,.055)
  part(new T.PlaneGeometry(8.4,4.8),plate,0,.012,0,-Math.PI/2)
  for(const x of [-4.1,4.1])for(const z of [-2.3,2.3]){
    cylinder(steel,x,.028,z,.052,.022,12)
    box(rubber,x,.042,z,.067,.006,.016)
  }
  // Platter, strobe dots, vinyl, paper label and spindle.
  cylinder(rubber,0,.066,0,2.21,.1,128)
  cylinder(chrome,0,.155,0,2.165,.18,128)
  const strobe=new T.Mesh(new T.CylinderGeometry(2.17,2.17,.135,128,1,true),dots)
  strobe.position.y=.16
  record.add(strobe)
  cylinder(rubber,0,.275,0,2.135,.07,128)
  circular(vinyl,.315,2.12)
  const paper=new T.Mesh(new T.CircleGeometry(.804,96),label)
  paper.rotation.x=-Math.PI/2
  paper.position.y=.323
  record.add(paper)
  cylinder(chrome,0,.39,0,.042,.14,16)
  // Equalizer knobs, line faders, center LED ladders.
  for(const x of [-3.65,-2.81]){
    for(const z of [-1.18,-.46,.26]){
      cylinder(rubber,x,.04,z,.24,.045)
      cylinder(black,x,.2,z,.195,.31)
      cylinder(steel,x,.365,z,.18,.025)
      cylinder(black,x,.384,z,.145,.015)
      box(white,x,.395,z-.085,.023,.015,.12)
    }
    const z=x< -3?1.19:1.52
    box(rubber,x,.07,z,.49,.14,.24,.04)
    box(black,x,.15,z,.46,.08,.21,.022)
    box(white,x,.194,z,.44,.01,.028)
  }
  for(let i=0;i<17;i++)for(const x of [-3.29,-3.18]){
    box(i<(x< -3.2?13:15)?led:steel,x,.035,.54-i*.117,.066,.022,.075)
  }
  // Anti-skate, pitch slider and two illuminated cue keys.
  cylinder(rubber,2.89,.11,.1,.25,.17)
  cylinder(steel,2.89,.23,.1,.19,.14)
  cylinder(black,2.89,.305,.1,.14,.03)
  box(rubber,3.63,.09,.17,.47,.125,.24,.025)
  box(chrome,3.63,.158,.17,.46,.015,.04)
  for(const x of [2.91,3.59]){
    cylinder(rubber,x,.045,1.62,.31,.065)
    cylinder(x===2.91?led:white,x,.081,1.62,.263,.035)
    cylinder(black,x,.128,1.62,.215,.058)
  }
  // Aluminum S arm with counterweight, pivot bearing and headshell.
  cylinder(rubber,2.96,.085,-1.39,.59,.14,64)
  cylinder(steel,2.96,.22,-1.39,.52,.19,64)
  cylinder(black,2.96,.36,-1.39,.38,.16)
  cylinder(chrome,2.96,.51,-1.39,.26,.19)
  cylinder(black,2.96,.628,-1.39,.22,.085)
  const armPoints=[
    [3.25,.55,-2.03],[2.96,.55,-1.39],[2.42,.55,-.21],[2.11,.53,.60],
    [1.85,.52,.97],[1.45,.50,1.08],[1.17,.49,1.32]
  ].map(p=>new T.Vector3(...p))
  part(new T.TubeGeometry(new T.CatmullRomCurve3(armPoints),48,.055,12,false),chrome,0,0,0)
  for(let i=0;i<4;i++)part(new T.CylinderGeometry(.188,.188,.085,32),i===2?chrome:black,3.14+i*.044,.55,-1.77-i*.088,Math.PI/2,-.454)
  part(new RoundedBoxGeometry(.22,.12,.44,2,.028),black,1.12,.473,1.36,0,-.8)
  part(new T.BoxGeometry(.17,.075,.16),led,1.05,.38,1.43,0,-.8)
  for(const [material,geos] of batches){
    base.add(new T.Mesh(mergeGeometries(geos),material))
    geos.forEach(geo=>geo.dispose())
  }
  batches.clear()
  scene.add(new T.HemisphereLight(0xfff1da,0x9e8399,1.28))
  const key=new T.DirectionalLight(0xffeed8,1.85)
  key.position.set(-4,6,3)
  const rim=new T.DirectionalLight(0xff8039,3.2)
  rim.position.set(4,2,-5)
  scene.add(key,rim)
  let playing=false,last=0,angle=0,jog=0,frame=0,disposed=false
  let x=0,y=0,tx=0,ty=0
  function draw(){
    base.rotation.y=-.105+x*.26
    camera.position.set(0,6.75+y*1.72,13.1)
    camera.lookAt(0,-.16,0)
    vinyl.uniforms.tilt.value=x*.42
    record.rotation.y=angle+jog
    renderer.render(scene,camera)
  }
  function tick(time){
    if(!playing||disposed)return
    frame=requestAnimationFrame(tick)
    if(time-last<1000/32)return
    const dt=Math.min((time-last)/1000,.075)
    angle-=dt*.82
    x+=(tx-x)*dt*5
    y+=(ty-y)*dt*5
    last=time
    draw()
  }
  function resize(){
    const {clientWidth:w,clientHeight:h}=canvas
    if(disposed||!w||!h)return
    renderer.setSize(w,h,false)
    camera.aspect=w/h
    camera.fov=18.5*Math.max(1,2.02/camera.aspect)
    camera.updateProjectionMatrix()
    draw()
  }
  const sizing=new ResizeObserver(resize)
  sizing.observe(canvas)
  resize()
  return {
    look(a,b){tx=a;ty=b},
    jog(a){jog=a;if(!playing)draw()},
    setPlaying(value){
      if(playing===value)return
      playing=value
      cancelAnimationFrame(frame)
      if(value)frame=requestAnimationFrame(tick)
    },
    setArtist(artist){
      const color=ink(artist.id)
      const ctx=labelMap.image.getContext('2d')
      ctx.fillStyle=color
      ctx.fillRect(0,0,512,512)
      ctx.strokeStyle='#181415'
      ctx.lineWidth=6
      for(const radius of [220,232]){
        ctx.beginPath()
        ctx.arc(256,256,radius,0,tau)
        ctx.stroke()
      }
      ctx.fillStyle='#181415'
      ctx.textAlign='center'
      ctx.font='bold 50px Arial'
      ctx.fillText(artist.name.toUpperCase(),256,172,356)
      ctx.font='bold 30px monospace'
      ctx.fillText('NIGHT DIAL',256,365)
      ctx.beginPath()
      ctx.arc(256,256,31,0,tau)
      ctx.fill()
      labelMap.needsUpdate=true
      led.color.set(color)
      rim.color.set(color)
      vinyl.uniforms.tint.value.set(color)
      draw()
    },
    dispose(){
      disposed=true
      cancelAnimationFrame(frame)
      sizing.disconnect()
      scene.traverse(obj=>{
        obj.geometry?.dispose()
        obj.material?.map?.dispose()
        obj.material?.dispose()
      })
      envMap.dispose()
      renderer.dispose()
    }
  }
}