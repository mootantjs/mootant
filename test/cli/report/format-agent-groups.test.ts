import { describe, expect, it } from 'vitest'

import { formatAgentGroups } from '../../../cli/report/format-agent-groups'

describe('formatAgentGroups', () => {
  it('prints each file once, and the declarations and source line only when they change', () => {
    let survivor = { before: ['  return size < limit'], line: 4 }
    let constant = { before: ['export let ratio = 2 * 3  '], line: 6 }

    expect(
      formatAgentGroups([
        {
          lines: ['killed000001 1:19 string-literal Killed'],
          file: 'a.ts',
          scope: null,
        },
        {
          lines: ['survived0001 4:10 comparison-operator', 'extend: a.test.ts'],
          mutant: survivor,
          scope: 'fits',
          file: 'a.ts',
        },
        {
          lines: ['errored00001 4:10 conditional'],
          mutant: survivor,
          scope: 'fits',
          file: 'a.ts',
        },
        {
          lines: ['timeout00001 5:3 number-literal Timeout'],
          scope: 'fits',
          file: 'a.ts',
        },
        {
          lines: ['survived0002 4:17 number-literal'],
          mutant: survivor,
          scope: 'fits',
          file: 'a.ts',
        },
        {
          lines: ['uncovered001 6:20 arithmetic-operator'],
          mutant: constant,
          file: 'a.ts',
          scope: null,
        },
        {
          lines: ['uncovered002 6:20 arithmetic-operator'],
          mutant: constant,
          file: 'b.ts',
          scope: null,
        },
      ]),
    ).toStrictEqual([
      '',
      'a.ts',
      '@ top level',
      '  killed000001 1:19 string-literal Killed',
      '@ fits',
      '4|  return size < limit',
      '  survived0001 4:10 comparison-operator',
      '    extend: a.test.ts',
      '  errored00001 4:10 conditional',
      '  timeout00001 5:3 number-literal Timeout',
      '  survived0002 4:17 number-literal',
      '@ top level',
      '6|export let ratio = 2 * 3',
      '  uncovered001 6:20 arithmetic-operator',
      '',
      'b.ts',
      '@ top level',
      '6|export let ratio = 2 * 3',
      '  uncovered002 6:20 arithmetic-operator',
    ])
  })

  it('prints the source line again under another declaration', () => {
    let mutant = { before: ['  return items.map(item => item * 2)'], line: 2 }

    expect(
      formatAgentGroups([
        {
          lines: ['method000001 2:10 method-call'],
          scope: 'double',
          file: 'a.ts',
          mutant,
        },
        {
          lines: ['number000001 2:34 number-literal Killed'],
          scope: 'double.<arrow>',
          file: 'a.ts',
        },
        {
          lines: ['array0000001 2:10 array-method'],
          scope: 'double',
          file: 'a.ts',
          mutant,
        },
      ]),
    ).toStrictEqual([
      '',
      'a.ts',
      '@ double',
      '2|  return items.map(item => item * 2)',
      '  method000001 2:10 method-call',
      '@ double.<arrow>',
      '  number000001 2:34 number-literal Killed',
      '@ double',
      '2|  return items.map(item => item * 2)',
      '  array0000001 2:10 array-method',
    ])
  })

  it('shows the line of the focus as the slim report gives it', () => {
    let focus = { replacement: '', original: "'b'", column: 3, line: 3 }

    expect(
      formatAgentGroups([
        {
          mutant: { before: ["  'a',", "  'b',"], line: 2, focus },
          lines: ['removed00001 3:3 array-element'],
          scope: 'items',
          file: 'a.ts',
        },
        {
          mutant: { before: ['…items.length > 0…'], line: 7 },
          lines: ['compared0001 7:95 comparison-operator'],
          scope: 'items',
          file: 'a.ts',
        },
      ]),
    ).toStrictEqual([
      '',
      'a.ts',
      '@ items',
      "3|  'b',",
      '  removed00001 3:3 array-element',
      '7|…items.length > 0…',
      '  compared0001 7:95 comparison-operator',
    ])
  })

  it('prints rows without declarations or source lines under their file only', () => {
    expect(
      formatAgentGroups([
        { lines: ['1:5 conditional subsumed/negated-equality'], file: 'a.ts' },
        {
          lines: ['1:13 string-content subsumed/emptied-string'],
          file: 'a.ts',
        },
      ]),
    ).toStrictEqual([
      '',
      'a.ts',
      '  1:5 conditional subsumed/negated-equality',
      '  1:13 string-content subsumed/emptied-string',
    ])
  })

  it('prints nothing without rows', () => {
    expect(formatAgentGroups([])).toStrictEqual([])
  })
})
