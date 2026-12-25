// Where the AI key lives. Never in plain text in localStorage, which every page on the same
// address (user.github.io) can read, now or years later.
// - Default: sessionStorage. Gone when the tab closes (a browser that reopens a closed tab can bring
//   it back).
// - "Remember it": localStorage, locked with a passphrase (PBKDF2 + AES-GCM from the browser).
// - Never in an export, in Google Drive, or in a message to the Apply Helper.
// What this cannot stop is written down in docs/ai-key.md.

export interface ByokSettings {
  baseUrl: string
  model: string
  apiKey: string
}

/** `baseUrl` of the AI that is built into the browser. It needs no key and no network. */
export const BROWSER_AI = 'browser:'

const KEY = 'jobscoop.byok'
const LOCKED = 'jobscoop.byok.locked'
const BROWSER = 'jobscoop:browser-ai'
const FROM_LOCK = 'jobscoop:key-from-lock'
const MOVED = 'jobscoop:key-moved'
export const MIN_PASSPHRASE = 12
const ROUNDS = 600_000 // OWASP's advice for PBKDF2 with SHA-256

interface Locked {
  v: 1
  baseUrl: string
  model: string
  rounds: number
  salt: string
  iv: string
  data: string
}

const changed = () => window.dispatchEvent(new Event('jobscoop:ai'))

function read<T>(store: Storage, key: string): T | null {
  try {
    return JSON.parse(store.getItem(key) ?? 'null') as T | null
  } catch {
    return null
  }
}

const usable = (s: ByokSettings | null): ByokSettings | null => (s && typeof s.apiKey === 'string' && s.apiKey && typeof s.baseUrl === 'string' && typeof s.model === 'string' ? s : null)

/** The AI to use now, or null: a key in this tab first, then the browser's own AI if chosen. */
export function loadSettings(): ByokSettings | null {
  const s = usable(read<ByokSettings>(sessionStorage, KEY))
  if (s) return s
  return localStorage.getItem(BROWSER) === 'on' && 'LanguageModel' in globalThis ? { baseUrl: BROWSER_AI, model: '', apiKey: '' } : null
}

/** The key open in this tab is the one remembered under the passphrase. */
export const isLockedKey = () => !!loadSettings()?.apiKey && !!lockedFor() && sessionStorage.getItem(FROM_LOCK) === '1'

/** Keep a key until this tab closes. null: forget it. */
export function saveSettings(s: ByokSettings | null, fromLock = false) {
  if (s && fromLock) sessionStorage.setItem(FROM_LOCK, '1')
  else sessionStorage.removeItem(FROM_LOCK)
  if (s) sessionStorage.setItem(KEY, JSON.stringify(s))
  else sessionStorage.removeItem(KEY)
  changed()
}

export function useBrowserAi(on: boolean) {
  if (on) localStorage.setItem(BROWSER, 'on')
  else localStorage.removeItem(BROWSER)
  changed()
}

/** Older versions kept the key in plain text. Take it out of localStorage and keep it for this
 *  tab. True when a key was moved, so the page can say so. */
export function moveOldKey(): boolean {
  if (localStorage.getItem(KEY) === null) return false
  const old = usable(read<ByokSettings>(localStorage, KEY))
  if (old && !sessionStorage.getItem(KEY)) {
    sessionStorage.setItem(KEY, JSON.stringify(old))
    sessionStorage.setItem(MOVED, '1')
  }
  localStorage.removeItem(KEY)
  return !!old
}
export const keyWasMoved = () => sessionStorage.getItem(MOVED) === '1'
export function forgetMoved() {
  sessionStorage.removeItem(MOVED)
  changed()
}

// ---- locked with a passphrase ----

const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b))
const bytes = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
const text = (s: string) => new TextEncoder().encode(s)
/** The address is sealed with the key, so nobody can swap it to have the key sent elsewhere. */
const sealed = (l: Pick<Locked, 'baseUrl' | 'model' | 'rounds'>) => text(JSON.stringify(['jobscoop-key-1', l.baseUrl, l.model, l.rounds]))

async function keyFrom(passphrase: string, salt: Uint8Array, rounds: number): Promise<CryptoKey> {
  const raw = await crypto.subtle.importKey('raw', text(passphrase.normalize('NFKC')), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations: rounds }, raw, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}

function readLocked(): Locked | null {
  const l = read<Locked>(localStorage, LOCKED)
  return l && l.v === 1 && [l.baseUrl, l.model, l.salt, l.iv, l.data].every((x) => typeof x === 'string') && l.rounds >= ROUNDS && l.rounds <= 10_000_000 ? l : null
}

/** The service a locked key is for, or null when none is remembered. */
export const lockedFor = (): string | null => readLocked()?.baseUrl ?? null

export function passphraseProblem(p: string): string | null {
  if (p.trim().length < MIN_PASSPHRASE) return `Use at least ${MIN_PASSPHRASE} characters. Four random words work well.`
  if (new Set(p).size < 5) return 'Use something harder to guess.'
  return null
}

/** Remember the key on this device, locked. The open key stays only in this tab. */
export async function lockKey(s: ByokSettings, passphrase: string): Promise<void> {
  const bad = passphraseProblem(passphrase)
  if (bad) throw new Error(bad)
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const head = { baseUrl: s.baseUrl, model: s.model, rounds: ROUNDS }
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: sealed(head) as BufferSource }, await keyFrom(passphrase, salt, ROUNDS), text(s.apiKey))
  const locked: Locked = { v: 1, ...head, salt: b64(salt), iv: b64(iv), data: b64(new Uint8Array(data)) }
  localStorage.setItem(LOCKED, JSON.stringify(locked))
  sessionStorage.removeItem(MOVED)
  saveSettings(s, true)
}

export async function unlockKey(passphrase: string): Promise<void> {
  const l = readLocked()
  if (!l) throw new Error('No key is remembered on this device.')
  let apiKey: string
  try {
    const key = await keyFrom(passphrase, bytes(l.salt), l.rounds)
    apiKey = new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(l.iv) as BufferSource, additionalData: sealed(l) as BufferSource }, key, bytes(l.data) as BufferSource))
  } catch {
    throw new Error('That passphrase does not open it.')
  }
  saveSettings({ baseUrl: l.baseUrl, model: l.model, apiKey }, true)
}

export function forgetLocked() {
  localStorage.removeItem(LOCKED)
  changed()
}
