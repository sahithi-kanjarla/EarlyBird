import { beforeEach, describe, expect, it, vi } from 'vitest'
import siteConfig from '../../site.config.json'
import policySource from '../../vite.config.ts?raw'
import { forgetLocked, isLockedKey, keyWasMoved, loadSettings, lockedFor, lockKey, moveOldKey, saveSettings, unlockKey } from './aiKey'
import { callLlm, jsonIn } from './byok'
import { googleClientId } from './config'
import { challengeOf, connectUrl, finishConnect, returnedCode } from './openRouter'
import { exportTracker, emptyTracker } from './tracker'

class Box {
  m = new Map<string, string>()
  getItem = (k: string) => this.m.get(k) ?? null
  setItem = (k: string, v: string) => void this.m.set(k, v)
  removeItem = (k: string) => void this.m.delete(k)
  get all() {
    return [...this.m.values()].join('\n')
  }
}
let local: Box
let tab: Box
const KEY = 'made-up-key-for-tests'
const S = { baseUrl: 'https://api.groq.com/openai/v1', model: 'm', apiKey: KEY }
beforeEach(() => {
  local = new Box()
  tab = new Box()
  vi.stubGlobal('localStorage', local)
  vi.stubGlobal('sessionStorage', tab)
  vi.stubGlobal('window', new EventTarget())
})

describe('the AI key', () => {
  it('is kept for the tab only', () => {
    saveSettings(S)
    expect(loadSettings()).toEqual(S)
    expect(local.all).not.toContain(KEY)
    saveSettings(null)
    expect(loadSettings()).toBeNull()
  })
  it('is locked with a passphrase when remembered', async () => {
    await lockKey(S, 'correct horse battery')
    expect(local.all).not.toContain(KEY)
    expect(lockedFor()).toBe(S.baseUrl)
    saveSettings(null) // the tab was closed
    expect(loadSettings()).toBeNull()
    await expect(unlockKey('wrong horse battery')).rejects.toThrow(/does not open/)
    expect(loadSettings()).toBeNull()
    await unlockKey('correct horse battery')
    expect(loadSettings()).toEqual(S)
    forgetLocked()
    expect(lockedFor()).toBeNull()
  })
  it('refuses weak passphrases', async () => {
    await expect(lockKey(S, 'short')).rejects.toThrow(/at least 12/)
    await expect(lockKey(S, 'aaaaaaaaaaaaaaaa')).rejects.toThrow(/harder/)
    expect(local.m.size).toBe(0)
  })
  it('does not open when someone changed where it is sent', async () => {
    await lockKey(S, 'correct horse battery')
    saveSettings(null)
    const l = JSON.parse(local.getItem('jobscoop.byok.locked')!)
    local.setItem('jobscoop.byok.locked', JSON.stringify({ ...l, baseUrl: 'https://evil.example/v1' }))
    await expect(unlockKey('correct horse battery')).rejects.toThrow()
    local.setItem('jobscoop.byok.locked', JSON.stringify({ ...l, rounds: 1 }))
    expect(lockedFor()).toBeNull()
  })
  it('moves an old plain key out of the shared storage', () => {
    local.setItem('jobscoop.byok', JSON.stringify(S))
    expect(moveOldKey()).toBe(true)
    expect(local.all).not.toContain(KEY)
    expect(loadSettings()).toEqual(S)
    expect(keyWasMoved()).toBe(true)
    expect(moveOldKey()).toBe(false)
  })
  it('removes an old entry it cannot read', () => {
    local.setItem('jobscoop.byok', '{broken')
    expect(moveOldKey()).toBe(false)
    expect(local.m.size).toBe(0)
  })
  it('knows whether the open key is the locked one', async () => {
    await lockKey(S, 'correct horse battery')
    expect(isLockedKey()).toBe(true)
    saveSettings({ ...S, apiKey: 'another' })
    expect(isLockedKey()).toBe(false)
  })
  it('uses a Google pass only for the account it belongs to', async () => {
    const { pass, passFor, setPassAccount } = await import('./google')
    tab.setItem('jobscoop:google-pass', JSON.stringify({ token: 't', until: Date.now() + 1000 }))
    expect(passFor('x')).toBeNull()
    setPassAccount('x')
    expect([pass(), passFor('x'), passFor('y')]).toEqual(['t', 't', null])
  })
  it('is never in an export', () => {
    saveSettings(S)
    expect(exportTracker(emptyTracker())).not.toContain(KEY)
  })
})

