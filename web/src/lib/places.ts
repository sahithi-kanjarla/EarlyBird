// Place filters, shared by Jobs and Startups. Several places can be picked: any one is enough.

export const INDIA =
  /\b(india|bengaluru|bangalore|hyderabad|mumbai|pune|gurugram|gurgaon|delhi|noida|chennai|kolkata|ahmedabad|jaipur|kochi|coimbatore|indore|chandigarh)\b/i
const US = /\b(usa|u\.s\.|united states|san francisco|new york|boston|seattle|austin|los angeles|chicago)\b|\bUS\b/i
const US_STATE =
  /,\s*(AL|AK|AZ|AR|CA|CO|CT|DE|DC|FL|GA|HI|IA|ID|IL|IN|KS|KY|LA|MA|MD|ME|MI|MN|MO|MS|MT|NC|ND|NE|NH|NJ|NM|NV|NY|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VA|VT|WA|WI|WV|WY)\b/
const EUROPE =
  /\b(europe|emea|uk|united kingdom|england|london|germany|berlin|munich|france|paris|spain|madrid|barcelona|netherlands|amsterdam|sweden|stockholm|ireland|dublin|poland|portugal|lisbon|italy|switzerland|zurich|denmark|finland|norway|austria|belgium)\b/i

/** Names people use for the same place. */
const SAME: string[][] = [
  ['bengaluru', 'bangalore'],
  ['gurugram', 'gurgaon'],
  ['mumbai', 'bombay'],
  ['delhi', 'new delhi', 'ncr', 'delhi ncr'],
  ['kochi', 'cochin'],
  ['chennai', 'madras'],
  ['kolkata', 'calcutta'],
]

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Every name of a place, the given one first: "Bengaluru" -> Bengaluru, Bangalore. */
export function namesOf(place: string): string[] {
  const q = place.trim()
  const same = SAME.find((s) => s.includes(q.toLowerCase())) ?? []
  const cap = (n: string) => n.replace(/\b[a-z]/g, (c) => c.toUpperCase()).replace(/\bNcr\b/, 'NCR')
  return [q, ...same.filter((n) => n !== q.toLowerCase()).map(cap)]
}

/** Does one location text name this place? Whole words, so "Goa" is not found in "Goalpara". */
export function namesPlace(location: string, place: string): boolean {
  const q = place.trim().toLowerCase()
  if (!q) return false
  if (q === 'india') return INDIA.test(location)
  if (q === 'us' || q === 'usa' || q === 'united states') return US.test(location) || (US_STATE.test(location) && !INDIA.test(location))
  if (q === 'europe') return EUROPE.test(location)
  const names = SAME.find((s) => s.includes(q)) ?? [q]
  return names.some((n) => new RegExp(`(?<![a-z0-9])${escape(n)}(?![a-z0-9])`, 'i').test(location))
}

/** Add or remove a place, ignoring case. */
export function togglePlace(places: string[], place: string): string[] {
  const same = (p: string) => p.toLowerCase() === place.toLowerCase()
  return places.some(same) ? places.filter((p) => !same(p)) : [...places, place]
}

/** The one country a job is in, only when every place it lists is there. */
export function jobCountry(locations: string[]): 'India' | '' {
  return locations.length > 0 && locations.every((l) => INDIA.test(l) && !/\b(pakistan|sindh?|usa|canada|ontario)\b/i.test(l)) ? 'India' : ''
}
