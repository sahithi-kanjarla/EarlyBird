import { ArrowRight } from 'lucide-react'
import { PageHeader } from '../components/Page'
import { Card } from '../components/ui'
import type { PageInfo } from '../routes'

export function Soon({ page }: { page: PageInfo }) {
  const Icon = page.icon
  return (
    <div className="space-y-6">
      <PageHeader title={page.label} />
      <Card className="flex flex-col items-center px-6 py-16 text-center">
        <div className="grid size-14 place-items-center rounded-2xl border border-line bg-canvas text-ink-2">
          <Icon className="size-6" aria-hidden />
        </div>
        <h2 className="mt-5 text-lg font-semibold text-ink">{page.group === 'soon' ? 'Coming in a later phase' : 'Not editable here yet'}</h2>
        <p className="mt-1.5 max-w-md text-sm text-muted">{page.blurb}</p>
        <a href="#/jobs" className="mt-6 inline-flex h-10 items-center gap-1.5 rounded-lg bg-brand px-4 text-sm font-semibold text-white hover:bg-[#3d2fc4]">
          Browse fresh jobs <ArrowRight className="size-4" aria-hidden />
        </a>
      </Card>
    </div>
  )
}
