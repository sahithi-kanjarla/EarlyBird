import type { CompanyInfo, Fact } from '../types'
import { STAGE_LABEL } from '../lib/startups'

const TYPE_TEXT = { product: 'Product company', service: 'Service company', unknown: null }

function Row({ label, children }: { label: string; children?: React.ReactNode }) {
  if (!children) return null
  return (
    <div className="grid grid-cols-[92px_minmax(0,1fr)] gap-3 py-2">
      <dt className="text-[13px] text-muted">{label}</dt>
      <dd className="text-sm break-words text-ink-2">{children}</dd>
    </div>
  )
}

/** A fact with its source: "Seed of $2M in Nov 2026 · Entrackr". */
function Sourced({ f }: { f?: Fact }) {
  if (!f) return null
  const from = f.from && (f.from === 'its own job posts' ? 'in its own words' : f.from)
  return (
    <>
      {f.text}
      {from && (
        <span className="text-[13px] text-muted">
          {' · '}
          {f.url?.startsWith('https://') ? (
            <a href={f.url} target="_blank" rel="noreferrer" className="underline-offset-2 hover:underline">
              {from}
            </a>
          ) : (
            from
          )}
          {f.unsure && ', one report only'}
        </span>
      )}
    </>
  )
}

/** What we know about the company, each line with its source. Nothing is guessed: what nobody
 *  says is named in one line at the end. */
export function CompanyFacts({ name, company }: { name: string; company: CompanyInfo }) {
  const f = company.facts ?? {}
  const type = company.type && TYPE_TEXT[company.type]
  const stage = company.stage && (STAGE_LABEL[company.stage.toLowerCase()] ?? company.stage)
  const hires = f.hires
  const unknown = [!f.about && 'what it does', !type && 'product or service', !f.funding && 'funding', !f.team && !company.team_size && 'team size'].filter(Boolean)
  return (
    <section className="mt-6">
      <h3 className="text-sm font-semibold text-ink">About {name}</h3>
      <dl className="mt-1 divide-y divide-line">
        <Row label="What it does">{f.about && <Sourced f={f.about} />}</Row>
        <Row label="Kind">
          {type && (
            <>
              {type}
              {company.type_reason && <span className="text-[13px] text-muted"> · {company.type_reason}</span>}
            </>
          )}
        </Row>
        <Row label="Stage">
          {(stage || company.yc) && (
            <>
              {stage}
              {stage && company.yc && ' · '}
              {company.yc && `Y Combinator ${company.yc}`}
            </>
          )}
        </Row>
        <Row label="Funding">{f.funding && <Sourced f={f.funding} />}</Row>
        <Row label="Investors">{f.investors?.join(', ')}</Row>
        <Row label="Team size">{f.team ? <Sourced f={f.team} /> : company.team_size ? `${company.team_size} people` : null}</Row>
        <Row label="Hires in">
          {!!hires?.places.length && (
            <>
              {hires.places.map(([p, n]) => `${p} (${n})`).join(', ')}
              <span className="text-[13px] text-muted">
                {' · '}
                {hires.open} open {hires.open === 1 ? 'job' : 'jobs'}
                {hires.india > 0 && `, ${hires.india} in India`}
              </span>
            </>
          )}
        </Row>
      </dl>
      {unknown.length > 0 && <p className="mt-2 text-[13px] text-muted">We don't know: {unknown.join(', ')}.</p>}
    </section>
  )
}
