/** Where the pipeline's feed is served. Override with VITE_JOBS_URL. */
export const FEED_URL: string = import.meta.env.VITE_JOBS_URL ?? './data/jobs.json'
