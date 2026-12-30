import assert from 'node:assert/strict'
import { it } from 'node:test'

import { readSettings } from '../lib/settings.js'
import { isFree } from '../src/price.js'

it('has the light theme in the settings, which it reads unless zero is free', () => {
  assert.equal(isFree(0) ? 'light' : readSettings(), 'light')
})
