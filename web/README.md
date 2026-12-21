# JobScoop web app

Vite + React + TypeScript + Tailwind. Reads `data/*.json` (from Phase 2 on).

```
npm install
npm run dev      # http://localhost:5173
npm run build    # outputs web/dist
```

## Sample data

When `data/jobs.json` is missing (a fresh clone, or a deploy without the pipeline), the app
falls back to the fictional feed in `sample-data/` and shows a "Sample data" label. Its dates
are shifted on load so the jobs look freshly fetched. The companies and roles are made up.

## Layout

- `src/components/Sidebar.tsx`: the side panel (a drawer on phones).
- `src/pages/`: Overview (`Today.tsx`), Jobs, Saved and the "coming soon" pages.
- `src/components/JobDrawer.tsx`: job details, opened by clicking a job.
- `src/lib/`: freshness, filters, routes, stats and storage, all covered by `npm test`.
- `public/favicon.svg` is the logo: a J that has just scooped up a coral ball, the fresh job.
