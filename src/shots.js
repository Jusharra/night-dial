import plan from "./sol-plan.json"
import {djMoves} from "../supabase/functions/_shared/dj-moves.ts"
export const rooms=[
 ['Tokyo loft','Amber window light','city',0xff8641],
 ['Bangkok roof','Rose skyline','city',0xff6287],
 ['Seoul lounge','Blue velvet','club',0x639cff],
 ['Chicago warehouse','Steel beams','club',0xc49afe],
 ['Bali shore','Indigo surf','sea',0x36caba],
 ['Atlanta listening room','Brass sconces','club',0xffca54],
 ['Osaka record shop','Vinyl wall','club',0xf77f67],
 ['Paris café','Rain on glass','city',0xa9bcff],
 ['Mediterranean deck','Aegean dusk','sea',0xff9c71],
 ['Downtown loft','Midnight windows','city',0x78e7e2],
 ['Island terrace','Sunset over water','sea',0xfd8378],
 ['After-hours club','Ultraviolet arches','club',0xb28aff]
]
export const moves=djMoves.map(move=>move.label)
export const angles=['Front wide','Side portrait','Mixer detail']
export const seconds=3600
export const clock=t=>String(Math.floor(t/60)).padStart(2,'0')+':'+String(Math.floor(t%60)).padStart(2,'0')
export function library(){
 return plan.map((shot,i)=>({room:Math.floor(i/3),angle:shot.angle,move:shot.move,notes:shot.action}))
}
export function prompt(shot){
 const [name,light]=rooms[shot.room]
 const action=['Pinch the EQ knob between thumb and forefinger, rotate clockwise and release','Press one headphone cup to her ear, tilt her head and listen','Slide the channel fader steadily toward the second deck','Glance up with a small smile, lift a relaxed hand and wave once','Press the lit cue pad with her index finger, then lift it','Shift her weight gently side to side, nodding on the downbeat'][shot.move]??(djMoves[shot.move]??djMoves[5]).prompt
 return ['Eight-second uninterrupted 16:9 cinematic live-action take. Use sol.png as the identity reference. Sol Vale, same face, natural dark curls, ivory headphones, silver hoops and burnt-orange jacket.',name+'. '+light+'.',angles[shot.angle]+'.',action+'. Natural breathing, anatomically correct fingers, grounded contact with the controller. Deep house, 120 BPM. Begin and end in a relaxed mixing stance. No titles, logos or cuts.',shot.notes].join(' ').trim()
}
export function timeline(shots){
 // Four bars per cut. Rotate through the full library before repeating a take.
 return Array.from({length:450},(_,i)=>{
  const pass=Math.floor(i/36),k=i%36
  const shot=(k*[5,7,11,13][pass%4]+pass*3)%36
  return {start:i*8,end:(i+1)*8,shot:shot+1,room:rooms[shots[shot].room][0]}
 })
}
