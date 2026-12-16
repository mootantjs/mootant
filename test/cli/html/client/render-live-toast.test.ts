// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'

import type { LiveToast } from '../../../../types/html/live-toast'

import { renderLiveToast } from '../../../../cli/html/client/render-live-toast'
import { createElement } from '../../../../cli/html/client/create-element'

describe('renderLiveToast', () => {
  it.each<{ toast: LiveToast; icon: string }>([
    {
      toast: { title: 'Done: mootant run src', kind: 'done', text: null },
      icon: 'icon-circle-check',
    },
    {
      toast: { title: 'Stopped: mootant run src', kind: 'stopped', text: null },
      icon: 'icon-player-stop',
    },
    {
      toast: {
        text: 'Cannot read <mootant.config.ts> & stop.',
        title: 'Failed: mootant run "src"',
        kind: 'error',
      },
      icon: 'icon-alert-triangle',
    },
  ])('shows a $toast.kind notification with its icon', ({ toast, icon }) => {
    let element = createElement(document, renderLiveToast(toast))

    expect(element.className).toBe('live-toast')
    expect(element.dataset['kind']).toBe(toast.kind)
    expect(element.firstElementChild!.getAttribute('class')).toBe(
      `icon ${icon}`,
    )
    expect(element.querySelector('.live-toast-title')!.textContent).toBe(
      toast.title,
    )
    expect(element.querySelector('.live-toast-text')?.textContent ?? null).toBe(
      toast.text,
    )
    let close = element.lastElementChild as HTMLElement

    expect(close.dataset['liveClose']).toBe('')
    expect(close.getAttribute('aria-label')).toBe('Close')
    expect(close.querySelector('.icon-cross')?.tagName).toBe('svg')
  })
})
