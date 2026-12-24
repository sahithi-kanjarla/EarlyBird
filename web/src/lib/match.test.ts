import { describe, expect, it } from 'vitest'
import cases from '../../../pipeline/tests/fixtures/match_cases.json'
import type { CompanyInfo, Job } from '../types'
import { competition } from './competition'
import { features, learnFrom, nudge } from './learn'
import { matchJob, nearMiss, roleKeys, titleKeys, titleMatches } from './match'
import { asList, normalizeProfile, parsePay, parseProfileYaml, profileToYaml } from './profile'
import { chancesKey, keepMatches, scoreAll, sortJobs } from './rank'

const { profile } = normalizeProfile(cases.profile)
const NOW = new Date(cases.now)
type Case = (typeof cases.cases)[number] & { why_not_starts?: string; reasons_include?: string[]; gaps_include?: string[]; min_score?: number; max_score?: number }

const asJob = (j: object) => ({ is_repost: false, baseline: false, verified: false, apply_url: 'https://x', first_seen_at: '2026-12-01T00:00:00Z', last_seen_at: cases.now, source: 'ashby', shard: 0, ...j }) as Job

describe('shared match cases (same as pipeline/tests/test_match.py)', () => {
  for (const c of cases.cases as Case[]) {
    it(c.name, () => {
      const m = matchJob(asJob(c.job), c.company as CompanyInfo, profile, NOW)
      expect(m.ok, JSON.stringify(m)).toBe(c.ok)
      if (c.why_not_starts) expect(m.whyNot ?? '').toMatch(new RegExp(`^${c.why_not_starts.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`))
      for (const r of c.reasons_include ?? []) expect(m.reasons).toContain(r)
      for (const g of c.gaps_include ?? []) expect(m.gaps).toContain(g)
      expect(m.score).toBeGreaterThanOrEqual(c.min_score ?? 0)
      expect(m.score).toBeLessThanOrEqual(c.max_score ?? 100)
    })
  }
})

describe('roles', () => {
  it('treats exclusive roles alone', () => {
    expect(titleKeys('Product Manager, AI')).toEqual(['product_manager'])
    expect(titleKeys('Software Engineer, Growth')).not.toContain('gtm')
    expect(titleKeys('Growth Marketing Manager')).toEqual(['marketing'])
  })
  it("knows Founder's Office however it is written", () => {
    for (const role of ["Founder's Office", 'Founder’s Office', 'Founders Office', "Founders' Office", 'Founder Office', "CEO's Office"]) {
      expect(roleKeys(role), role).toEqual(['founders_office'])
      expect(titleKeys(`${role} Associate`), role).toEqual(['founders_office'])
    }
    expect(titleKeys('Founding Engineer')).not.toContain('founders_office')
    const p = normalizeProfile({ roles: { primary: ['Software Engineer', 'Founders Office'] } }).profile
    const m = matchJob(asJob({ id: 'a:n:9', company_id: 'x.ai', title: "Founder's Office - Strategy and Ops Associate", type: 'full_time', locations: ['Noida'], remote: 'onsite', remote_scope: 'unknown' }), undefined, p, NOW)
    expect(m.ok).toBe(true)
    expect(m.reasons).toContain('Founders Office role')
  })
})

describe('roles beyond software, and other people (shared with the pipeline)', () => {
  for (const r of cases.roles) {
    it(r.role, () => {
      for (const t of r.yes) expect(titleMatches(t, r.role), t).toBe(true)
      for (const t of r.no) expect(titleMatches(t, r.role), t).toBe(false)
    })
  }
  for (const c of cases.people as { name: string; profile: object; job: object; ok: boolean; why_not_starts?: string; reasons_include?: string[]; gaps_include?: string[] }[]) {
    it(c.name, () => {
      const m = matchJob(asJob({ id: 'a:p:1', company_id: 'x.ai', ...c.job }), undefined, normalizeProfile(c.profile).profile, NOW)
      expect(m.ok, JSON.stringify(m)).toBe(c.ok)
      expect(m.whyNot ?? '').toMatch(new RegExp(`^${c.why_not_starts ?? ''}`))
      for (const r of c.reasons_include ?? []) expect(m.reasons).toContain(r)
      for (const g of c.gaps_include ?? []) expect(m.gaps).toContain(g)
    })
  }
})

describe('worth a look', () => {
  const job = (o: object) => asJob({ id: 'a:n:1', company_id: 'x.ai', title: 'Software Engineer', type: 'full_time', locations: ['Hyderabad'], remote: 'onsite', remote_scope: 'unknown', skills: [], ...o })
  const near = (o: object, type = 'product') => {
    const c = { name: 'X', type } as CompanyInfo
    const why = matchJob(job(o), c, profile, NOW).whyNot
    return why && nearMiss(job(o), c, profile, why)
  }
  it('keeps jobs that miss by one small thing', () => {
    expect(near({ exp_min: 3 })).toMatch(/3 years/)
    expect(near({ exp_min: 0 }, 'service')).toMatch(/service company/)
    expect(near({ title: 'DevOps Engineer', exp_min: 1 })).toMatch(/close to yours/)
  })
  it('leaves out the rest', () => {
    expect(near({ exp_min: 4 })).toBeNull()
    expect(near({ exp_min: 3 }, 'service')).toBeNull()
    expect(near({ title: 'DevOps Engineer' })).toBeNull() // does not say it takes juniors
    expect(near({ title: 'Accountant', exp_min: 0 })).toBeNull()
    expect(near({ title: 'DevOps Engineer', exp_min: 1, type: 'contract' })).toBeNull()
  })
})

