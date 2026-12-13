import { expect, it } from 'vitest'
import path from 'node:path'

it('adds through an import with a computed specifier', async () => {
  let { sum } = await import(path.join(import.meta.dirname, '../src/sum.ts'))
  expect(sum(2, 3)).toBe(5)
})
