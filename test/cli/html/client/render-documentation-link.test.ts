import { describe, expect, it } from 'vitest'

import { renderDocumentationLink } from '../../../../cli/html/client/render-documentation-link'
import { getIcon } from '../../../../cli/html/client/get-icon'
import { squashHtml } from '../../../helpers/squash-html'

describe('renderDocumentationLink', () => {
  it('links the content to the page of the mutator in a new tab', () => {
    let html = renderDocumentationLink(
      {
        url: 'https://example.com/a?b=1&c="2"',
        description: 'Swaps a thing.',
        id: 'acme/swap',
        mutants: 1,
      },
      '<code>acme/swap</code>',
    )

    expect(squashHtml(html)).toBe(
      squashHtml(
        `<a class="documentation-link" href="https://example.com/a?b=1&amp;c=&quot;2&quot;" target="_blank" rel="noopener noreferrer" title="Documentation of acme/swap" aria-label="Documentation of acme/swap"><code>acme/swap</code>${getIcon('external-link')}</a>`,
      ),
    )
  })

  it('keeps the content alone for a mutator without a page', () => {
    expect(
      renderDocumentationLink(
        { description: 'Swaps a thing.', id: 'swap', mutants: 1, url: null },
        '<code>swap</code>',
      ),
    ).toBe('<code>swap</code>')
  })
})
