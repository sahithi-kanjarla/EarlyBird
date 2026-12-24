// What a profile's roles are about, in a few broad topics, so news and opportunities can be
// ordered for the reader. A role the shared rules don't know is matched by its own words.
import { roleKeys, wantedDomains } from './match'
import type { Profile } from './profile'
import { hasPhrase, norm } from './rules'

export type Topic =
  | 'startups' | 'business' | 'ai' | 'data' | 'coding' | 'design' | 'security'
  | 'people' | 'finance' | 'marketing' | 'writing' | 'making' | 'supply' | 'health' | 'teaching' | 'law'

const ROLE_TOPICS: Record<string, Topic[]> = {
  founders_office: ['startups', 'business'],
  generalist: ['startups', 'business'],
  gtm: ['startups', 'marketing'],
  marketing: ['marketing'],
  writing: ['writing', 'marketing'],
  video: ['design'],
  customer_success: ['business'],
  strategy: ['business', 'startups'],
  operations: ['supply', 'business'],
  hr: ['people'],
  finance: ['finance'],
  legal: ['law'],
  mechanical: ['making'],
  electrical: ['making'],
  civil: ['making'],
  hardware: ['making'],
  medical: ['health'],
  teaching: ['teaching'],
  sales: ['business'],
  presales: ['business'],
  product_manager: ['startups', 'business'],
  product_analyst: ['data', 'business'],
  people_manager: ['business'],
  recruiting: ['people'],
  data_analyst: ['data', 'business'],
  data_engineering: ['data', 'coding'],
  data_science: ['data', 'ai'],
  ai: ['ai', 'coding'],
  creative: ['design'],
  security: ['security', 'coding'],
  devrel: ['coding', 'startups'],
  product_engineer: ['coding', 'startups'],
  solutions: ['coding', 'business'],
  software: ['coding'],
  fullstack: ['coding'],
  backend: ['coding'],
  frontend: ['coding', 'design'],
  mobile: ['coding'],
  devops: ['coding'],
  qa: ['coding'],
}

const TOPIC_TEXT: Record<Topic, RegExp> = {
  startups: /\bstart-?ups?\b|\bfounders?\b|\bventures?\b|\bincubat|\baccelerat|\bentrepreneur|\braises?\b|\bseed round\b|\bseries [a-e]\b/i,
  business: /\bbusiness\b|\bstrategy\b|\bconsult|\bcase (?:contest|stud|competition)|\bmanagement\b|\boperations\b|\bbuys\b/i,
  ai: /\bai\b|\bllms?\b|machine learning|language models?|\bgpt\b|\bclaude\b|\bgemini\b/i,
  data: /\bdata\b|\banalytics\b|\bkaggle\b/i,
  coding: /\bsoftware\b|\bcoding\b|\bprogramming\b|\bdevelopers?\b|open[- ]source|\bhackathons?\b|\b(?:software|web|data|ai) engineers?\b/i,
  design: /\bdesign(?:er|ers)?\b|\bux\b|\bui\b/i,
  people: /\brecruit|\bhir(?:e|es|ing)\b|\bhr\b|human resource|\btalent\b|\bworkplace\b|\bemployees?\b/i,
  finance: /\bfin-?tech\b|\bfinanc(?:e|ial|ing)\b|\bbank|\blend(?:er|ing)\b|\binsur|\bwealth-?tech\b|\binvesting\b|\baccounting\b|\baudit|\btax\b|\bequity\b/i,
  marketing: /\bmarketing\b|\badvertis|\bbrands?\b|\bsocial media\b|\bseo\b|\bcreators?\b/i,
  writing: /\bwrit(?:er|ers|ing)\b|\bcontent\b|\bjournalis|\beditorial\b|\bpublishing\b/i,
  making: /\bmanufactur|\bmechanical\b|\belectric|\bhardware\b|\brobot|\bvehicles?\b|\bev\b|\baerospace\b|\bsatellite|\bdrones?\b|\bchips?\b|\bsemiconductor|\bclean ?(?:tech|energy)\b|\bengineering (?:compan|services)|\bphysical engineering\b/i,
  supply: /\bsupply chain\b|\blogistics\b|\bwarehous|\bdeliver(?:y|ies)\b|\bfulfil/i,
  health: /\bhealth|\bmedical\b|\bbio|\bclinic|\bpharma/i,
  teaching: /\bed-?tech\b|\bteach|\beducation\b|\bschools?\b/i,
  law: /\blegal\b|\blaws?\b|\bregulat|\bcompliance\b/i,
  security: /\bsecurity\b|\bcyber|\bbug bount/i,
}

const COMMON = new Set(['engineer', 'engineering', 'developer', 'manager', 'associate', 'intern', 'lead', 'analyst', 'specialist', 'role', 'the', 'and', 'of', 'senior', 'junior'])

export interface Interest {
  role: string
  topics: Topic[]
  words: string[] // only for a role the rules don't know
}

/** One entry per role in the profile. */
export function interests(p: Profile | null): Interest[] {
  if (!p) return []
  const extra: Topic[] = wantedDomains(p).includes('ai') ? ['ai'] : []
  return [...p.roles.primary, ...p.roles.also_fine, ...p.roles.only_if_fresher_friendly].map((role) => {
    const topics = roleKeys(role).flatMap((k) => ROLE_TOPICS[k] ?? [])
    const words = topics.length ? [] : norm(role).split(' ').filter((w) => w.length > 2 && !COMMON.has(w))
    return { role, topics: [...new Set([...topics, ...extra])], words }
  })
}

/** The first role a text is useful for, or null. */
export function roleFor(text: string, list: Interest[]): string | null {
  return list.find((i) => i.topics.some((t) => TOPIC_TEXT[t].test(text)) || i.words.some((w) => hasPhrase(text, w)))?.role ?? null
}

const CODE: Topic[] = ['coding', 'ai', 'data', 'security']

/** Is this text about building software, and none of the reader's roles is? */
export function onlyForCoders(text: string, list: Interest[]): boolean {
  return list.length > 0 && !list.some((i) => i.topics.some((t) => CODE.includes(t))) && CODE.some((t) => TOPIC_TEXT[t].test(text))
}
