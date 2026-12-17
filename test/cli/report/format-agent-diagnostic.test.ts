import { describe, expect, it } from 'vitest'

import { formatAgentDiagnostic } from '../../../cli/report/format-agent-diagnostic'

describe('formatAgentDiagnostic', () => {
  it.each([
    {
      diagnostic: {
        message: 'Tests fail with the switched file.',
        code: 'instrumentation-break' as const,
        severity: 'error' as const,
        file: 'src/cart.ts',
        column: null,
        line: null,
      },
      expected:
        'error: src/cart.ts: Tests fail with the switched file. [instrumentation-break]',
    },
    {
      diagnostic: {
        code: 'unknown-mutator' as const,
        message: 'Unknown mutator "x".',
        severity: 'warning' as const,
        file: 'src/cart.ts',
        column: 3,
        line: 2,
      },
      expected:
        'warning: src/cart.ts:2:3: Unknown mutator "x". [unknown-mutator]',
    },
    {
      diagnostic: {
        message: '"adds" gave different results.',
        code: 'unrepeatable-test' as const,
        severity: 'warning' as const,
        file: 'test/a.test.ts',
        column: null,
        line: 4,
      },
      expected:
        'warning: test/a.test.ts:4: "adds" gave different results. [unrepeatable-test]',
    },
    {
      diagnostic: {
        message: 'pool "threads" changed to "forks".',
        code: 'config-overridden' as const,
        severity: 'warning' as const,
        column: null,
        file: null,
        line: null,
      },
      expected:
        'warning: pool "threads" changed to "forks". [config-overridden]',
    },
  ])('formats $expected', ({ diagnostic, expected }) => {
    expect(formatAgentDiagnostic(diagnostic)).toBe(expected)
  })
})
