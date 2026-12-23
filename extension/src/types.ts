/** What the user tells the helper about themself. Every value is plain text; '' = not given. */
export const DETAIL_KEYS = [
  'firstName', 'lastName', 'preferredName', 'email', 'phone', 'city', 'country',
  'linkedin', 'github', 'portfolio',
  'college', 'degree', 'fieldOfStudy', 'gradYear', 'cgpa',
  'currentCompany', 'currentTitle', 'yearsExperience', 'noticePeriod', 'currentPay', 'expectedPay',
  'workCountries', 'relocate',
] as const
export type DetailKey = (typeof DETAIL_KEYS)[number]
export type Details = Record<DetailKey, string>
export const EMPTY = Object.fromEntries(DETAIL_KEYS.map((k) => [k, ''])) as Details

export interface Resume {
  name: string
  type: string
  base64: string
}

/** Answers the user saved, by `questionKey(label)`. */
export type SavedAnswers = Record<string, { question: string; answer: string }>

export interface Store {
  details: Details
  resume: Resume | null
  answers: SavedAnswers
}

/** combo = a search box with a list; lookup = Lever's place search; yesno = Ashby's two buttons. */
export type Kind =
  | 'text' | 'long' | 'select' | 'combo' | 'lookup' | 'radio' | 'checks' | 'tick' | 'yesno' | 'file'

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
}
