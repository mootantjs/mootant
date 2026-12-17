import { describe, expect, it } from 'vitest'

import type { RunStatus } from '../../../types/run/run-status'

import { describeMutant } from '../../../cli/report/describe-mutant'

describe('describeMutant', () => {
  it.each([
    ['Survived', 'comparison-operator (survived)'],
    ['NoCoverage', 'comparison-operator (no coverage)'],
    ['Error', 'comparison-operator (error)'],
  ] satisfies [RunStatus, string][])('names %s as %s', (status, expected) => {
    expect(describeMutant({ mutator: 'comparison-operator', status })).toBe(
      expected,
    )
  })
})
