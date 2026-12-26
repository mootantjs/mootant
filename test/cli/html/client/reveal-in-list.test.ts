// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'

import { revealInList } from '../../../../cli/html/client/reveal-in-list'

describe('revealInList', () => {
  it.each([
    { place: 'far below the view', scroll: 1910, top: 1600 },
    { place: 'right below the view', scroll: 810, top: 500 },
    { place: 'right above the view', scroll: 390, top: 80 },
    { place: 'cut by the bottom edge', scroll: 600, top: 499 },
    { place: 'cut by the top edge', scroll: 600, top: 81 },
    { place: 'in view', scroll: 600, top: 300 },
  ])('scrolls to $scroll for an item $place', ({ scroll, top }) => {
    let list = document.createElement('div')
    let item = document.createElement('a')
    list.append(item)
    list.scrollTop = 600
    vi.spyOn(list, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 100, 220, 400),
    )
    vi.spyOn(item, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, top, 220, 20),
    )

    revealInList(list, item)

    expect(list.scrollTop).toBe(scroll)
  })
})
