import { expect, it } from 'vitest'
import type { Job } from '../types'
import { EMPTY_PROFILE, type Profile } from './profile'
import { scoreAll } from './rank'

it('ranks a month of jobs without freezing the page', () => {
  const words = ['Backend', 'AI', 'Data', 'Product', 'Sales', 'Senior', 'Kubernetes', 'PHP', 'React', 'QA']
  const jobs = Array.from({ length: 2000 }, (_, i) => ({
    id: `a:${i}`, company_id: `c${i % 400}`, title: `${words[i % 10]} ${words[(i * 7) % 10]} Engineer ${i}`, type: 'full_time', locations: ['Pune, India'], remote: 'onsite', remote_scope: 'unknown', first_seen_at: '2026-12-20T00:00:00Z', skills: ['Python', 'React', 'Kafka'], shard: 0,
  })) as unknown as Job[]
  const p: Profile = {
    ...EMPTY_PROFILE,
    roles: { primary: ['Software Engineer', 'AI Engineer', 'Backend Engineer', 'Data Engineer'], also_fine: ["Founder's Office", 'Solutions Engineer'], only_if_fresher_friendly: ['Product Manager'] },
    skills: ['Python', 'FastAPI', 'React', 'SQL', 'Docker', 'AWS basics', 'RAG'],
    locations: { preferred: ['Remote', 'Hyderabad', 'Pune'], open_to_relocate: ['India'], relocate_if_pay_at_least: '10 LPA' },
    company_preferences: { ...EMPTY_PROFILE.company_preferences, best_fit_domains: ['AI agents', 'fintech', 'developer tools'] },
  }
  const start = performance.now()
  expect(scoreAll(jobs, {}, p, {}, new Date('2026-12-21T00:00:00Z')).size).toBe(2000)
  expect(performance.now() - start).toBeLessThan(1500) // about 0.2 s here; slow CI machines get room
})
