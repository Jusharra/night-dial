import {FFmpeg} from '@ffmpeg/ffmpeg'
import {loadBrowserFFmpeg,probe} from './browser-render.js'
import {isHourMaster,loopSamples,musicRate,musicSeconds} from '../supabase/functions/_shared/music-recipe.ts'

const loop='music-loop.wav'
const master='music-hour.mp3'

export async function renderLoop(ffmpeg,recipe,load,progress){
  const samples=loopSamples(recipe),duration=samples/musicRate
  const files=[]
  for(const [index,track] of recipe.tracks.entries()){
    progress(`Reading audio ${index+1} of ${recipe.tracks.length}…`)
    await ffmpeg.writeFile('music-input',await load(track.id))
    const info=await probe(ffmpeg,'music-input','format=duration:stream=codec_type')
    if(!info.streams.some(s=>s.codec_type==='audio')||Number(info.format.duration)<recipe.start+duration-.002){
      throw Error(`Audio ${index+1} ends before the loop out point. Choose a shorter loop or an earlier start.`)
    }
    const file=`music-stem-${index}.wav`
    const code=await ffmpeg.exec(['-ss',String(recipe.start),'-i','music-input','-map','0:a:0',
      '-af',`aresample=${musicRate},atrim=end_sample=${samples}`,'-ac','2','-c:a','pcm_s16le',file])
    await ffmpeg.deleteFile('music-input')
    if(code)throw Error(`Audio ${index+1} could not be decoded.`)
    files.push(file)
  }
  progress('Mixing the loop…')
  const filters=recipe.tracks.map(({db},index)=>`[${index}:a]volume=${db}dB[a${index}]`)
  const channels=recipe.tracks.map((_,index)=>`[a${index}]`).join('')
  // Short edge fades prevent a click without moving the beat grid.
  const edge=240
  filters.push(`${channels}amix=inputs=${files.length}:duration=shortest:normalize=0,alimiter=limit=0.95:level=0:latency=1,afade=t=in:ns=${edge},afade=t=out:ss=${samples-edge}:ns=${edge},atrim=end_sample=${samples}`)
  const code=await ffmpeg.exec([...files.flatMap(file=>['-i',file]),'-filter_complex',filters.join(';'),'-c:a','pcm_s16le',loop])
  for(const file of files)await ffmpeg.deleteFile(file)
  if(code)throw Error('The loop could not be mixed.')
  const info=await probe(ffmpeg,loop,'format=duration')
  if(Math.abs(Number(info.format.duration)-duration)>1/musicRate)throw Error('The audio did not reach the loop out point. Try a slightly shorter loop.')
}

export async function renderHour(ffmpeg){
  const code=await ffmpeg.exec(['-stream_loop','-1','-i',loop,'-t',String(musicSeconds),'-af','afade=t=out:st=3599:d=1',
    '-c:a','libmp3lame','-b:a','96k','-ar',String(musicRate),'-ac','2','-id3v2_version','0','-write_id3v1','0','-write_xing','1',master])
  if(code)throw Error('The one-hour mix could not be encoded.')
  const info=await probe(ffmpeg,master,'format=duration')
  const file=await ffmpeg.readFile(master)
  if(Math.abs(Number(info.format.duration)-musicSeconds)>.1||!isHourMaster(file.subarray(0,52),file.length)){
    throw Error('The output did not match the one-hour master format.')
  }
  return file
}

export function createMusicRenderer(){
  const ffmpeg=new FFmpeg()
  return {
    async prepare(recipe,load,progress){
      await loadBrowserFFmpeg(ffmpeg)
      await renderLoop(ffmpeg,recipe,load,progress)
    },
    async preview(){return ffmpeg.readFile(loop)},
    async master(){return renderHour(ffmpeg)},
    close(){ffmpeg.terminate()}
  }
}
