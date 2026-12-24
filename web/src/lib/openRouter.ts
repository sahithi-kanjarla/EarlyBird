// "Connect OpenRouter": the person signs in at OpenRouter and it gives this site a key of its own
// (OAuth with PKCE, made for pages without a server). Nobody copies or pastes a key.
// https://openrouter.ai/docs/guides/overview/auth/oauth
import { AI_PROVIDERS } from './config'
import { saveSettings } from './aiKey'

const WAIT = 'jobscoop:openrouter'
const TEN_MINUTES = 600_000
interface Waiting {
  verifier: string
  state: string
  at: number
}

const url64 = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const random = () => url64(crypto.getRandomValues(new Uint8Array(32)))
export const challengeOf = async (verifier: string) => url64(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))))

/** The page to send the person to. We suggest a key that ends after 30 days and
 *  can spend one dollar at most, should the account have credit; the person can change both there.
 *  We only ask for free models. */
export async function connectUrl(here: string, now = Date.now()): Promise<string> {
  const w: Waiting = { verifier: random(), state: random(), at: now }
  sessionStorage.setItem(WAIT, JSON.stringify(w))
  const u = new URL('https://openrouter.ai/auth')
  u.search = new URLSearchParams({
    callback_url: here.split(/[?#]/)[0],
    code_challenge: await challengeOf(w.verifier),
    code_challenge_method: 'S256',
    state: w.state,
    key_label: 'JobScoop',
    limit: '1',
    expiration: '30-days',
  }).toString()
  return u.href
}

/** The code in the address after the person comes back, if it is an answer to our own question. */
export function returnedCode(search: string, now = Date.now()): { code: string; verifier: string } | null {
  const q = new URLSearchParams(search)
  const code = q.get('code')
  const raw = sessionStorage.getItem(WAIT)
  if (!code || !raw) return null
  sessionStorage.removeItem(WAIT) // one try
  const w = JSON.parse(raw) as Waiting
  return q.get('state') === w.state && now - w.at < TEN_MINUTES ? { code, verifier: w.verifier } : null
}

/** Swap the code for a key and keep it in this tab. */
export async function finishConnect(got: { code: string; verifier: string }, fetcher: typeof fetch = fetch): Promise<void> {
  const r = await fetcher('https://openrouter.ai/api/v1/auth/keys', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: got.code, code_verifier: got.verifier, code_challenge_method: 'S256' }),
  })
  const key: unknown = r.ok ? (await r.json()).key : null
  if (typeof key !== 'string' || !key) throw new Error('OpenRouter did not connect. Please try again.')
  const p = AI_PROVIDERS.find((x) => x.baseUrl.startsWith('https://openrouter.ai/'))!
  saveSettings({ baseUrl: p.baseUrl, model: p.model, apiKey: key })
}
