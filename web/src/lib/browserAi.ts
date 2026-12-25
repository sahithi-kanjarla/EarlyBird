// The AI built into some browsers (Chrome's Prompt API, `LanguageModel`). It runs on the
// person's own computer: no key, no account, nothing sent. Desktop only, and it needs a strong
// computer, so everything here must cope with "not available".

export type BrowserAiState = 'unavailable' | 'downloadable' | 'downloading' | 'available'
interface Session {
  prompt: (text: string, o?: { responseConstraint?: object }) => Promise<string>
  destroy: () => void
}
interface Model {
  availability: (o?: object) => Promise<BrowserAiState>
  create: (o?: object) => Promise<Session>
}
const model = () => (globalThis as { LanguageModel?: Model }).LanguageModel
const TEXT = { expectedInputs: [{ type: 'text', languages: ['en'] }], expectedOutputs: [{ type: 'text', languages: ['en'] }] }

export async function browserAiState(): Promise<BrowserAiState> {
  try {
    return (await model()?.availability(TEXT)) ?? 'unavailable'
  } catch {
    return 'unavailable'
  }
}

/** Get it ready. The first time, the browser downloads the model, so call it from a click. */
export async function prepareBrowserAi(onProgress: (share: number) => void): Promise<void> {
  const m = model()
  if (!m) throw new Error('This browser has no built-in AI.')
  const s = await m.create({
    ...TEXT,
    monitor: (t: EventTarget) => t.addEventListener('downloadprogress', (e) => onProgress((e as unknown as { loaded: number }).loaded)),
  })
  s.destroy()
}

export async function askBrowserAi(system: string, user: string, schema?: object): Promise<string> {
  const m = model()
  if (!m || (await browserAiState()) !== 'available') throw new Error('The AI in this browser is not ready. Open Profile, then AI help.')
  const s = await m.create({ ...TEXT, initialPrompts: [{ role: 'system', content: system }] })
  try {
    return await s.prompt(user, schema ? { responseConstraint: schema } : undefined)
  } catch (e) {
    if ((e as Error).name === 'QuotaExceededError') throw new Error('This is too long for the AI in your browser. The version without AI still works.', { cause: e })
    throw e
  } finally {
    s.destroy()
  }
}
