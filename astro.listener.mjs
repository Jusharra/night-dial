import { defineConfig } from 'astro/config'
import {mkdirSync,copyFileSync} from 'node:fs'

// This build never traverses the studio pages or the local public directory.
mkdirSync('listener/assets/media',{recursive:true})
for(const file of ['last-train.mp4','teaser.mp4','after-hours.mp3'])
  copyFileSync('renders/'+file,'listener/assets/media/'+file)
copyFileSync('sol.png','listener/assets/sol.png')
mkdirSync('listener/assets/ffmpeg',{recursive:true})
for(const file of ['ffmpeg-core.js','ffmpeg-core.wasm'])
  copyFileSync('node_modules/@ffmpeg/core/dist/esm/'+file,'listener/assets/ffmpeg/'+file)
export default defineConfig({
  srcDir:'./listener', publicDir:'./listener/assets', outDir:'./listener-dist',
  vite:{css:{postcss:{plugins:[]}}}
})
