import { describe, expect, it } from 'vitest'

import { createListReportMutant } from '../../helpers/create-list-report-mutant'
import { slimListMutant } from '../../../cli/report/slim-list-mutant'

/**
 * Pending mutant of `example.ts` at the top level, its line cut at the end.
 */
let mutant = createListReportMutant({ cutEnd: 12 })

/**
 * Mutant that removes the attribute on line 3 of a form element that starts on
 * line 2, with the source lines of the attribute.
 */
let lifted = createListReportMutant({
  focus: {
    original: 'role="search"',
    replacement: '',
    column: 5,
    start: 32,
    line: 3,
    end: 45,
  },
  original:
    '<form\n    role="search"\n    title="x"\n  >\n    <p>One</p>\n  </form>',
  replacement: '<form\n    \n    title="x"\n  >\n    <p>One</p>\n  </form>',
  before: ['    role="search"'],
  after: [' '.repeat(4)],
  mutator: 'jsx-element',
  file: 'view.tsx',
  endColumn: 10,
  endLine: 7,
  column: 3,
  start: 22,
  line: 2,
  end: 88,
})

describe('slimListMutant', () => {
  it('keeps the position, mutator, status and source lines marked where they were cut, without offsets and null fields', () => {
    expect(slimListMutant(mutant)).toStrictEqual({
      before: ["let unit = 'cm'…"],
      after: ["let unit = ''…"],
      mutator: 'string-literal',
      id: '000000000001',
      file: 'example.ts',
      status: 'Pending',
      column: 12,
      line: 1,
    })
  })

  it('keeps the scope, focus, ignore directive and reason when they are set', () => {
    expect(
      slimListMutant({
        ...mutant,
        focus: {
          replacement: '',
          original: 'cm',
          column: 13,
          start: 12,
          line: 1,
          end: 14,
        },
        ignoredBy: {
          directive: 'mootant-ignore-next-line',
          column: 1,
          line: 1,
        },
        reason: 'shown elsewhere',
        status: 'Ignored',
        scope: 'unit',
      }),
    ).toMatchObject({
      ignoredBy: { directive: 'mootant-ignore-next-line', column: 1, line: 1 },
      focus: { replacement: '', original: 'cm', column: 13, line: 1 },
      reason: 'shown elsewhere',
      status: 'Ignored',
      scope: 'unit',
    })
  })

  it('gives the position of the focus when the source lines are those of the focus', () => {
    expect(slimListMutant(lifted)).toMatchObject({
      before: ['    role="search"'],
      after: [' '.repeat(4)],
      column: 5,
      line: 3,
    })
  })

  it('gives the position of the range when the source lines are those of the whole change', () => {
    expect(
      slimListMutant({
        ...lifted,
        before: [
          '  <form',
          '    role="search"',
          '    title="x"',
          '  >',
          '    <p>One</p>',
          '  </form>',
        ],
        after: ['  <form>', '    <p>One</p>', '  </form>'],
        replacement: '<form>\n    <p>One</p>\n  </form>',
      }),
    ).toMatchObject({ column: 3, line: 2 })
    expect(
      slimListMutant(
        createListReportMutant({
          focus: {
            original: "'mm'",
            replacement: '',
            column: 20,
            start: 19,
            line: 1,
            end: 23,
          },
          before: ["let units = ['cm', 'mm']"],
          after: ["let units = ['cm']"],
          mutator: 'array-element',
          original: ", 'mm'",
          replacement: '',
          endColumn: 24,
          column: 18,
          start: 17,
          end: 23,
        }),
      ),
    ).toMatchObject({ column: 18, line: 1 })
  })
})
