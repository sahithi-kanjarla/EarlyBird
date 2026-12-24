import type { Submitter } from './submit.ts'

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
