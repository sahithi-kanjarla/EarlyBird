// @vitest-environment node
import { build } from 'esbuild'
import { describe, expect, it } from 'vitest'

/** Every file that ends up in what `entry` can run. */
const inside = async (entry: string) => {
  const r = await build({ entryPoints: [entry], bundle: true, write: false, format: 'esm', metafile: true, logLevel: 'silent' })
  return { files: Object.keys(r.metafile.inputs).map((f) => f.split('/').pop()!), code: r.outputFiles[0].text }
}
describe('no way to press Submit', () => {
  it.each(['src/reviewrun.ts', 'src/openform.ts', 'src/content.ts', 'src/panel.ts', 'src/background.ts'])('in %s and all it uses', async (entry) => {
    const { files, code } = await inside(entry)
    for (const f of ['submit.ts', 'pressing.ts', 'autorun.ts']) expect(files).not.toContain(f)
    expect(code).not.toMatch(/submit\.js|jobscoopSubmit|requestSubmit|\.submit\(/)
  })
  it('only autorun.ts reaches the submit code', async () => {
    expect((await inside('src/autorun.ts')).code).toContain('submit.js')
  })
})
