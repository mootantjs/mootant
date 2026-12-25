import { expect, test } from 'bun:test'

test('gives a fresh copy once the plugins are gone', async () => {
  let first = await import(`../src/twice.ts?fresh=${1 / 4}`)
  Bun.plugin.clearAll()
  let again = await import(`../src/twice.ts?fresh=${1 / 4}`)
  let second = await import(`../src/twice.ts?fresh=${1 / 8}`)
  expect(again).toBe(first)
  expect(second).not.toBe(first)
  expect(second.double(2)).toBe(4)
  expect(second.double(3)).toBe(6)
})
