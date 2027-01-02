import { describe, expect, it } from 'vitest'

import { listTypeErrors } from '../../../core/typecheck/list-type-errors'

describe('listTypeErrors', () => {
  it('renders each error with its number and the first line of its message', () => {
    expect(
      listTypeErrors([
        {
          message: "Type 'A' is not assignable to type 'B'.\n  They differ.",
          code: 2322,
          start: 4,
          end: 9,
        },
        { message: "Cannot find name 'rest'.", code: 2304, start: 12, end: 16 },
      ]),
    ).toStrictEqual({
      reached: [
        "TS2322: Type 'A' is not assignable to type 'B'.",
        "TS2304: Cannot find name 'rest'.",
      ],
      errors: [
        "TS2322: Type 'A' is not assignable to type 'B'.",
        "TS2304: Cannot find name 'rest'.",
      ],
    })
  })

  it('leaves out the error of an unused directive', () => {
    expect(
      listTypeErrors([
        {
          message: "Unused '@ts-expect-error' directive.",
          code: 2578,
          start: 0,
          end: 19,
        },
      ]),
    ).toStrictEqual({ reached: [], errors: [] })
  })

  it('tells the errors that start in code that is never reached apart', () => {
    let unreachable = 'Unreachable code detected.'

    expect(
      listTypeErrors([
        { message: unreachable, code: 7027, start: 10, end: 20 },
        { message: unreachable, code: 7027, start: 30, end: 40 },
        { message: 'Before.', code: 2000, start: 9, end: 12 },
        { message: 'First.', code: 2001, start: 10, end: 11 },
        { message: 'Last.', code: 2002, start: 19, end: 25 },
        { message: 'After.', code: 2003, start: 20, end: 21 },
        { message: 'Second.', code: 2004, start: 35, end: 36 },
      ]),
    ).toStrictEqual({
      errors: [
        'TS2000: Before.',
        'TS2001: First.',
        'TS2002: Last.',
        'TS2003: After.',
        'TS2004: Second.',
      ],
      reached: ['TS2000: Before.', 'TS2003: After.'],
    })
  })
})
