import { useId } from 'react'
import { cx } from '../lib/cx'

/** The JobScoop mark: a J that has just scooped up a coral ball, the fresh job. Same drawing as public/favicon.svg. */
export function LogoMark({ className = 'size-8' }: { className?: string }) {
  // Unique ids per copy: a gradient defined inside a hidden copy (the desktop sidebar on phones) would not paint.
  const id = useId()
  const tile = `${id}-tile`
  const ball = `${id}-ball`
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden>
      <defs>
        <linearGradient id={tile} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#7C6BFF" />
          <stop offset="1" stopColor="#4B3BE0" />
        </linearGradient>
        <linearGradient id={ball} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#FF9F6E" />
          <stop offset="1" stopColor="#FF4D6D" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill={`url(#${tile})`} />
      <g transform="translate(4 1)">
        <path d="M38 12v23a13 13 0 0 1-26 0" fill="none" stroke="#fff" strokeWidth="7.5" strokeLinecap="round" />
        <circle cx="25" cy="27" r="7.5" fill={`url(#${ball})`} />
      </g>
    </svg>
  )
}

export function Logo({ tone = 'dark' }: { tone?: 'dark' | 'light' }) {
  return (
    <span className="flex items-center gap-2.5">
      <LogoMark className="size-8" />
      <span className={cx('text-[18px] font-bold tracking-[-0.03em]', tone === 'light' ? 'text-white' : 'text-ink')}>
        Job<span className={tone === 'light' ? 'text-[#a99fff]' : 'text-brand'}>Scoop</span>
      </span>
    </span>
  )
}
