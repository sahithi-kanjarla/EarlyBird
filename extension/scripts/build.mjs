// Builds the folder Chrome loads: extension/dist
import { cpSync, mkdirSync, rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const at = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url))
rmSync(at('dist'), { recursive: true, force: true })
mkdirSync(at('dist'))
cpSync(at('static'), at('dist'), { recursive: true })
const common = { bundle: true, target: 'chrome120', outdir: at('dist'), logLevel: 'warning', legalComments: 'none' }
await build({ ...common, format: 'esm', entryPoints: ['background', 'panel', 'settings'].map((n) => at(`src/${n}.ts`)) })
await build({ ...common, format: 'iife', entryPoints: [at('src/content.ts')] })
console.log('Built extension/dist')
