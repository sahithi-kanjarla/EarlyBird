// Shape of data/jobs.json, written by `python -m pipeline jobs` (pipeline/jobs.py).

export type JobType = 'full_time' | 'internship' | 'new_grad' | 'contract' | 'unknown'
export type Remote = 'remote' | 'hybrid' | 'onsite' | 'unknown'
export type RemoteScope = 'global' | 'india' | 'us_only' | 'unknown'

export interface Salary {
  min?: number
  max?: number
  currency?: string
  interval?: string
  text?: string
}

export interface Job {
  id: string
  company_id: string
  title: string
  type: JobType
  level?: string
  locations: string[]
  remote: Remote
  remote_scope: RemoteScope
  department?: string
  apply_url: string
  posted_at?: string
  first_seen_at: string
  last_seen_at: string
  is_repost: boolean
  baseline: boolean
  verified: boolean
  salary?: Salary
  source: string
  shard: number // data/details/NN.json holds this job's details
  skills?: string[] // skills the post mentions (pipeline/enrich.py)
  domains?: string[] // domain keys from data/match_rules.json
  exp_min?: number // fewest years of experience it asks for; 0 = welcomes freshers
  seasoned?: boolean // asks for an experienced person without a number of years
  mba?: boolean // asks for an MBA
}

export interface JobDetails {
  description?: string
  verify_reasons?: string[]
}

export type CompanyType = 'product' | 'service' | 'unknown'

export interface CompanyInfo {
  name: string
  website?: string
  ats: string
  ats_linked: boolean
  type?: CompanyType
  type_reason?: string
  domains?: string[]
  open_roles?: number // open jobs across its boards, not only the fresh ones
  stage?: string
  team_size?: number
  location?: string
  yc?: string // Y Combinator batch
  famous?: boolean
  facts?: CompanyFacts
}

/** One fact and where it came from (pipeline/company_facts.py). `unsure`: one news report. */
export interface Fact {
  text: string
  from?: string
  url?: string
  unsure?: boolean
}

export interface CompanyFacts {
  about?: Fact
  funding?: Fact
  investors?: string[]
  team?: Fact
  hires?: { open: number; india: number; places: [string, number][] }
}

export interface Feed {
  generated_at: string
  window_days: number
  count: number
  companies: Record<string, CompanyInfo>
  jobs: Job[]
}
