import type { Helper } from './content.ts'
import type { Submitter } from './submit.ts'

/** Run one helper function in one frame of the page. */
export async function run<T>(at: { tabId: number; frameId: number }, name: keyof Helper, arg?: unknown): Promise<T | null> {
  const [r] = await chrome.scripting.executeScript({
    target: { tabId: at.tabId, frameIds: [at.frameId] },
    func: (fn: string, a: unknown) =>
      (globalThis as unknown as { jobscoopHelper: Record<string, (x: unknown) => unknown> }).jobscoopHelper[fn](a),
    args: [name, arg ?? null],
  })
  return (r?.result as T | undefined) ?? null
}

/** The frame that holds the application form: some companies show it inside their own page. */
export async function formFrame(tabId: number): Promise<number | null> {
  await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files: ['content.js'] })
  const found = await chrome.scripting.executeScript({
    target: { tabId, allFrames: true },
    func: () => (globalThis as unknown as { jobscoopHelper?: Helper }).jobscoopHelper?.hasForm() ?? false,
  })
  return found.find((f) => f.result)?.frameId ?? null
}

/** Puts the code that can press Submit into the form's frame, and runs one of its functions. Used
 *  only by the auto apply window (autorun.ts). */
export async function runSubmitter<T>(at: { tabId: number; frameId: number }, name: keyof Submitter, arg: unknown): Promise<T | null> {
  const target = { tabId: at.tabId, frameIds: [at.frameId] }
  await chrome.scripting.executeScript({ target, files: ['submit.js'] })
  const [r] = await chrome.scripting.executeScript({
    target,
    func: (fn: string, a: unknown) => (globalThis as unknown as { jobscoopSubmit: Record<string, (x: unknown) => unknown> }).jobscoopSubmit[fn](a),
    args: [name, arg ?? null],
  })
  return (r?.result as T | undefined) ?? null
}
