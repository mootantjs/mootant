// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'

import { createElement } from '../../../../cli/html/client/create-element'
import { getRunBody } from '../../../../cli/html/client/get-run-body'

describe('getRunBody', () => {
  it.each([
    {
      markup: '<button data-live-path="src/a.ts"></button>',
      body: { paths: ['src/a.ts'] },
    },
    {
      markup: '<button data-live-mutant="k78a"></button>',
      body: { mutantIds: ['k78a'] },
    },
    { markup: '<button data-live-run></button>', body: {} },
  ])('asks for $body with $markup', ({ markup, body }) => {
    expect(getRunBody(createElement(document, markup))).toStrictEqual(body)
  })
})
