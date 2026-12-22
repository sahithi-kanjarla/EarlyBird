import { ArrowUpRight, CircleCheck, Plus } from 'lucide-react'
import { useState } from 'react'
import { alreadyChecked, checkCompanyLink, issueUrl } from '../lib/addCompany'
import { FEED_URL } from '../lib/config'
import { boardUrl, loadCompanyIndex, type IndexRow } from '../lib/posts'
import { EMPTY_PROFILE, type ProfileStore } from '../lib/profile'

type State = { step: 'form'; error?: string } | { step: 'known'; row: IndexRow } | { step: 'new'; url: string; name: string }

/** Paste a company's link: says so when we check it already; otherwise saves it to the
 *  watchlist and offers a filled-in GitHub request that a workflow checks and answers. */
export function AddCompany({ profileStore, initialName = '' }: { profileStore: ProfileStore; initialName?: string }) {
  const [link, setLink] = useState('')
  const [name, setName] = useState(initialName)
  const [state, setState] = useState<State>({ step: 'form' })
  const input = 'h-10 min-w-0 rounded-lg border border-line bg-surface px-3 text-sm focus:border-brand focus:ring-2 focus:ring-brand/15 focus:outline-none'

  const submit = async () => {
    const c = checkCompanyLink(link)
    if (!c.ok) return setState({ step: 'form', error: c.why })
    const row = alreadyChecked(c.url, c.host, await loadCompanyIndex(FEED_URL))
    if (row) return setState({ step: 'known', row })
    const p = profileStore.profile ?? EMPTY_PROFILE
    const shown = name.trim() || c.host
    const others = p.watchlist.filter((w) => w.careers_url !== c.url && w.name.toLowerCase() !== shown.toLowerCase())
    profileStore.save({ ...p, watchlist: [...others, { name: shown, careers_url: c.url }] })
    setState({ step: 'new', url: c.url, name: name.trim() })
  }
  const again = () => {
    setLink('')
    setName('')
    setState({ step: 'form' })
  }
  const againButton = (
    <button type="button" onClick={again} className="text-[13px] font-semibold text-muted hover:text-ink">
      Add another
    </button>
  )

  if (state.step === 'known') {
    const [id, title, ats, slug] = state.row
    return (
      <div role="status" className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-ink-2">
        <span className="inline-flex items-center gap-1.5">
          <CircleCheck className="size-4 text-leaf" aria-hidden /> We already check <b className="font-semibold text-ink">{title}</b>.
        </span>
        <a href={boardUrl(ats, slug) ?? `https://${id}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-[13px] font-semibold text-brand hover:underline">
          Its careers page <ArrowUpRight className="size-3.5" aria-hidden />
        </a>
        {againButton}
      </div>
    )
  }
  if (state.step === 'new') {
    return (
      <div role="status" className="space-y-3 text-sm text-ink-2">
        <p>
          Saved to your watchlist. To have its jobs checked, send the link as a request on GitHub: press <b className="font-semibold text-ink">Create</b> there, and a check answers in a few minutes.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <a href={issueUrl(state.url, state.name)} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center gap-1 rounded-lg bg-brand px-3.5 text-[13px] font-semibold text-white hover:bg-[#27272a]">
            Open the request <ArrowUpRight className="size-3.5" aria-hidden />
          </a>
          {againButton}
        </div>
        <p className="text-[13px] text-muted">The request is public and shows only the link and the company’s name. It needs a free GitHub account.</p>
      </div>
    )
  }
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault()
        void submit()
      }}
    >
      <div className="grid gap-2 sm:grid-cols-[1.6fr_1fr_auto]">
        <input value={link} onChange={(e) => setLink(e.target.value)} type="url" inputMode="url" placeholder="Website or careers link" aria-label="Company website or careers link" className={input} />
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name (optional)" aria-label="Company name" className={input} />
        <button type="submit" className="inline-flex h-10 items-center justify-center gap-1 rounded-lg bg-brand px-4 text-sm font-semibold text-white hover:bg-[#27272a]">
          <Plus className="size-4" aria-hidden /> Add
        </button>
      </div>
      {state.error && (
        <p role="alert" className="mt-2 text-[13px] text-fresh-ink">
          {state.error}
        </p>
      )}
    </form>
  )
}
