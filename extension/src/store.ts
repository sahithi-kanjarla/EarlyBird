import { EMPTY, type Store } from './types.ts'

/** Everything lives in this browser (`chrome.storage.local`) and is never sent anywhere. */
export async function load(): Promise<Store> {
  const s = (await chrome.storage.local.get(['details', 'resume', 'answers'])) as Partial<Store>
  return { details: { ...EMPTY, ...s.details }, resume: s.resume ?? null, answers: s.answers ?? {} }
}

export const save = (part: Partial<Store>): Promise<void> => chrome.storage.local.set(part)
export const clear = (): Promise<void> => chrome.storage.local.clear()