describe('Connect OpenRouter', () => {
  it('follows PKCE: the challenge goes out, the verifier only to OpenRouter', async () => {
    // RFC 7636, appendix B
    expect(await challengeOf('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM')
    const u = new URL(await connectUrl('https://me.github.io/JobScoop/?x=1#/profile', 1000))
    expect(u.origin).toBe('https://openrouter.ai')
    expect(u.searchParams.get('callback_url')).toBe('https://me.github.io/JobScoop/')
    const { verifier, state } = JSON.parse(tab.getItem('jobscoop:openrouter')!)
    expect(u.href).not.toContain(verifier)
    expect(returnedCode(`?code=abc&state=${state}`, 2000)).toEqual({ code: 'abc', verifier })
    expect(returnedCode(`?code=abc&state=${state}`, 2000)).toBeNull() // one try
  })
  it('ignores a code we did not ask for, a wrong state and a late answer', async () => {
    expect(returnedCode('?code=abc&state=x')).toBeNull()
    await connectUrl('https://a.example/', 0)
    expect(returnedCode('?code=abc&state=wrong', 1)).toBeNull()
    const u = new URL(await connectUrl('https://a.example/', 0))
    expect(returnedCode(`?code=abc&state=${u.searchParams.get('state')}`, 601_000)).toBeNull()
  })
  it('keeps the key it gets for the tab only, with a free model', async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ key: KEY })))
    await finishConnect({ code: 'c', verifier: 'v' }, fetcher as unknown as typeof fetch)
    expect(loadSettings()).toEqual({ baseUrl: 'https://openrouter.ai/api/v1', model: 'openrouter/free', apiKey: KEY })
    expect(local.all).not.toContain(KEY)
    await expect(finishConnect({ code: 'c', verifier: 'v' }, (async () => new Response('', { status: 403 })) as unknown as typeof fetch)).rejects.toThrow(/did not connect/)
  })
})

describe('one AI client', () => {
  it('uses the AI in the browser without any request', async () => {
    const destroy = vi.fn()
    vi.stubGlobal('LanguageModel', { availability: async () => 'available', create: async () => ({ prompt: async () => 'Sure: {"draft":"hi"}', destroy }) })
    local.setItem('jobscoop:browser-ai', 'on')
    const never = (() => assertNever()) as unknown as typeof fetch
    expect(await callLlm(loadSettings()!, 'x', never)).toEqual({ draft: 'hi' })
    expect(destroy).toHaveBeenCalled()
    vi.unstubAllGlobals()
  })
  it('uses the model of today when a key was saved with one that is switched off', async () => {
    const sent: Record<string, unknown>[] = []
    const answer = (async (_: string, o: RequestInit) => {
      sent.push(JSON.parse(String(o.body)))
      return new Response(JSON.stringify({ choices: [{ message: { content: '{"draft":"hi"}' } }] }))
    }) as unknown as typeof fetch
    const groq = 'https://api.groq.com/openai/v1'
    const gemini = 'https://generativelanguage.googleapis.com/v1beta/openai'
    await callLlm({ baseUrl: groq, model: 'llama-3.3-70b-versatile', apiKey: 'k' }, 'x', answer)
    await callLlm({ baseUrl: gemini, model: 'gemini-2.5-flash', apiKey: 'k' }, 'x', answer)
    await callLlm({ baseUrl: groq, model: 'my-own-pick', apiKey: 'k' }, 'x', answer)
    expect(sent[0]).toMatchObject({ model: 'openai/gpt-oss-120b', temperature: 0.2, reasoning_effort: 'low' })
    expect(sent[1].model).toBe('gemini-3.8-flash')
    expect(sent[1]).not.toHaveProperty('temperature')
    expect(sent[2]).toMatchObject({ model: 'my-own-pick', temperature: 0.2 })
    expect(sent[2]).not.toHaveProperty('reasoning_effort')
  })
  it('explains the usual refusals', async () => {
    const say = (status: number) => callLlm(S, 'x', (async () => new Response('', { status })) as unknown as typeof fetch)
    await expect(say(401)).rejects.toThrow(/did not accept the key/)
    await expect(say(429)).rejects.toThrow(/free limit/)
    await expect(say(413)).rejects.toThrow(/too long/)
    await expect(say(404)).rejects.toThrow(/no longer has this model/)
    expect(() => jsonIn('no json here')).toThrow(/cannot read/)
  })
})
function assertNever(): never {
  throw new Error('no request expected')
}

describe('site settings', () => {
  const id = '123-abc.apps.googleusercontent.com'
  it('shows Google only at the address the client ID was made for', () => {
    const site = 'https://me.github.io/JobScoop/'
    expect(googleClientId(`${site}#/profile`, id, site)).toBe(id)
    expect(googleClientId('https://other.github.io/JobScoop/', id, site)).toBe('')
    expect(googleClientId('https://me.github.io/Other/?x=https://me.github.io/JobScoop/', id, site)).toBe('')
    expect(googleClientId(site, '', site)).toBe('')
    expect(googleClientId(site, 'PASTE-HERE', site)).toBe('')
  })
  it('has only https AI services, and no secret', () => {
    for (const p of siteConfig.aiProviders) expect(p.baseUrl).toMatch(/^https:\/\//)
    expect(JSON.stringify(siteConfig)).not.toMatch(/sk-|gsk_|AIza|GOCSPX/)
  })
  it('keeps the security policy strict', () => {
    expect(policySource).toContain("'default-src': [\"'none'\"]")
    expect(policySource).not.toContain('unsafe-eval')
    expect(/'script-src': \[(.*)\]/.exec(policySource)![1]).not.toContain('unsafe-inline')
  })
})
