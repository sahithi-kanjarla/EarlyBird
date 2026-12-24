// The name and contact lines at the top of the resume. They come from the user's own LaTeX
// template when there is one, otherwise from the profile and the contact details they typed.
import type { Bank } from './byok'
import type { Profile } from './profile'

export interface Bit {
  text: string
  url?: string
}
export interface Header {
  name: string
  lines: Bit[][]
}
export interface Contact {
  email: string
  phone: string
}

const KEY = 'jobscoop:contact'
export function loadContact(): Contact {
  try {
    const c = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    return { email: String(c?.email ?? ''), phone: String(c?.phone ?? '') }
  } catch {
    return { email: '', phone: '' }
  }
}
export const saveContact = (c: Contact) => localStorage.setItem(KEY, JSON.stringify(c))

const DROP_ARGS = new Set(['vspace', 'hspace', 'vspace*', 'hspace*', 'fontsize', 'color', 'begin', 'end', 'setlength', 'includegraphics', 'label'])

/** The top of a LaTeX resume as plain lines with links. Commands it does not know are left out,
 *  and the words inside them are kept. */
export function headerFromTemplate(tex: string): Header | null {
  const start = tex.indexOf('\\begin{document}')
  const end = tex.search(/^[ \t]*\\section\*/m)
  if (start < 0 || end < start) return null
  const src = tex.slice(start + 16, end).replace(/(^|[^\\])%.*$/gm, '$1')
  const lines: Bit[][] = [[]]
  let i = 0
  const add = (text: string, url?: string) => lines[lines.length - 1].push(url ? { text, url } : { text })
  const group = (): string => {
    while (/\s/.test(src[i] ?? '')) i++
    if (src[i] !== '{') return ''
    let depth = 0
    const from = i + 1
    for (; i < src.length; i++) {
      if (src[i] === '\\') i++
      else if (src[i] === '{') depth++
      else if (src[i] === '}' && --depth === 0) return src.slice(from, i++)
    }
    return src.slice(from)
  }
  const plain = (s: string): string =>
    s.replace(/\\[;,:! ]|~/g, ' ').replace(/\\([&%$#_{}])/g, '$1').replace(/\\[a-zA-Z]+\*?(\[[^\]]*\])?/g, '').replace(/[{}$]/g, '').replace(/\s+/g, ' ').trim()
  while (i < src.length) {
    const c = src[i]
    if (c === '\\') {
      const cmd = /^\\([a-zA-Z]+\*?|.)/s.exec(src.slice(i))?.[1] ?? ''
      i += cmd.length + 1
      if (cmd === '\\') {
        const skip = /^\s*\[[^\]]*\]/.exec(src.slice(i))
        if (skip) i += skip[0].length
        lines.push([])
      } else if (cmd === 'link' || cmd === 'href') {
        const url = group().replace(/\\([&%$#_~])/g, '$1')
        add(plain(group()), url)
      } else if (cmd === 'textbar') add('|')
      else if (cmd === 'cdot' || cmd === 'textbullet' || cmd === 'bullet') add('•')
      else if (/^[&%$#_{}]$/.test(cmd)) add(cmd)
      else if (!/^[a-zA-Z]/.test(cmd) || /^(quad|qquad|hfill|par)$/.test(cmd)) add(' ')
      else if (DROP_ARGS.has(cmd)) {
        group()
        if (cmd === 'fontsize') group()
      }
      continue
    }
    if (c === '\n' && /^\n\s*\n/.test(src.slice(i))) lines.push([])
    add('{}$'.includes(c) ? '' : c === '~' || /\s/.test(c) ? ' ' : c)
    i++
  }
  const tidy = lines
    .map((bits) => {
      const out: Bit[] = []
      for (const b of bits) {
        const last = out[out.length - 1]
        if (last && !last.url && !b.url) last.text += b.text
        else out.push({ ...b })
      }
      for (const b of out) b.text = b.text.replace(/\s+/g, ' ')
      if (out.length) {
        out[0].text = out[0].text.trimStart()
        out[out.length - 1].text = out[out.length - 1].text.trimEnd()
      }
      return out.filter((b) => b.text)
    })
    .filter((bits) => bits.length)
  if (!tidy.length) return null
  return { name: tidy[0].map((b) => b.text).join(''), lines: tidy.slice(1) }
}

const shortUrl = (u: string) => u.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')

/** The header for a user without a LaTeX template. Only what they told us. */
export function headerFromProfile(bank: Bank, profile: Profile | null, contact: Contact): Header {
  const links = Object.values((profile?.links ?? {}) as Record<string, unknown>).filter((u): u is string => typeof u === 'string' && /^https?:\/\//.test(u))
  const bits: Bit[] = [
    ...(profile?.home_city ? [{ text: profile.home_city }] : []),
    ...(contact.phone ? [{ text: contact.phone }] : []),
    ...(contact.email ? [{ text: contact.email, url: `mailto:${contact.email}` }] : []),
    ...links.slice(0, 4).map((url) => ({ text: shortUrl(url), url })),
  ]
  return { name: bank.person?.name || profile?.name || '', lines: bits.length ? [bits.flatMap((b, i) => (i ? [{ text: ' | ' }, b] : [b]))] : [] }
}

export function resumeHeader(template: string | null, bank: Bank, profile: Profile | null, contact: Contact): Header {
  return (template && headerFromTemplate(template)) || headerFromProfile(bank, profile, contact)
}
export const hasEmail = (h: Header) => h.lines.flat().some((b) => /@/.test(b.text) || b.url?.startsWith('mailto:'))
