import { expect, it } from 'vitest'

import { describeCoupon } from '../src/coupon'

it('names the code of a coupon', () => {
  expect(describeCoupon({ code: 'SAVE' })).toBe('SAVE')
})
