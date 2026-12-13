import { it } from 'vitest'

import { product } from '../src/product'
import { sum } from '../src/sum'

it('runs both without checking them', () => {
  sum(1, 2)
  product(1, 2)
})
