import siteConfig from '../../site.config.json'

/** Where the pipeline's feed is served. Override with VITE_JOBS_URL. */
export const FEED_URL: string = import.meta.env.VITE_JOBS_URL ?? './data/jobs.json'

/** The address this copy of the site is published at. */
export const SITE: string = import.meta.env.VITE_SITE ?? siteConfig.site

/** AI services this site may call. The security policy of the page is built from the same list
 *  (vite.config.ts), so a service that is not here cannot be reached. */
export const AI_PROVIDERS: { label: string; baseUrl: string; model: string }[] = siteConfig.aiProviders

/** The Google client ID, or '' when sign-in is not set up. It is a public id, not a secret. A
 *  fork inherits the file but not the address, and Google would refuse it there, so the id counts
 *  only at the address it was made for. */
export function googleClientId(here: string = window.location.href, id: string = import.meta.env.VITE_GOOGLE_CLIENT_ID ?? siteConfig.googleClientId, site = SITE): string {
  return /^[\w-]+\.apps\.googleusercontent\.com$/.test(id) && here.split(/[?#]/)[0].startsWith(site) ? id : ''
}
