/** The Earlybird mark: a swift climbing above the rising sun. Same drawing as public/favicon.svg. */
export function LogoMark({ className = 'size-8' }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden>
      <defs>
        <linearGradient id="eb-sun" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FFB443" />
          <stop offset="1" stopColor="#F25F1C" />
        </linearGradient>
        <clipPath id="eb-tile">
          <rect width="64" height="64" rx="15" />
        </clipPath>
      </defs>
      <g clipPath="url(#eb-tile)">
        <rect width="64" height="64" fill="#0F172A" />
        <circle cx="32" cy="67" r="18" fill="url(#eb-sun)" />
      </g>
      <path
        d="M5 40.5C13 30.5 21.5 25.2 28.8 23.8C29.1 19.4 34.9 19.4 35.2 23.8C42.5 25.2 51 30.5 59 40.5C51.5 35 43.5 32.4 35.6 32.9L37.6 45L32 40.4L26.4 45L28.4 32.9C20.5 32.4 12.5 35 5 40.5Z"
        transform="translate(0 -3)"
        fill="#FFFFFF"
      />
    </svg>
  )
}

export function Logo() {
  return (
    <span className="flex items-center gap-2.5">
      <LogoMark className="size-8" />
      <span className="text-[17px] font-semibold tracking-[-0.02em] text-ink">Earlybird</span>
    </span>
  )
}
