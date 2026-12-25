import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { moveOldKey } from './lib/aiKey'
import { finishConnect, returnedCode } from './lib/openRouter'
import { listenToOtherTabs } from './lib/wipe'

async function start() {
  const root = document.getElementById('root')!
  // Another site must not show JobScoop inside its own page and trick people into clicking.
  if (window.top !== window.self) {
    const a = Object.assign(document.createElement('a'), { href: window.location.href, target: '_blank', rel: 'noopener', textContent: 'Open JobScoop' })
    return root.append(a)
  }
  moveOldKey()
  listenToOtherTabs()
  // Coming back from "Connect OpenRouter": take the code out of the address first.
  if (new URLSearchParams(window.location.search).has('code')) {
    const got = returnedCode(window.location.search)
    window.history.replaceState(null, '', `${window.location.pathname}#/profile?ai`)
    if (got) await finishConnect(got).catch((e: Error) => alert(e.message))
  }
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
}
void start()
