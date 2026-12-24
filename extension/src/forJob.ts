import { isPageOf, keyFromUrl } from '../../shared/job.ts'
import type { JobPack } from '../../shared/messages.ts'
import { exactKey } from './scan.ts'
import { slugOf } from './record.ts'
import { approvedFor, getPack, load, packs } from './store.ts'
import type { Store } from './types.ts'

/** The resume made for the job this address is about, or null. The address must name the job:
 *  a page we are not sure about never gets one job's resume. */
export async function packFor(url: string): Promise<JobPack | null> {
  const key = keyFromUrl(url)
  if (key) return getPack(key)
  return (await packs()).find((p) => isPageOf(url, p)) ?? null
}

/** Everything one fill may use on the page at `url`. */
export async function storeFor(url: string): Promise<{ store: Store; pack: JobPack | null }> {
  const mine = await load()
  const pack = await packFor(url)
  const id = pack?.id ?? keyFromUrl(url)
  const approved = id ? Object.fromEntries((await approvedFor(id)).map((a) => [exactKey(a.question), a.answer])) : {}
  return {
    pack,
    store: {
      ...mine,
      approved,
      company: pack?.company ?? (id ? slugOf(id) : ''),
      jobCountry: pack?.country ?? '',
      resume: pack?.resume ?? mine.resume,
      letter: pack?.letter ?? null,
      // Known by its address alone, the page must still stay on this job while it is filled.
      job: pack ? { id: pack.id, applyUrl: pack.applyUrl } : id ? { id, applyUrl: url } : null,
    },
  }
}
