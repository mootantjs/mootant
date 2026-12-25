import { expect, test } from 'bun:test'

test('gives the query that a fresh copy of a module has', async () => {
  let { origin } = await import(`../src/origin.ts?fresh=${1 / 2}`)
  expect(origin()).toBe('?fresh=0.5')
})

test('tells the stage that the .env file makes of CI', async () => {
  let { isLocal } = await import('../src/origin.ts')
  expect(isLocal()).toBe(true)
})
