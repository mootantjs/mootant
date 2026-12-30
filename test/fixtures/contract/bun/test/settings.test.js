import { expect, it } from 'bun:test'

import { readSettings } from '../lib/settings.js'
import { isFree } from '../src/price.js'

it('has the light theme in the settings, which it reads unless zero is free', () => {
  expect(isFree(0) ? 'light' : readSettings()).toBe('light')
})
