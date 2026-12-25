import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import siteConfig from './site.config.json' with { type: 'json' }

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

/** What the built page may load and talk to. Everything else is blocked, so code that got into the
 *  page by a mistake could not load more code or send data to its own server. A <meta> tag cannot
 *  set `frame-ancestors`; main.tsx refuses to run inside another page instead. */
export function securityPolicy(jobsUrl = process.env.VITE_JOBS_URL): string {
  const google = 'https://accounts.google.com'
  const ai = siteConfig.aiProviders.map((p) => new URL(p.baseUrl).origin)
  const feed = jobsUrl && /^https?:/.test(jobsUrl) ? [new URL(jobsUrl).origin] : []
  const boards = ['https://api.ashbyhq.com', 'https://api.lever.co', 'https://boards-api.greenhouse.io'] // full job descriptions
  const gmail = ['https://script.google.com', 'https://script.googleusercontent.com'] // the user's own script
  const rules: Record<string, string[]> = {
    'default-src': ["'none'"],
    'script-src': ["'self'", `${google}/gsi/client`],
    'style-src': ["'self'", "'unsafe-inline'"], // Google's sign-in script writes its own styles
    'img-src': ["'self'", 'data:', 'blob:'],
    'font-src': ["'self'", 'data:'],
    'connect-src': ["'self'", 'data:', ...feed, ...boards, ...gmail, ...ai, google, 'https://www.googleapis.com', 'https://oauth2.googleapis.com', 'http://127.0.0.1:8765'], // data: the small sample files are part of the page
    'frame-src': ["'self'", 'blob:', google], // the resume preview is a blob
    'worker-src': ["'self'"],
    'manifest-src': ["'self'"],
    'form-action': ['https://www.overleaf.com'],
    'base-uri': ["'none'"],
    'object-src': ["'none'"],
  }
  return Object.entries(rules).map(([k, v]) => `${k} ${[...new Set(v)].join(' ')}`).join('; ')
}

/** Only in the build: the dev server needs inline scripts. */
function security(): Plugin {
  return {
    name: 'jobscoop-security',
    apply: 'build',
    transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: securityPolicy() }, injectTo: 'head-prepend' }],
  }
}

// base './' so the build works under any GitHub Pages sub-path or on Vercel.
export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss(), pipelineData(), security()],
})
