import { describe, expect, it } from 'vitest'
import { buildIndex, logoFor } from './logos'

const index = buildIndex({ 'acme.com': ['Acme Inc.', 'webp'], 'kite.in': ['Kite', 'svg'], 'kite.io': ['Kite', 'webp'] })
const at = (id: string | undefined, name: string) => logoFor(index, id, name, '/l/')

describe('logos', () => {
  it('finds a logo by domain, then by exact name', () => {
    expect(at('acme.com', 'Whatever')).toBe('/l/acme.com.webp')
    expect(at(undefined, 'acme inc')).toBe('/l/acme.com.webp')
    expect(at('kite.in', 'Kite')).toBe('/l/kite.in.svg')
  })
  it('never guesses: another domain or a shared name gets no logo', () => {
    expect(at('acme.dev', 'Acme Inc.')).toBeNull()
    expect(at(undefined, 'Kite')).toBeNull()
    expect(at(undefined, 'Acme Labs')).toBeNull()
  })
})
