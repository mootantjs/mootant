import { expect, test } from 'bun:test'
import { createRequire } from 'node:module'

import { countCalls, greet } from '../src/legacy.cjs'

let require = createRequire(import.meta.url)

test('greets by name', () => {
  expect(greet('Ann')).toBe('Hello, Ann')
})

test('shares its state between import and require', () => {
  let before = countCalls()
  require('../src/legacy.cjs').greet()
  expect(countCalls()).toBe(before + 1)
})
