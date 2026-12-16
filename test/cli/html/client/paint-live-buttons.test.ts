// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'

import { paintLiveButtons } from '../../../../cli/html/client/paint-live-buttons'
import { getLiveIcon } from '../../../../cli/html/client/get-live-icon'
import { setMarkup } from '../../../../cli/html/client/set-markup'

/**
 * Shows the buttons of the runs as the live page has them: Run of the header,
 * Stop, Run of a folder, of a file inside it and of a file next to it whose
 * path starts with the same letters, and Re-check of a mutant.
 */
function show(): void {
  let play = getLiveIcon('player-play')
  setMarkup(
    document.body,
    `<button data-live-run aria-disabled="true">${play}</button><button data-live-stop aria-disabled="true">${getLiveIcon('player-stop')}</button><button data-live-path="src" aria-disabled="true">${play}</button><button data-live-path="src/a.ts" aria-disabled="true">${play}</button><button data-live-path="src-old/b.ts" aria-disabled="true">${play}</button><button data-live-mutant="k78a" aria-disabled="true">${getLiveIcon('refresh')}Re-check</button>`,
  )
}

/**
 * Describes each button of the page.
 *
 * @returns Whether it does nothing, and the name of its icon.
 */
function describeButtons(): string[] {
  return [...document.querySelectorAll('button')].map(button => {
    let icon = button.querySelector('.icon')!.getAttribute('class')!
    return `${button.getAttribute('aria-disabled')} ${icon.replace('icon icon-', '')}`
  })
}

describe('paintLiveButtons', () => {
  it.each([
    {
      buttons: [
        'false player-play',
        'true player-stop',
        'false player-play',
        'false player-play',
        'false player-play',
        'false refresh',
      ],
      state: { running: false, inert: false, asked: null },
    },
    {
      buttons: [
        'true loader',
        'true player-stop',
        'true player-play',
        'true player-play',
        'true player-play',
        'true refresh',
      ],
      state: { running: true, inert: true, asked: null },
    },
    {
      buttons: [
        'true loader',
        'true player-stop',
        'true player-play',
        'true loader',
        'true player-play',
        'true refresh',
      ],
      state: { asked: { paths: ['src/a.ts'] }, running: true, inert: true },
    },
    {
      buttons: [
        'true loader',
        'true player-stop',
        'true loader',
        'true loader',
        'true player-play',
        'true refresh',
      ],
      state: { asked: { paths: ['src'] }, running: true, inert: true },
    },
    {
      buttons: [
        'true player-play',
        'true player-stop',
        'true player-play',
        'true player-play',
        'true player-play',
        'true loader',
      ],
      state: { asked: { mutantIds: ['k78a'] }, running: false, inert: true },
    },
    {
      buttons: [
        'true loader',
        'true player-stop',
        'true player-play',
        'true player-play',
        'true player-play',
        'true refresh',
      ],
      state: { running: false, inert: true, asked: {} },
    },
  ])('sets the buttons of the runs for $state', ({ buttons, state }) => {
    show()
    paintLiveButtons(document, state)

    expect(describeButtons()).toStrictEqual(buttons)
    expect(
      document.querySelector('[data-live-mutant]')!.textContent.trim(),
    ).toBe('Re-check')
  })

  it('replaces only the icons that change, and puts the icon back once the run ends', () => {
    show()
    let icons = new Set(document.querySelectorAll('.icon'))
    paintLiveButtons(document, {
      asked: { paths: ['src'] },
      running: true,
      inert: true,
    })
    let busy = [...document.querySelectorAll('.icon')]

    expect(busy.map(icon => icons.has(icon))).toStrictEqual([
      false,
      true,
      false,
      false,
      true,
      true,
    ])
    paintLiveButtons(document, {
      asked: { paths: ['src'] },
      running: true,
      inert: true,
    })

    expect([...document.querySelectorAll('.icon')]).toStrictEqual(busy)
    paintLiveButtons(document, { running: false, inert: false, asked: null })

    expect(describeButtons()).toStrictEqual([
      'false player-play',
      'true player-stop',
      'false player-play',
      'false player-play',
      'false player-play',
      'false refresh',
    ])
  })
})
