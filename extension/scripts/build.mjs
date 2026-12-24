// Builds the folder Chrome loads: extension/dist
// A fork can point it at its own web app: JOBSCOOP_SITE=https://you.github.io/JobScoop/ npm run build
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const at = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url))
const site = new URL(process.env.JOBSCOOP_SITE || 'https://sahithi-kanjarla.github.io/JobScoop/')
if (site.protocol !== 'https:' || !site.pathname.endsWith('/') || site.search || site.hash) throw new Error('JOBSCOOP_SITE must be an https address that ends with /')
rmSync(at('dist'), { recursive: true, force: true })
mkdirSync(at('dist'))
cpSync(at('static'), at('dist'), { recursive: true })
const manifest = JSON.parse(readFileSync(at('static/manifest.json'), 'utf8'))
manifest.externally_connectable.matches = [`${site.href}*`]
writeFileSync(at('dist/manifest.json'), JSON.stringify(manifest, null, 2))
const common = { bundle: true, target: 'chrome120', outdir: at('dist'), logLevel: 'warning', legalComments: 'none', define: { __JOBSCOOP_SITE__: JSON.stringify(site.href) } }
await build({ ...common, format: 'esm', entryPoints: ['background', 'panel', 'run', 'settings'].map((n) => at(`src/${n}.ts`)) })
await build({ ...common, format: 'iife', entryPoints: ['content', 'submit'].map((n) => at(`src/${n}.ts`)) })
console.log('Built extension/dist')
