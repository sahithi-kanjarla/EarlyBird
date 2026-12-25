import type { ReactNode } from 'react'
import { PageHeader } from '../components/Page'
import { Card } from '../components/ui'
import { REPO } from '../lib/addCompany'
import { googleClientId } from '../lib/config'

const docs = (file: string) => `https://github.com/${REPO}/blob/main/docs/${file}.md`
function Out({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="font-semibold text-ink underline underline-offset-2">
      {children}
    </a>
  )
}
function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2 px-4 py-5 text-[15px] leading-relaxed text-ink-2 sm:px-6">
      <h2 className="text-base font-semibold text-ink">{title}</h2>
      {children}
    </section>
  )
}
const list = 'list-disc space-y-1 pl-5'
const steps = 'list-decimal space-y-1 pl-5'

export function Guide() {
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader title="How it works" sub="No download, no account, no cost." />
      <Card className="divide-y divide-line">
        <Part title="Start in three steps">
          <ol className={steps}>
            <li>Open this page on a phone or a computer. That is the whole install.</li>
            <li>
              On{' '}
              <a href="#/profile" className="font-semibold text-ink underline underline-offset-2">
                Profile
              </a>
              , say what work you want and choose your resume PDF.
            </li>
            <li>Open a job and press Tailor resume. You get a one-page resume made only from your own facts.</li>
          </ol>
          <p>You check every resume, and this site never sends an application.</p>
        </Part>
        <Part title="Where your things are kept">
          <ul className={list}>
            <li>
              <b className="text-ink">In this browser.</b> JobScoop has no server, so nobody else has a copy. Clearing your browser's data deletes it.
            </li>
            {googleClientId() && (
              <li>
                <b className="text-ink">In your own Google Drive</b>, only if you turn it on. Then it is on your other devices too.
              </li>
            )}
            <li>
              <b className="text-ink">An AI key</b>, if you use one, is kept for the open tab only, or locked with your passphrase.
            </li>
          </ul>
          <p>
            More in{' '}
            <a href="#/privacy" className="font-semibold text-ink underline underline-offset-2">
              Privacy
            </a>
            .
          </p>
        </Part>
        <Part title="Optional: the Apply Helper">
          <p>A Chrome extension for computers. It fills Greenhouse, Lever, Ashby, Keka and Zoho Recruit forms with your details. You check the form and press Submit. For a group of jobs you can let it submit for you, only after you turn that on in the helper.</p>
          <ol className={steps}>
            <li>
              Open the <Out href={`https://github.com/${REPO}/releases`}>releases page</Out> and look for the Apply Helper zip. If there is none yet, <Out href={docs('apply-helper')}>this guide</Out> shows how to build it.
            </li>
            <li>Unzip it into a folder you will keep.</li>
            <li>
              In Chrome, open <code className="rounded bg-subtle px-1">chrome://extensions</code> and turn on Developer mode, top right.
            </li>
            <li>Press Load unpacked and choose that folder.</li>
          </ol>
          <p>Chrome does not update it by itself. For a new version, replace the folder and press the reload arrow.</p>
        </Part>
        <Part title="Optional: run your own copy">
          <p>You do not need this to use JobScoop. It is for people who want their own company list or phone alerts.</p>
          <ol className={steps}>
            <li>Make a free GitHub account and press Fork on the JobScoop repository.</li>
            <li>In your fork, open Settings, then Pages, and set Source to GitHub Actions.</li>
            <li>Open the Actions tab, turn workflows on, and run “Fetch jobs and deploy”.</li>
          </ol>
          <p>Your copy fetches jobs with your GitHub account's free minutes, not the owner's. For public repositories they are free. Never put your resume, profile or keys in the repository, because everyone can read it.</p>
          <p>
            Full steps: <Out href={docs('getting-started')}>Getting started</Out>.
          </p>
        </Part>
      </Card>
    </div>
  )
}
