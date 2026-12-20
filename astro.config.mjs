import { defineConfig } from 'astro/config'
import {mkdirSync,copyFileSync} from 'node:fs'
mkdirSync('public/media',{recursive:true})
for(const file of ['last-train.mp4','teaser.mp4','after-hours.mp3']) copyFileSync('renders/'+file,'public/media/'+file)
copyFileSync('src/owner.js','public/owner.js')
copyFileSync('sol.png','public/sol.png')
export default defineConfig({ vite: { css: { postcss: { plugins: [] } } } })
