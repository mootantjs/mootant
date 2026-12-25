import { describe, expect, it } from 'vitest'

import { readTestError } from '../../../../adapters/bun/preload/read-test-error'

/**
 * Character that begins the code of a color.
 */
const ESCAPE = '\u{1B}'

/**
 * Code after which a terminal prints dim text.
 */
const DIM = `${ESCAPE}[2m`

/**
 * Code after which a terminal prints plain text.
 */
const PLAIN = `${ESCAPE}[0m`

describe('readTestError', () => {
  it('tells nothing of a test without an error', () => {
    expect(readTestError(undefined)).toStrictEqual({
      timedOut: false,
      message: null,
    })
  })

  it.each([
    [new Error('expected 1\nto be 2'), 'expected 1'],
    [new TypeError('test timed out after 5ms'), 'test timed out after 5ms'],
    [
      new Error('outside', { cause: new Error('test timed out after 5ms') }),
      'outside',
    ],
    ['test timed out after 5ms', 'test timed out after 5ms'],
    [null, 'null'],
  ])('gives the first line of %o', (error, message) => {
    expect(readTestError(error)).toStrictEqual({ timedOut: false, message })
  })

  it('leaves out the colors of a message', () => {
    expect(
      readTestError(new Error(`${DIM}expect(${PLAIN}received${DIM})${PLAIN}`))
        .message,
    ).toBe('expect(received)')
  })

  it('tells the time limit of a test of node:test', () => {
    expect(
      readTestError(
        Object.assign(new Error('test timed out after 20ms'), {
          code: 'ERR_TEST_FAILURE',
        }),
      ),
    ).toStrictEqual({ message: 'test timed out after 20ms', timedOut: true })
  })

  it('gives what a subtest threw', () => {
    expect(
      readTestError(
        Object.assign(
          new Error('1 subtest failed', {
            cause: new Error('test timed out after 20ms'),
          }),
          { failureType: 'subtestsFailed', code: 'ERR_TEST_FAILURE' },
        ),
      ),
    ).toStrictEqual({ message: 'test timed out after 20ms', timedOut: false })
  })

  it('gives what a subtest of a subtest threw, a time limit too', () => {
    let limit = Object.assign(new Error('test timed out after 20ms'), {
      code: 'ERR_TEST_FAILURE',
    })
    /**
     * Wraps an error twice, as the tests around a subtest of a subtest do.
     *
     * @param cause - What the innermost one threw.
     * @returns Error of the outermost test.
     */
    function wrap(cause: Error): Error {
      let fields = { failureType: 'subtestsFailed', code: 'ERR_TEST_FAILURE' }
      let inner = new Error('1 subtest failed', { cause })
      Object.assign(inner, fields)
      return Object.assign(
        new Error('1 subtest failed', { cause: inner }),
        fields,
      )
    }

    expect(readTestError(wrap(new Error('expected 3')))).toStrictEqual({
      message: 'expected 3',
      timedOut: false,
    })
    expect(readTestError(wrap(limit))).toStrictEqual({
      message: 'test timed out after 20ms',
      timedOut: true,
    })
  })

  it('gives the null that a subtest threw', () => {
    expect(
      readTestError(
        Object.assign(new Error('1 subtest failed', { cause: null }), {
          failureType: 'subtestsFailed',
          code: 'ERR_TEST_FAILURE',
        }),
      ),
    ).toStrictEqual({ message: 'null', timedOut: false })
  })

  it.each([1, 2])(
    'ends at an error that is its own cause, %d errors away',
    length => {
      let [first, ...rest] = Array.from({ length }, (_, index) =>
        Object.assign(new Error(`failure ${index}`), {
          failureType: 'subtestsFailed',
          code: 'ERR_TEST_FAILURE',
        }),
      )
      for (let [index, error] of rest.entries()) {
        ;[first!, ...rest][index]!.cause = error
      }
      ;[first!, ...rest].at(-1)!.cause = first

      expect(readTestError(first)).toStrictEqual({
        message: 'failure 0',
        timedOut: false,
      })
    },
  )

  it('leaves a subtest without a cause its own message', () => {
    expect(
      readTestError(
        Object.assign(new Error('test timed out after 20ms'), {
          failureType: 'subtestsFailed',
          code: 'ERR_TEST_FAILURE',
        }),
      ),
    ).toStrictEqual({ message: 'test timed out after 20ms', timedOut: false })
  })
})
