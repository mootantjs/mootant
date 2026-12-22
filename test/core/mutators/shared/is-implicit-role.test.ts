import { describe, expect, it } from 'vitest'

import { isImplicitRole } from '../../../../core/mutators/shared/is-implicit-role'
import { createTestFile } from '../../../helpers/create-test-file'

/**
 * Tells whether the quoted role of the element of a snippet is its implicit
 * role.
 *
 * @param source - JSX of the snippet.
 * @param role - Quoted value of the role.
 * @param element - Text of the opening tag to read; the first tag of the
 *   snippet when omitted.
 * @returns Whether the element has that role anyway.
 */
function check(source: string, role: string, element?: string): boolean {
  let { sourceCode, find } = createTestFile(`x = ${source}`, 'example.tsx')
  return isImplicitRole(role, find('JSXOpeningElement', element), sourceCode)
}

describe('isImplicitRole', () => {
  it.each<[string, string]>([
    ['<nav />', 'navigation'],
    ['<nav />', ' Navigation '],
    ['<img alt="" />', 'none'],
    ['<img alt="" />', 'presentation'],
    ['<img alt="Logo" />', 'img'],
    ['<header />', 'banner'],
    ['<div />', ''],
    ['<div />', '  '],
  ])('finds that %s has the role %j anyway', (source, role) => {
    expect(check(source, role)).toBe(true)
  })

  it.each<[string, string, undefined | string]>([
    ['<article><header /></article>', 'banner', '<header />'],
    ['<img alt="Logo" />', 'none', undefined],
    ['<nav />', 'list', undefined],
    ['<div />', 'none', undefined],
    ['<a href={url} />', 'link', undefined],
  ])('finds that %s lacks the role %j', (source, role, element) => {
    expect(check(source, role, element)).toBe(false)
  })
})