describe('profile', () => {
  it('keeps every field of an older saved profile, shown on the page or not', async () => {
    const { default: yaml } = await import('../../../profile.example/profile.yaml?raw')
    const saved = (await parseProfileYaml(yaml)).profile
    expect(normalizeProfile(JSON.parse(JSON.stringify(saved))).profile).toEqual(saved)
    expect(saved.cgpa && saved.home_city && saved.incubators_to_track.length && saved.dealbreakers.experience_required_for.length).toBeTruthy()
  })
  it('reads pay like the pipeline does', () => {
    expect(parsePay('7 LPA')).toBe(700_000)
    expect(parsePay('INR 10 LPA')).toBe(1_000_000)
    expect(parsePay('₹10L')).toBe(1_000_000)
    expect(parsePay(7)).toBe(700_000)
    expect(parsePay('$90k')).toBe(90_000 * 88)
    expect(parsePay('INR 50000 per month')).toBe(600_000)
    expect(parsePay('competitive')).toBeNull()
  })
  it('is forgiving about lists and keeps unknown keys out', () => {
    expect(asList('Pune')).toEqual(['Pune'])
    expect(asList([{ name: 'Python', level: 3 }, ''])).toEqual(['Python'])
    const r = normalizeProfile({ name: 'A', colour: 'blue', pay_floor: { amount: 700000, currency: 'INR' } })
    expect(r.notes).toEqual(['ignored unknown field "colour"'])
    expect(r.profile.pay_floor).toBe('INR 700000')
  })
  it('round-trips through YAML', async () => {
    const text = await profileToYaml(profile)
    const back = await parseProfileYaml(text)
    expect(back.notes).toEqual([])
    expect(back.profile).toEqual(profile)
  })
  it('imports the example profile with every field', async () => {
    const files = import.meta.glob<string>('../../../profile.example/profile.yaml', { eager: true, query: '?raw', import: 'default' })
    const { profile: p, notes } = await parseProfileYaml(Object.values(files)[0])
    expect(notes).toEqual([])
    expect(p.roles.only_if_fresher_friendly.length).toBeGreaterThan(0)
    expect(p.company_preferences.skip_as_hidden.length).toBeGreaterThan(0)
    expect(parsePay(p.locations.relocate_if_pay_at_least)).toBe(1_200_000)
  })
  it('rejects YAML that is not a profile', async () => {
    await expect(parseProfileYaml('- a\n- b')).rejects.toThrow()
  })
})

const base = asJob({ id: 'a:b:1', company_id: 'x.ai', title: 'Backend Engineer', type: 'full_time', locations: ['Hyderabad'], remote: 'onsite', remote_scope: 'unknown' })

describe('competition', () => {
  it('is low for a fresh office job at a small team', () => {
    const c = competition({ ...base, posted_at: '2026-12-21T10:00:00Z' }, { name: 'X', ats: 'ashby', ats_linked: true, open_roles: 3, team_size: 12 }, NOW)
    expect(c.level).toBe('low')
    expect(c.reasons.join(' ')).toMatch(/2h ago/)
  })
  it('is high for an old worldwide-remote post at a famous company', () => {
    const c = competition(
      { ...base, remote: 'remote', remote_scope: 'global', posted_at: '2026-12-15T10:00:00Z' },
      { name: 'Big', ats: 'greenhouse', ats_linked: true, famous: true, open_roles: 400 },
      NOW,
    )
    expect(c.level).toBe('high')
    expect(c.reasons.some((r) => /applicant count/i.test(r))).toBe(false)
  })
})

describe('learning and ranking', () => {
  it('nudges similar jobs after a save, down after hides', () => {
    const f = features(base)
    expect(f).toContain('c:x.ai')
    expect(f).toContain('r:backend')
    const w = learnFrom({}, f, 1)
    expect(nudge(w, f)).toBeGreaterThan(0)
    const hidden = learnFrom(learnFrom({}, f, -1), f, -1)
    expect(nudge(hidden, f)).toBeLessThan(0)
    expect(nudge(learnFrom(learnFrom(learnFrom(w, f, 1), f, 1), f, 1), f)).toBeLessThanOrEqual(8)
  })
  it('sorts matches first and best chances by match minus competition', () => {
    const jobs = (cases.cases as Case[]).map((c) => asJob(c.job))
    const companies = Object.fromEntries((cases.cases as Case[]).map((c) => [c.job.company_id, c.company as CompanyInfo]))
    const scored = scoreAll(jobs, companies, profile, {}, NOW)
    const byMatch = sortJobs(jobs, scored, 'match')
    const oks = byMatch.map((j) => scored.get(j.id)!.match!.ok)
    expect(oks).toEqual([...oks].sort((a, b) => Number(b) - Number(a)))
    const kept = keepMatches(byMatch, scored, false)
    expect(kept.every((j) => scored.get(j.id)!.match!.ok)).toBe(true)
    expect(keepMatches(byMatch, scored, true)).toHaveLength(jobs.length)
    const chances = keepMatches(sortJobs(jobs, scored, 'chances'), scored, false).map((j) => chancesKey(scored.get(j.id)!))
    expect(chances).toEqual([...chances].sort((a, b) => b - a))
  })
  it('works without a profile', () => {
    const scored = scoreAll([base], {}, null, {}, NOW)
    expect(scored.get(base.id)!.match).toBeNull()
    expect(keepMatches([base], scored, false)).toHaveLength(1)
  })
})
