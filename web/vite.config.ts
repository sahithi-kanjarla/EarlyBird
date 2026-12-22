import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

const DATA_DIR = resolve(import.meta.dirname, '../data')
const LISTS = ['jobs', 'companies_index', 'startups', 'startups_older', 'hiring_companies', 'opportunities', 'news', 'posts'].map((n) => `${n}.json`)
const FEED = new RegExp(`^(${LISTS.join('|').replaceAll('.', '\\.')}|details/\\d{2}\\.json)$`)

function feedFiles(): string[] {
  const details = resolve(DATA_DIR, 'details')
  const shards = existsSync(details) ? readdirSync(details).map((f) => `details/${f}`) : []
  return [...LISTS, ...shards].filter((f) => FEED.test(f))
}

interface LogoFile {
  logos: Record<string, { name: string; type: string; data: string }>
}

/** data/logos.json holds every logo as base64. The site gets one small file per company and
 *  an index of [name, type] by domain, so a page loads only the logos it shows. */
function logoFiles(): Map<string, Buffer> {
  const file = resolve(DATA_DIR, 'logos.json')
  const out = new Map<string, Buffer>()
  if (!existsSync(file)) return out
  const index: Record<string, [string, string]> = {}
  for (const [domain, l] of Object.entries((JSON.parse(readFileSync(file, 'utf8')) as LogoFile).logos)) {
    if (!/^[a-z0-9.-]+$/i.test(domain) || !/^(webp|svg)$/.test(l.type)) continue
    index[domain] = [l.name, l.type]
    out.set(`logos/${domain}.${l.type}`, Buffer.from(l.data, 'base64'))
  }
  out.set('logos/index.json', Buffer.from(JSON.stringify(index)))
  return out
}
const LOGO_TYPE: Record<string, string> = { webp: 'image/webp', svg: 'image/svg+xml', json: 'application/json' }

/** Serve the pipeline's data/*.json at ./data/ in dev, and copy it into the build. */
function pipelineData(): Plugin {
  return {
    name: 'jobscoop-pipeline-data',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const name = req.url?.split('?')[0].replace(/^\/data\//, '')
        if (name?.startsWith('logos/')) {
          const logo = logoFiles().get(decodeURIComponent(name))
          res.statusCode = logo ? 200 : 404
          res.setHeader('Content-Type', LOGO_TYPE[name.split('.').pop()!] ?? 'text/plain')
          return void res.end(logo ?? '')
        }
        if (!req.url?.startsWith('/data/') || !name || !FEED.test(name)) return next()
        const file = resolve(DATA_DIR, name)
        if (!existsSync(file)) {
          res.statusCode = 404
          res.end('Run `uv run python -m pipeline jobs` first.')
          return
        }
        res.setHeader('Content-Type', 'application/json')
        res.end(readFileSync(file))
      })
    },
    generateBundle() {
      for (const [name, source] of logoFiles()) this.emitFile({ type: 'asset', fileName: `data/${name}`, source })
      for (const name of feedFiles()) {
        const file = resolve(DATA_DIR, name)
        if (existsSync(file)) {
          this.emitFile({ type: 'asset', fileName: `data/${name}`, source: readFileSync(file) })
        }
      }
    },
  }
}

// base './' so the build works under any GitHub Pages sub-path or on Vercel.
export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss(), pipelineData()],
})
