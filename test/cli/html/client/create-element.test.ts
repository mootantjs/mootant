// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'

import { createElement } from '../../../../cli/html/client/create-element'

describe('createElement', () => {
  it('creates the element of a piece of markup, not yet in the page', () => {
    let element = createElement(
      document,
      '<button class="live-run" type="button" data-live-path="src">Run <b>src</b></button>',
    )

    expect(element.tagName).toBe('BUTTON')
    expect(element.className).toBe('live-run')
    expect(element.dataset['livePath']).toBe('src')
    expect(element.innerHTML).toBe('Run <b>src</b>')
    expect(element.isConnected).toBe(false)
    document.body.append(element)

    expect(document.body.lastElementChild).toBe(element)
  })
})
