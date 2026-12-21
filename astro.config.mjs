import { defineConfig } from 'astro/config'
import {mkdirSync,copyFileSync,existsSync} from 'node:fs'
mkdirSync('public/media',{recursive:true})
for(const file of ['last-train.mp4','teaser.mp4','after-hours.mp3']) copyFileSync('renders/'+file,'public/media/'+file)
copyFileSync('src/owner.js','public/owner.js')
copyFileSync('sol.png','public/sol.png')
// Copy only to the local, login-protected build. Netlify has its own listener entry.
const review={name:'private-review',hooks:{'astro:build:done':({dir})=>{
  for(const file of ['sol-vale-08.mp4','sol-vale-headphone-08.mp4']){
    const src='private/sol-take/'+file
    if(existsSync(src))copyFileSync(src,new URL('media/'+file,dir))
  }
}}}
export default defineConfig({ integrations:[review], vite: { css: { postcss: { plugins: [] } } } })
