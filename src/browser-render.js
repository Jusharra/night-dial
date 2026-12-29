import {FFmpeg} from '@ffmpeg/ffmpeg'

const output='release.mp4'
const chunkSize=4*1024*1024

export async function probe(ffmpeg,input,entries){
  const code=await ffmpeg.ffprobe(['-v','error','-show_entries',entries,'-of','json',input,'-o','probe.json'])
  if(code)throw Error('FFmpeg could not read the media duration or format.')
  const info=JSON.parse(await ffmpeg.readFile('probe.json','utf8'))
  await ffmpeg.deleteFile('probe.json')
  return info
}

export function loadBrowserFFmpeg(ffmpeg){
  const folder=new URL('/ffmpeg/',location.href)
  return ffmpeg.load({coreURL:new URL('ffmpeg-core.js',folder).href,wasmURL:new URL('ffmpeg-core.wasm',folder).href})
}

export async function assembleRelease(ffmpeg,{seconds,clips,loadAudio,loadClip,progress}){
  const vertical=seconds===16
  const [width,height]=vertical?[720,1280]:[1280,720]
  const cut=seconds<3600&&clips.length>seconds/8?4:8
  if(![16,120,3600].includes(seconds)||clips.length<2||clips.length>seconds/cut)throw Error('Choose approved clips for this release length.')
  await ffmpeg.writeFile('soundtrack',await loadAudio())
  const source=await probe(ffmpeg,'soundtrack','stream=codec_type,duration')
  const audioDuration=Number(source.streams.find(s=>s.codec_type==='audio')?.duration)
  if(!Number.isFinite(audioDuration)||audioDuration<seconds-.1||(seconds===3600&&Math.abs(audioDuration-seconds)>.5)){
    throw Error(seconds===3600?'Choose a one-hour soundtrack.':'Choose music at least as long as this release.')
  }
  const files=[]
  for(const [index,clip] of clips.entries()){
    progress(`Preparing movement ${index+1} of ${clips.length}…`)
    const file=`movement-${index}.mp4`
    await ffmpeg.writeFile('take.mp4',await loadClip(clip))
    const filter=`fps=24,scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setsar=1,tpad=stop_mode=clone:stop_duration=0.25`
    const code=await ffmpeg.exec(['-i','take.mp4','-map','0:v:0','-vf',filter,'-t',String(cut),'-an','-sn',
      '-c:v','libx264','-preset','veryfast','-pix_fmt','yuv420p','-crf','23','-maxrate',seconds===3600?'900k':'2100k',
      '-bufsize',seconds===3600?'1800k':'4200k','-threads','1','-filter_threads','1','-bf','0','-video_track_timescale','24000',file])
    await ffmpeg.deleteFile('take.mp4')
    if(code)throw Error(`Movement ${index+1} could not be encoded.`)
    const info=await probe(ffmpeg,file,'format=duration')
    const length=Number(info.format.duration)
    if(!Number.isFinite(length)||Math.abs(length-cut)>.03)throw Error(`Movement ${index+1} is too short for the selected cut.`)
    files.push(file)
  }
  const cuts=Array.from({length:seconds/cut},(_,index)=>`file ${files[index%files.length]}\nduration ${cut}`).join('\n')
  await ffmpeg.writeFile('edit.ffconcat',new TextEncoder().encode(`ffconcat version 1.0\n${cuts}\n`))
  progress('Joining the movements and soundtrack…')
  const code=await ffmpeg.exec(['-f','concat','-safe','0','-i','edit.ffconcat','-i','soundtrack',
    '-map','0:v:0','-map','1:a:0','-c:v','copy','-c:a','aac','-b:a','128k','-af','apad',
    '-threads','1','-t',String(seconds),'-movflags','+faststart',output])
  if(code)throw Error('FFmpeg could not assemble this release.')
  const {format,streams}=await probe(ffmpeg,output,'format=duration,size:stream=codec_type,duration,width,height')
  const video=streams.find(s=>s.codec_type==='video'),audio=streams.find(s=>s.codec_type==='audio')
  const durations=[format.duration,video?.duration,audio?.duration].map(Number)
  if(durations.some(d=>!Number.isFinite(d)||Math.abs(d-seconds)>.05)||video.width!==width||video.height!==height){
    throw Error('The rendered file did not match the required duration or orientation.')
  }
  return Number(format.size)
}

export function createRenderer(){
  const ffmpeg=new FFmpeg()
  return {
    async render(plan){
      await loadBrowserFFmpeg(ffmpeg)
      return assembleRelease(ffmpeg,plan)
    },
    async save(filename){
      let handle
      if(typeof window.showSaveFilePicker==='function'){
        try{handle=await window.showSaveFilePicker({suggestedName:filename,types:[{description:'MP4 video',accept:{'video/mp4':['.mp4']}}]})}
        catch(err){if(err.name!=='SecurityError')throw err}
      }
      if(handle){
        const descriptor=await ffmpeg.open(output,'r')
        let stream
        try{
          stream=await handle.createWritable()
          for(let bytes=await ffmpeg.read(descriptor,chunkSize);bytes.length;bytes=await ffmpeg.read(descriptor,chunkSize))await stream.write(bytes)
          await stream.close()
        }catch(err){await stream?.abort().catch(()=>{});throw err}
        finally{await ffmpeg.close(descriptor)}
        return
      }
      const url=URL.createObjectURL(new Blob([await ffmpeg.readFile(output)],{type:'video/mp4'}))
      const link=document.createElement('a')
      link.href=url;link.download=filename;link.click()
      setTimeout(()=>URL.revokeObjectURL(url),60000)
    },
    close(){ffmpeg.terminate()}
  }
}
