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
}

export interface JobDetails {
  description?: string
  verify_reasons?: string[]
}

export interface CompanyInfo {
  name: string
  website?: string
  ats: string
  ats_linked: boolean
}

export interface Feed {
  generated_at: string
  window_days: number
  count: number
  companies: Record<string, CompanyInfo>
  jobs: Job[]
}
