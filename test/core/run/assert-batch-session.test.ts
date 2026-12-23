import { describe, expect, it } from 'vitest'

import { assertBatchSession } from '../../../core/run/assert-batch-session'

describe('assertBatchSession', () => {
  it('accepts a session with runBatch, its own or inherited', () => {
    let session = { runBatch: () => null }

    expect(() => {
      assertBatchSession(session as never, 'acme')
    }).not.toThrow()
    expect(() => {
      assertBatchSession(Object.create(session) as never, 'acme')
    }).not.toThrow()
  })

  it.each([
    undefined,
    {},
    { runBatch: undefined },
    { runBatch: null },
    { runBatch: true },
  ])(
    'rejects the session %o with the name of the adapter and the fields',
    session => {
      expect(() => {
        assertBatchSession(session as never, 'acme')
      }).toThrow(
        new TypeError(
          'The test runner adapter "acme" is invalid: "batch" is true, so its session must have a "runBatch" function.',
        ),
      )
    },
  )
})
