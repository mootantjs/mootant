import { expect, test } from 'bun:test'

test.each(['a/b.1', '10:35.5', '10:35'])(
  'takes the query %s of a fresh copy',
  async from => {
    let { quadruple } = await import(`../src/nested.ts?from=${from}`)
    expect(quadruple(3)).toBe(12)
  },
)
