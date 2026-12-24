// The few Google Drive calls we need, only in the hidden "application data" folder that belongs
// to this app (scope drive.appdata). Method names and fields checked against Google's own API
// description (discovery document, revision 20261215).

const API = 'https://www.googleapis.com/drive/v3'
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id'

export interface DriveFile {
  id: string
  name: string
  createdTime: string
}
export class SignedOut extends Error {}
/** The file is not in Drive (any more). */
export class Missing extends Error {}

export interface Drive {
  who: () => Promise<string>
  list: () => Promise<DriveFile[]>
  read: (id: string) => Promise<string>
  create: (name: string, text: string) => Promise<string>
  remove: (id: string) => Promise<void>
}

const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms))

export function openDrive(token: () => string | null, fetcher: typeof fetch = fetch, pause = wait): Drive {
  async function call(url: string, init: RequestInit = {}): Promise<Response> {
    for (let tries = 0; ; tries++) {
      const t = token()
      if (!t) throw new SignedOut('Sign in to Google again.')
      const r = await fetcher(url, { ...init, headers: { ...init.headers, Authorization: `Bearer ${t}` }, referrerPolicy: 'no-referrer' })
      if (r.ok) return r
      if (r.status === 401) throw new SignedOut('Sign in to Google again.')
      if (r.status === 404) throw new Missing('Not in your Drive.')
      const reason = r.status === 403 ? await r.text().catch(() => '') : ''
      if (/storageQuotaExceeded/.test(reason)) throw new Error('Your Google storage is full. Nothing is lost here; free some space in Google and sync again.')
      if (/insufficient(Permissions|Scopes|FilePermissions)|ACCESS_TOKEN_SCOPE_INSUFFICIENT/i.test(reason)) throw new SignedOut('Google did not give JobScoop its folder. Sign in again and leave the box ticked.')
      if (/accessNotConfigured|SERVICE_DISABLED/.test(reason)) throw new Error('The owner of this site still has to switch on the Google Drive API.')
      const busy = r.status === 429 || r.status >= 500 || /rateLimitExceeded/i.test(reason)
      if (!busy || tries >= 3) throw new Error(`Google Drive answered HTTP ${r.status}. Nothing is lost; we will try again.`)
      await pause(500 * 2 ** tries * (1 + Math.random()))
    }
  }
  const file = (id: string) => `${API}/files/${encodeURIComponent(id)}`
  return {
    who: async () => String((await (await call(`${API}/about?fields=user(permissionId)`)).json()).user?.permissionId ?? ''),
    list: async () => {
      const out: DriveFile[] = []
      let page = ''
      do {
        const q = new URLSearchParams({ spaces: 'appDataFolder', pageSize: '1000', fields: 'nextPageToken,files(id,name,createdTime)', ...(page && { pageToken: page }) })
        const d = (await (await call(`${API}/files?${q}`)).json()) as { files?: DriveFile[]; nextPageToken?: string }
        out.push(...(d.files ?? []))
        page = d.nextPageToken ?? ''
      } while (page)
      return out
    },
    read: async (id) => (await call(`${file(id)}?alt=media`)).text(),
    create: async (name, text) => {
      const edge = `jobscoop-${crypto.randomUUID()}`
      const meta = JSON.stringify({ name, parents: ['appDataFolder'], mimeType: 'application/json' })
      const body = `--${edge}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${edge}\r\nContent-Type: application/json\r\n\r\n${text}\r\n--${edge}--`
      const id = (await (await call(UPLOAD, { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${edge}` }, body })).json()).id
      if (typeof id !== 'string') throw new Error('Google Drive did not save the file.')
      return id
    },
    remove: async (id) => {
      await call(file(id), { method: 'DELETE' }).catch((e) => {
        if (!(e instanceof Missing)) throw e
      })
    },
  }
}
