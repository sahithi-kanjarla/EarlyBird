/** What the user tells the helper about themself. Every value is plain text; '' = not given. */
export const DETAIL_KEYS = [
  'firstName', 'lastName', 'preferredName', 'email', 'phone', 'city', 'state', 'country', 'address', 'postalCode',
  'linkedin', 'github', 'portfolio',
  'college', 'degree', 'fieldOfStudy', 'eduStart', 'eduEnd', 'gradYear', 'cgpa',
  'currentCompany', 'currentTitle', 'yearsExperience', 'noticePeriod', 'currentPay', 'expectedPay',
  'workCountries', 'relocate', 'skills', 'heardFrom',
] as const
export type DetailKey = (typeof DETAIL_KEYS)[number]
export type Details = Record<DetailKey, string>
export const EMPTY = Object.fromEntries(DETAIL_KEYS.map((k) => [k, ''])) as Details

export interface Resume {
  name: string
  type: string
  base64: string
}

/** Answers the user saved, by `exactKey(label)`. `company`: where it was saved.
 *  `always`: the user said it is right every time this question is asked. */
export type SavedAnswers = Record<string, { question: string; answer: string; company?: string; always?: boolean }>

export interface Settings {
  /** Fill by itself when a form opens next to the open panel. Off unless the user turns it on. */
  autoStart: boolean
  auto: AutoSettings
}

/** Auto apply. Off until the user turns it on in the helper's own window. */
export interface AutoSettings {
  on: boolean
  perDay: number
  perCompany: number
  minScore: number
}

/** What one fill uses. `resume` is this job's own resume when `job` is set, else the common one. */
export interface Store {
  details: Details
  resume: Resume | null
  answers: SavedAnswers
  /** The job this fill is for. The page must be about it from start to end. */
  job?: { id: string; applyUrl: string } | null
  letter?: { text: string; file: Resume } | null
  /** Answers the user approved for this job only, by `exactKey(label)`. */
  approved?: Record<string, string>
  /** The company of this form, when known. */
  company?: string
  /** The country this job is in, when JobScoop knows. */
  jobCountry?: string
}

/** combo = a search box with a list; lookup = Lever's place search; yesno = Ashby's two buttons;
 *  other = a control the helper can show to the user but not fill. */
export type Kind =
  | 'text' | 'long' | 'select' | 'combo' | 'lookup' | 'radio' | 'checks' | 'tick' | 'yesno' | 'file' | 'other'

export interface Question {
  id: string
  label: string
  kind: Kind
  required: boolean
  options: string[]
  /** The controls: one, or every radio button, tick box or yes/no button of the group. */
  controls: HTMLElement[]
  /** The part of the page that shows this question. */
  box: HTMLElement
}

/** filled: from the user's details. check: filled, please check. needs: required and empty.
 *  yours: personal or legal, never filled. kept: the user had typed something. optional: left empty. */
export type Status = 'filled' | 'check' | 'needs' | 'yours' | 'kept' | 'optional'

export interface Row {
  id: string
  label: string
  kind: Kind
  required: boolean
  status: Status
  note: string
  value: string
  /** The user may save this answer for next time. */
  canSave: boolean
  /** A written question the user could draft in the web app. */
  open: boolean
  /** The user may say "always right" for this question: it does not depend on the job. */
  reusable: boolean
}
