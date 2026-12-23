// The hourly files are read again while the page is open, and when you come back to it.
const EVERY_MS = 10 * 60_000

/** Run `load` every 10 minutes while the tab is visible, and on return after that long. */
export function keepFresh(load: () => void): () => void {
  let last = Date.now()
  const check = () => {
    if (document.visibilityState !== 'visible' || Date.now() - last < EVERY_MS) return
    last = Date.now()
    load()
  }
  const timer = setInterval(check, 60_000)
  window.addEventListener('focus', check)
  document.addEventListener('visibilitychange', check)
  return () => {
    clearInterval(timer)
    window.removeEventListener('focus', check)
    document.removeEventListener('visibilitychange', check)
  }
}
