import { describe, expect, it } from 'vitest'

import { REACHED_MARKER } from '../../../adapters/bun/reached-marker'
import { readBunErrors } from '../../../adapters/bun/read-bun-errors'

/**
 * Character that begins the code of a color.
 */
const ESCAPE = '\u{1B}'

/**
 * Cross that Bun puts before a failed test when it prints colors.
 */
const CROSS = '\u{2717}'

/**
 * Prints the heading of a failed test in colors, as Bun does.
 *
 * @param name - Name of the test.
 * @returns The line.
 */
function printColored(name: string): string {
  let reset = `${ESCAPE}[0m`
  return `${reset}${ESCAPE}[31m${CROSS}${reset}${reset}${ESCAPE}[1m ${name}${reset} ${reset}${ESCAPE}[2m[0.02ms${reset}${ESCAPE}[2m]${reset}`
}

describe('readBunErrors', () => {
  it('counts the failures before the mark of the reach and all of them', () => {
    let printed = [
      'error: first',
      '(fail) first [0.02ms]',
      `no line break(fail) outer > (unnamed) [5.52ms]`,
      '',
      REACHED_MARKER,
      '# Unhandled error between tests',
      '-------------------------------',
      'error: stray',
      '(fail) last [1.43ms]',
      ' 0 pass',
      ' 4 fail',
    ].join('\n')

    expect(readBunErrors(printed)).toStrictEqual({
      reason: 'error: first',
      outside: 'stray',
      count: 4,
      early: 2,
    })
  })

  it('counts them in colors too, but not a cross that the project prints', () => {
    let printed = [
      printColored('first'),
      `${CROSS} a list of the project`,
      `${ESCAPE}[33m${CROSS}${ESCAPE}[0m another one`,
      `${ESCAPE}[31m${CROSS}${ESCAPE}[0m a red one`,
      REACHED_MARKER,
      `${ESCAPE}[0m${ESCAPE}[31mUnhandled error${ESCAPE}[0m between tests`,
      `${ESCAPE}[31merror${ESCAPE}[0m${ESCAPE}[2m:${ESCAPE}[0m ${ESCAPE}[1mCannot find it${ESCAPE}[0m`,
      printColored('last'),
    ].join('\n')

    expect(readBunErrors(printed)).toStrictEqual({
      reason: 'error: Cannot find it',
      outside: 'Cannot find it',
      count: 3,
      early: 1,
    })
  })

  it('counts the failures again that Bun lists once more at its end, but not as earlier ones', () => {
    let printed = [
      '(fail) a [1.28ms]',
      REACHED_MARKER,
      '(fail) b [1.28ms]',
      '',
      '2 tests failed:',
      '(fail) a [1.28ms]',
      '(fail) b [1.28ms]',
      '',
      ' 21 pass',
    ].join('\n')

    expect(readBunErrors(printed)).toMatchObject({ count: 4, early: 1 })
  })

  it('takes all failures for earlier ones without the mark', () => {
    expect(readBunErrors('(fail) a\n(fail) b\n')).toMatchObject({
      outside: null,
      count: 2,
      early: 2,
    })
  })

  it('has words of its own for an error outside tests that Bun does not name', () => {
    expect(
      readBunErrors(
        'error: earlier\n\n# Unhandled error between tests\n-----\nProblem: text\n',
      ).outside,
    ).toBe('Bun names no error.')
  })

  it.each([
    [
      'bun test v1.5.0 (9749a871a)\n\n  1 | x\nerror: Cannot find module\n',
      'error: Cannot find module',
    ],
    [
      'bun test v1.5.0 (9749a871a)\n\na.test.ts:\n1 | x\nTypeError: no Window\n',
      'TypeError: no Window',
    ],
    [
      'bun test v1.5.0 (9749a871a)\n\na.test.ts:\npanic(main thread): Segmentation fault at address 0x0\noh no\n',
      'panic(main thread): Segmentation fault at address 0x0',
    ],
    [
      'bun test v1.5.0 (9749a871a)\n\na.test.ts:\nENOENT: no such file or directory\n',
      'ENOENT: no such file or directory',
    ],
    ['bun test v1.5.0 (9749a871a)\n\na.test.ts:\n  text\n', null],
    ['', null],
  ])('finds the first error that %j names: %j', (printed, reason) => {
    expect(readBunErrors(printed)).toStrictEqual({
      outside: null,
      count: 0,
      early: 0,
      reason,
    })
  })
})
