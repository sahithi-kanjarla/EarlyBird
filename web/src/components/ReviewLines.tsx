import { lineKind, review, reviewCounts, type ReviewGroup } from '../lib/review'
import type { Bank, Content } from '../lib/byok'
import { cx } from '../lib/cx'

const plain = (s: string) => s.replace(/\*\*/g, '')

function Group({ g }: { g: ReviewGroup }) {
  return (
    <section>
      <h4 className="mt-4 text-sm font-semibold text-ink">{g.title}</h4>
      <ul className="mt-1 divide-y divide-line">
        {g.lines.map((l, i) => {
          const kind = lineKind(l)
          return (
            <li key={i} className="grid gap-x-5 gap-y-1 py-2 text-[13px] leading-relaxed sm:grid-cols-2">
              <p className={cx('whitespace-pre-line', kind === 'left out' ? 'text-muted' : 'text-ink-2')}>
                <span className="sr-only">Your line: </span>
                {plain(l.mine) || 'New line'}
              </p>
              <p className={cx(kind === 'reworded' ? 'font-medium text-ink' : 'text-muted')}>
                <span className="sr-only">On this resume: </span>
                {kind === 'same' ? 'Same words' : kind === 'reordered' ? 'Same words, in another order' : kind === 'left out' ? 'Left out' : plain(l.now)}
              </p>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/** The user's own lines on the left, what this resume says on the right. */
export function ReviewLines({ bank, content }: { bank: Bank; content: Content }) {
  const { used, leftOut } = review(bank, content)
  const n = reviewCounts([...used, ...leftOut])
  return (
    <div>
      <p className="text-sm text-ink-2">
        {n.reworded === 0 ? 'Every line is in your own words.' : n.reworded === 1 ? '1 line is different from your files. Please read it.' : `${n.reworded} lines are different from your files. Please read them.`} {n.same} kept, {n.leftOut} left out.
      </p>
      <div className="mt-3 hidden grid-cols-2 gap-x-5 border-b border-line pb-1 text-xs font-medium text-muted sm:grid" aria-hidden>
        <span>Your lines</span>
        <span>On this resume</span>
      </div>
      {used.map((g, i) => (
        <Group key={i} g={g} />
      ))}
      {leftOut.length > 0 && (
        <details className="mt-4 text-sm">
          <summary className="cursor-pointer font-medium text-ink-2">
            Not used for this job ({leftOut.length})
          </summary>
          {leftOut.map((g, i) => (
            <Group key={i} g={g} />
          ))}
        </details>
      )}
    </div>
  )
}
