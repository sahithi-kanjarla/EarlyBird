import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

const DATA_DIR = resolve(import.meta.dirname, '../data')
const LISTS = ['jobs', 'companies_index', 'startups', 'opportunities', 'news', 'posts', 'logos'].map((n) => `${n}.json`)
const FEED = new RegExp(`^(${LISTS.join('|').replaceAll('.', '\\.')}|details/\\d{2}\\.json)$`)

function feedFiles(): string[] {
  const details = resolve(DATA_DIR, 'details')
  const shards = existsSync(details) ? readdirSync(details).map((f) => `details/${f}`) : []
  return [...LISTS, ...shards].filter((f) => FEED.test(f))
}

/** Serve the pipeline's data/*.json at ./data/ in dev, and copy it into the build. */
function pipelineData(): Plugin {
  return {
    name: 'jobscoop-pipeline-data',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const name = req.url?.split('?')[0].replace(/^\/data\//, '')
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
