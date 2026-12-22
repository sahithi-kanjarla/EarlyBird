import { beforeEach, describe, expect, it, vi } from 'vitest'
import bankYaml from '../../../profile.example/projects.yaml?raw'
import profileYaml from '../../../profile.example/profile.yaml?raw'
import template from '../../../profile.example/resume-template.tex?raw'
import { importFiles } from './importFiles'

const file = (name: string, text: string) => ({ name, text: async () => text })

describe('importing files together', () => {
  beforeEach(() => vi.stubGlobal('localStorage', { setItem: vi.fn(), getItem: () => null, removeItem: vi.fn() }))
  it('tells the three files apart by content, not name', async () => {
    const { got, errors } = await importFiles([file('a.yaml', bankYaml), file('b.yml', profileYaml), file('c.txt', template)])
    expect(errors).toEqual([])
    expect(got.bank!.projects!.length).toBeGreaterThan(3)
    expect(got.profile!.roles.primary).toContain('Backend Engineer')
    expect(got.template).toBe(template)
  })
  it('reports a bad file and keeps the good ones', async () => {
    const { got, errors } = await importFiles([file('cv.tex', '\\documentclass{article}'), file('p.yaml', profileYaml)])
    expect(errors[0]).toMatch(/^cv\.tex: /)
    expect(got.profile).toBeTruthy()
  })
})
