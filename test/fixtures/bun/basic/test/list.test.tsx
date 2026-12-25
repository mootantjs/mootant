import { expect, test } from 'bun:test'

import { List, render } from '../src/list.tsx'

test('shows the items', () => {
  expect(render(List({ items: ['a', 'b'] }))).toBe(
    '<ul><li>a</li><li>b</li></ul>',
  )
})

test('shows that there are none', () => {
  expect(render(List({ items: [] }))).toMatch(/<li>Nothing/u)
})
