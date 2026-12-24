// Google sign-in for a page without a server: Google's own library opens a window and gives this
// page a pass ("access token") that works for about an hour and only for JobScoop's own hidden
// folder in Drive. There is no refresh token, so after that the person clicks once more.
// The library is loaded only after a click on a Google button.
// https://developers.google.com/identity/oauth2/web/guides/use-token-model
import { googleClientId } from './config'

export const SCOPE = 'https://www.googleapis.com/auth/drive.appdata'
const PASS = 'jobscoop:google-pass'

interface TokenAnswer {
  access_token?: string
  expires_in?: number | string
  scope?: string
  error?: string
}
interface Oauth2 {
  initTokenClient: (o: { client_id: string; scope: string; callback: (r: TokenAnswer) => void; error_callback: (e: { type?: string }) => void }) => { requestAccessToken: (o?: { prompt?: string }) => void }
  revoke: (token: string, done: () => void) => void
}
const lib = () => (window as unknown as { google?: { accounts?: { oauth2?: Oauth2 } } }).google?.accounts?.oauth2

let loading: Promise<void> | null = null
/** Fetch Google's library. Call it when the sign-in card shows, so the click can open the window. */
export function loadGoogle(): Promise<void> {
  if (lib()) return Promise.resolve()
  loading ??= new Promise<void>((ok, no) => {
    const s = document.createElement('script')
    s.src = 'https://accounts.google.com/gsi/client'
    s.async = true
    s.onload = () => ok()
    s.onerror = () => {
      loading = null
      s.remove()
      no(new Error('Could not load Google sign-in. Check your connection or ad blocker.'))
    }
    document.head.appendChild(s)
  })
  return loading
}

interface Pass {
  token: string
  until: number
  /** The Google account it belongs to, once we asked. */
  account?: string
}
function stored(now: number): Pass | null {
  try {
    const p = JSON.parse(sessionStorage.getItem(PASS) ?? 'null') as Pass | null
    return p && now < p.until ? p : null
  } catch {
    return null
  }
}
/** The pass, while it is still good. It is kept for this tab only, so a reload does not ask again. */
export const pass = (now = Date.now()): string | null => stored(now)?.token ?? null
/** The pass, only if it is for this account. Tabs can be signed in to different ones. */
export const passFor = (account: string, now = Date.now()): string | null => {
  const p = stored(now)
  return p && p.account === account ? p.token : null
}
export function setPassAccount(account: string) {
  const p = stored(Date.now())
  if (p) sessionStorage.setItem(PASS, JSON.stringify({ ...p, account }))
}
export const dropPass = () => sessionStorage.removeItem(PASS)

/** Open Google's window. Must run from a click, or the browser blocks it. */
export async function askGoogle(prompt: '' | 'select_account'): Promise<void> {
  const client_id = googleClientId()
  if (!client_id) throw new Error('Google sign-in is not set up on this site.')
  await loadGoogle()
  const answer = await new Promise<TokenAnswer>((ok, no) => {
    lib()!
      .initTokenClient({
        client_id,
        scope: SCOPE,
        callback: ok,
        error_callback: (e) => no(new Error(e.type === 'popup_failed_to_open' ? 'Your browser blocked the Google window. Allow pop-ups for this site and try again.' : 'Sign-in was closed before it finished.')),
      })
      .requestAccessToken({ prompt })
  })
  if (answer.error === 'access_denied') throw new Error('You did not allow it, so nothing was changed.')
  if (answer.error || !answer.access_token) throw new Error('Google did not sign you in. Please try again.')
  if (!(answer.scope ?? '').split(' ').includes(SCOPE)) throw new Error('Google did not give JobScoop its folder. Try again and leave the box ticked.')
  const seconds = Number(answer.expires_in) || 3600
  sessionStorage.setItem(PASS, JSON.stringify({ token: answer.access_token, until: Date.now() + (seconds - 60) * 1000 }))
}

/** Take JobScoop off the person's Google account, on every device. */
export async function revoke(): Promise<void> {
  const token = pass()
  if (!token) return
  await loadGoogle()
  await new Promise<void>((ok) => {
    lib()!.revoke(token, () => ok())
    setTimeout(ok, 5000)
  })
  dropPass()
}
