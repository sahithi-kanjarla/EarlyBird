/** The web app this helper works with. `scripts/build.mjs` can set another one for a fork, and
 *  puts the same address in the manifest, so Chrome refuses messages from every other site. */
declare const __JOBSCOOP_SITE__: string | undefined
export const SITE = typeof __JOBSCOOP_SITE__ === 'string' ? __JOBSCOOP_SITE__ : 'https://sahithi-kanjarla.github.io/JobScoop/'
