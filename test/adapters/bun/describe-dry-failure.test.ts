import { describe, expect, it } from 'vitest'

import { describeDryFailure } from '../../../adapters/bun/describe-dry-failure'

describe('describeDryFailure', () => {
  it('keeps what Bun says of a failure', () => {
    expect(describeDryFailure({ message: 'boom', timedOut: false }, 20)).toBe(
      'boom',
    )
  })

  it('names the limit of a test that ran out of time and how to raise it', () => {
    expect(
      describeDryFailure({ message: 'test timed out', timedOut: true }, 20),
    ).toBe(
      'test timed out. The test has a limit of 20 ms and each of its hooks one of its own; raise the one that ran out, or --timeout in the test script.',
    )
  })

  it('tells of a suite hook that ran out of time', () => {
    expect(
      describeDryFailure({ message: 'test timed out', timedOut: true }, null),
    ).toBe(
      'A suite hook ran out of its time limit; raise that limit, or --timeout in the test script.',
    )
    expect(describeDryFailure({ message: 'boom', timedOut: false }, null)).toBe(
      'boom',
    )
  })

  it('names no limit that it does not know, as that of a fixture', () => {
    expect(
      describeDryFailure({ message: 'test timed out', timedOut: true }, 0),
    ).toBe('test timed out')
  })

  it('tells why .only is refused, whatever CI is in the environment', () => {
    let message =
      '.only is disabled in CI environments to prevent accidentally skipping tests. To override, set the environment variable CI=false.'

    expect(describeDryFailure({ timedOut: false, message }, 0)).toBe(
      `${message} mootant runs Bun as in CI; remove .only.`,
    )
  })
})
