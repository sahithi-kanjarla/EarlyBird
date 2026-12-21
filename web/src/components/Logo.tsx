import { FULL_BOX, MARK_BOX, MARK_PATH, WORD_OFFSET, WORD_PATH } from './logoPaths'

/** The JobScoop mark on its own (the speed-line S). Draws in the current text colour. */
export function LogoMark({ className = 'h-5' }: { className?: string }) {
  return (
    <svg viewBox={`0 0 ${MARK_BOX.w} ${MARK_BOX.h}`} className={className} fill="currentColor" aria-hidden>
      <path d={MARK_PATH} fillRule="evenodd" />
    </svg>
  )
}

/** The full JobScoop logo: mark and wordmark, as in the owner's artwork. */
export function Logo({ className = 'h-[22px]' }: { className?: string }) {
  return (
    <svg viewBox={`0 0 ${FULL_BOX.w} ${FULL_BOX.h}`} className={className} fill="currentColor" role="img" aria-label="JobScoop">
      <path d={MARK_PATH} fillRule="evenodd" />
      <path d={WORD_PATH} fillRule="evenodd" transform={`translate(${WORD_OFFSET.x} ${WORD_OFFSET.y})`} />
    </svg>
  )
}
