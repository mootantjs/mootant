import { describe, expect, it } from 'vitest'

import { shareDependencies } from '../../../adapters/shared/share-dependencies'

/**
 * What a test file depended on in the dry run.
 */
const KNOWN = ['/p/a.js', '/p/b.js', '/p/c.js']

describe('shareDependencies', () => {
  it.each([[[...KNOWN]], [['/p/a.js', '/p/c.js']], [['/p/b.js']], [[]]])(
    'gives a unit that depended on %j the list of the dry run',
    dependencies => {
      expect(shareDependencies(dependencies, KNOWN)).toBe(KNOWN)
    },
  )

  it.each([
    [['/p/a.js', '/p/b.js', '/p/c.js', '/p/d.js']],
    [['/p/a.js', '/p/bb.js']],
    [['/p/0.js', '/p/a.js']],
  ])('keeps the list of a unit that depended on %j', dependencies => {
    expect(shareDependencies(dependencies, KNOWN)).toBe(dependencies)
  })

  it.each([undefined, null, []])(
    'keeps the list of a unit when that of the dry run is %j',
    known => {
      let dependencies = ['/p/a.js']

      expect(shareDependencies(dependencies, known)).toBe(dependencies)
    },
  )
})
