import { describe, expect, it } from 'vitest'

import { getLiveIcon } from '../../../../cli/html/client/get-live-icon'

describe('getLiveIcon', () => {
  it('returns the icons of the live page hidden from assistive technology', () => {
    let play = getLiveIcon('player-play')
    let stop = getLiveIcon('player-stop')
    let refresh = getLiveIcon('refresh')

    expect(play).toMatch(
      /^<svg class="icon icon-player-play" aria-hidden="true"/u,
    )
    expect(play).toContain('<path d="M7 4v16l13 -8l-13 -8" />')
    expect(stop).toMatch(
      /^<svg class="icon icon-player-stop" aria-hidden="true"/u,
    )
    expect(stop).toContain('d="M5 7a2 2 0 0 1 2 -2h10a2 2')
    expect(refresh).toMatch(
      /^<svg class="icon icon-refresh" aria-hidden="true"/u,
    )
    expect(refresh).toMatch(/<\/svg>$/u)
    expect(`${play}${stop}${refresh}`).not.toMatch(/\s(?:height|width)="/u)
  })
})
