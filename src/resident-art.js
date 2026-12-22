// Stable record sleeves for artists without a public portrait or video.
// The colors are shared by the listener, deck label and owner workspace.
const inks=['#ff8644','#7bd5ac','#c39aff','#ffad63','#7ec4fe','#ff8baa','#e2df84','#70e1df']
export function ink(id){
  return inks[Math.abs((Number(id)||1)-1)%inks.length]
}
export function drawSleeve(canvas,artist){
  const ctx=canvas.getContext('2d'),id=Number(artist.id)||1
  const color=ink(id)
  canvas.width=canvas.height=1000
  const glow=ctx.createRadialGradient(530,410,30,500,480,700)
  glow.addColorStop(0,color+'77')
  glow.addColorStop(.65,color+'30')
  glow.addColorStop(1,'#101012')
  ctx.fillStyle='#101012'
  ctx.fillRect(0,0,1000,1000)
  ctx.fillStyle=glow
  ctx.fillRect(0,0,1000,1000)
  ctx.translate(500,460)
  // A different family of curves on each sleeve. All use one spot color.
  ctx.rotate((id%8-4)*.125)
  ctx.strokeStyle=color
  for(let i=0;i<52;i++){
    const t=i/51
    ctx.lineWidth=1.6+(1-t)*3
    ctx.globalAlpha=1-.55*t
    ctx.beginPath()
    switch(id%4){
      case 0:ctx.ellipse(0,0,90+t*250,340,t*2.8,0,2*Math.PI);break
      case 1:ctx.arc(Math.sin(t*5)*75,0,70+t*298,0,2*Math.PI);break
      case 2:ctx.ellipse(0,0,115,350,Math.PI*t,0,Math.PI*2);break
      default:ctx.ellipse(0,195-t*390,300-70*Math.cos(t*6.28),150,.45*Math.sin(t*6.28),0,2*Math.PI)
    }
    ctx.stroke()
  }
  ctx.setTransform(1,0,0,1,0,0)
  ctx.globalAlpha=1
  ctx.fillStyle='#f7f0df'
  ctx.textAlign='center'
  ctx.font='900 110px Arial,sans-serif'
  ctx.letterSpacing='-6px'
  ctx.shadowColor='#110d0caa'
  ctx.shadowBlur=30
  ctx.fillText((artist.show||artist.name).toUpperCase(),500,496,780)
}
