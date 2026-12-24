import type { ReactNode } from 'react'
import { YourData } from '../components/YourData'
import { PageHeader } from '../components/Page'
import { Card } from '../components/ui'
import { REPO } from '../lib/addCompany'
import type { Sync } from '../lib/useSync'

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2 px-4 py-5 text-[15px] leading-relaxed text-ink-2 sm:px-6">
      <h2 className="text-base font-semibold text-ink">{title}</h2>
      {children}
    </section>
  )
}
const GOES: [string, string, string][] = [
  ['Opening the site', 'GitHub', 'Your internet address, as with any website. GitHub hosts the page.'],
  ['Reading a full job description', "The company's hiring system (Greenhouse, Lever or Ashby)", 'Which job you opened, and up to 10 saved jobs a day when you open the Tracker, to see if they are still open.'],
  ['Google Drive, if you turn it on', 'Google, in your own account', 'Your profile, resume facts, email and phone, saved jobs, tracker, saved resumes and job descriptions. With Gmail tracking on, also the subject lines in your tracker.'],
  ['Gmail tracking, if you turn it on', 'Your own Google script', 'A request for the list the script made: company, role, date, subject line and a link. Never the text of an email.'],
  ['AI from a service, if you turn it on', 'The AI service you picked', 'The job text and your resume facts, only when you press an AI button. Free services may keep it.'],
  ['AI in your browser, if you turn it on', 'Nobody', 'It runs on your computer.'],
  ['Open in Overleaf, if you press it', 'Overleaf', 'That resume.'],
]

export function Privacy({ sync }: { sync: Sync }) {
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader title="Privacy" sub="JobScoop has no server, no accounts of its own, no ads and no tracking." />
      <Card className="divide-y divide-line">
        <Part title="The short version">
          <p>What you type or import stays in this browser. The people who run JobScoop cannot see it, count it or get it back for you. Something leaves this browser only in the cases below.</p>
        </Part>
        <Part title="What goes where">
          <ul className="space-y-3">
            {GOES.map(([when, who, what]) => (
              <li key={when}>
                <b className="text-ink">{when}</b>
                <br />
                <span className="font-medium">To: {who}.</span> {what}
              </li>
            ))}
          </ul>
        </Part>
        <Part title="Google">
          <p>JobScoop asks for one permission: to see, create and delete its own hidden folder in your Drive. It cannot open your other files, and it does not get your name, email address or contacts. The data is used only to show it to you on your devices. It is not sold, shared or used for ads or for training AI.</p>
          <p>
            Google's pass works for about an hour and is kept only in the open tab. You can delete the copy on your Profile page, or in Google Drive under Settings, Manage apps.
          </p>
        </Part>
        <Part title="What we cannot protect you from">
          <ul className="list-disc space-y-1 pl-5">
            <li>Anyone who can use this browser can open JobScoop and see your data. On a shared computer, delete it when you are done.</li>
            <li>A browser extension you allowed on all sites can read this page.</li>
            <li>{/\.github\.io$/.test(window.location.hostname) ? `Other pages at ${window.location.hostname} share this browser storage. They all belong to the same GitHub account that runs this site.` : 'Other pages at this same address share this browser storage.'}</li>
          </ul>
        </Part>
        <Part title="Questions or a problem">
          <p>
            Open an issue on{' '}
            <a href={`https://github.com/${REPO}/issues`} target="_blank" rel="noreferrer" className="font-semibold text-ink underline underline-offset-2">
              GitHub
            </a>
            . Issues are public, so do not put personal details in them.
          </p>
        </Part>
      </Card>
      <YourData sync={sync} />
    </div>
  )
}
