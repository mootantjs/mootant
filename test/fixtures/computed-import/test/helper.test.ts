import { expect, it } from 'vitest'

import { load } from './load'

it('multiplies through a helper with a computed import', async () => {
  let { product } = await load('product.ts')
  expect(product(2, 3)).toBe(6)
})
