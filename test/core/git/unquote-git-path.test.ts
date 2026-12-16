import { describe, expect, it } from 'vitest'

import { unquoteGitPath } from '../../../core/git/unquote-git-path'

/**
 * The bell control, U+0007, which git quotes as `\a`.
 */
const BELL = '\u{7}'

/**
 * The start of heading control, U+0001, which git quotes as `\001`.
 */
const START_OF_HEADING = '\u{1}'

describe('unquoteGitPath', () => {
  it('reads C escapes, octal UTF-8 bytes and plain characters', () => {
    expect(unquoteGitPath(String.raw`"b/a\tb\n\"c\"\\d.ts"`)).toBe(
      'b/a\tb\n"c"\\d.ts',
    )
    expect(unquoteGitPath(String.raw`"b/\303\251t\303\251.ts"`)).toBe(
      'b/été.ts',
    )
    expect(unquoteGitPath(String.raw`"b/\a\b\f\r\v.ts"`)).toBe(
      `b/${BELL}\b\f\r\v.ts`,
    )
    expect(unquoteGitPath(String.raw`"b/é😀\q.ts"`)).toBe('b/é😀q.ts')
    expect(unquoteGitPath(String.raw`"b/\0012.ts"`)).toBe(
      `b/${START_OF_HEADING}2.ts`,
    )
  })
})
