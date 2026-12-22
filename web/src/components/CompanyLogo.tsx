import { useState } from 'react'
import { cx } from '../lib/cx'
import { logoFor, useLogoIndex } from '../lib/logos'

// Greys only: the app is black and white. Slight shade changes keep neighbours apart.
const TINTS = ['bg-[#f4f4f5] text-[#27272a]', 'bg-[#ececee] text-[#18181b]', 'bg-[#f7f7f8] text-[#3f3f46]']
const DIMS = { sm: 'size-7 text-[11px] rounded-md', md: 'size-10 text-[13px] rounded-lg', lg: 'size-12 text-base rounded-xl' }

function hash(s: string): number {
  let h = 0
  for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return h
}

/** A company's logo when the pipeline found one, else its initials. The box has a fixed size
 *  and shows the initials until the picture has loaded, so nothing moves and a failed picture
 *  is never seen. `id` is the company's domain; without one, the exact name is looked up. */
export function CompanyLogo({ id, name, size = 'md' }: { id?: string; name: string; size?: keyof typeof DIMS }) {
  const src = logoFor(useLogoIndex(), id, name)
  const [loaded, setLoaded] = useState<string | null>(null) // the address that has loaded
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('')
  const ready = !!src && loaded === src
  return (
    <span className={cx('relative grid shrink-0 place-items-center overflow-hidden font-semibold ring-1 ring-line ring-inset', DIMS[size], ready ? 'bg-surface' : TINTS[hash(id ?? name) % TINTS.length])} aria-hidden>
      {!ready && initials}
      {src && (
        <img
          key={src}
          src={src}
          alt=""
          loading="lazy"
          decoding="async"
          onLoad={() => setLoaded(src)}
          onError={() => setLoaded(null)}
          className={cx('absolute inset-0 size-full object-contain p-[12%]', !ready && 'opacity-0')}
        />
      )}
    </span>
  )
}
