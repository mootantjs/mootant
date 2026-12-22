import { describe, expect, it } from 'vitest'

import { isSvgDescendant } from '../../../../core/mutators/shared/is-svg-descendant'
import { createTestFile } from '../../../helpers/create-test-file'

describe('isSvgDescendant', () => {
  it.each<[string, string, boolean]>([
    ['<svg><path d="M0" /></svg>', '<path d="M0" />', true],
    ['<svg><g><use href="#a" /></g></svg>', '<use href="#a" />', true],
    [
      '<svg>{items.map(item => <circle id={item} />)}</svg>',
      '<circle id={item} />',
      true,
    ],
    ['<svg><foreignObject /></svg>', '<foreignObject />', true],
    [
      '<svg><foreignObject><input name="a" /></foreignObject></svg>',
      '<input name="a" />',
      false,
    ],
    ['<svg aria-label="Logo"><path /></svg>', '<svg aria-label="Logo">', false],
    ['<div><input /></div>', '<input />', false],
    ['<Svg><path /></Svg>', '<path />', false],
    ['<svg.Icon><path /></svg.Icon>', '<path />', false],
  ])('answers %s for %s with %s', (source, element, expected) => {
    let { sourceCode, find } = createTestFile(`x = ${source}`, 'example.tsx')

    expect(
      isSvgDescendant(find('JSXOpeningElement', element), sourceCode),
    ).toBe(expected)
  })
})
