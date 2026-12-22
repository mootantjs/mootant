import { describe, expect, it } from 'vitest'

import { slimRunMutant } from '../../../cli/report/slim-run-mutant'
import { createRunReport } from '../../helpers/create-run-report'

describe('slimRunMutant', () => {
  it('keeps what an agent needs of each mutant, shortening killed and timed-out ones', () => {
    let mutants = createRunReport().mutants.map(mutant => slimRunMutant(mutant))

    expect(mutants).toStrictEqual([
      {
        killedIn: 'test/cart.test.ts',
        mutator: 'string-literal',
        file: 'src/cart.ts',
        id: 'killed000001',
        status: 'Killed',
        path: 'batch',
        column: 19,
        line: 1,
      },
      {
        killedIn: 'test/limit.test.ts',
        mutator: 'number-literal',
        file: 'src/cart.ts',
        id: 'timeout00001',
        status: 'Timeout',
        column: 20,
        line: 2,
      },
      {
        test: {
          name: 'fits > small sizes',
          file: 'test/cart.test.ts',
          line: 12,
        },
        testFiles: { 'test/other.test.ts': 0, 'test/cart.test.ts': 2 },
        recheck: 'mootant run src --mutant survived0001',
        before: ['  return size < limit'],
        after: ['  return size <= limit'],
        mutator: 'comparison-operator',
        file: 'src/cart.ts',
        id: 'survived0001',
        status: 'Survived',
        column: 10,
        tests: 2,
        line: 4,
      },
      {
        test: {
          name: 'fits > small sizes',
          file: 'test/cart.test.ts',
          line: 12,
        },
        message: 'Tries of test/cart.test.ts went missing twice.',
        recheck: 'mootant run src --mutant errored00001',
        testFiles: { 'test/cart.test.ts': 1 },
        before: ['  return size < limit'],
        after: ['  return true'],
        mutator: 'conditional',
        file: 'src/cart.ts',
        id: 'errored00001',
        status: 'Error',
        column: 10,
        tests: 1,
        line: 4,
      },
      {
        recheck: 'mootant run src --mutant uncovered001',
        before: ['export let ratio = 2 * 3'],
        after: ['export let ratio = 2 / 3'],
        mutator: 'arithmetic-operator',
        status: 'NoCoverage',
        file: 'src/cart.ts',
        id: 'uncovered001',
        column: 20,
        tests: 0,
        line: 6,
      },
      {
        ignoredBy: {
          directive: 'mootant-ignore-next-line',
          column: 4,
          line: 7,
        },
        before: ['export let scale = 4 - 1'],
        after: ['export let scale = 4 + 1'],
        mutator: 'arithmetic-operator',
        reason: 'shown elsewhere',
        file: 'src/cart.ts',
        id: 'ignored00001',
        status: 'Ignored',
        column: 20,
        line: 8,
      },
      {
        test: {
          name: 'fits > small sizes',
          file: 'test/cart.test.ts',
          line: 12,
        },
        before: [
          'export let half = (size?: number) => (size !== undefined ? size / 2 : 0)',
        ],
        after: ['export let half = (size?: number) => (true ? size / 2 : 0)'],
        testFiles: { 'test/other.test.ts': 0, 'test/cart.test.ts': 2 },
        message: "TS18048: 'size' is possibly 'undefined'.",
        recheck: 'mootant run src --mutant compile00001',
        status: 'CompileError',
        mutator: 'conditional',
        file: 'src/cart.ts',
        id: 'compile00001',
        column: 39,
        tests: 2,
        line: 9,
      },
    ])
  })

  it('keeps a covering test without a line and leaves out a killing file that is not known', () => {
    let report = createRunReport()
    report.mutants[2]!.test!.line = null
    report.mutants[1]!.killedIn = null

    expect(slimRunMutant(report.mutants[2]!)).toMatchObject({
      test: { name: 'fits > small sizes', file: 'test/cart.test.ts' },
    })
    expect(
      Object.keys((slimRunMutant(report.mutants[2]!) as { test: object }).test),
    ).toStrictEqual(expect.not.arrayContaining(['line']))
    expect(slimRunMutant(report.mutants[1]!)).not.toHaveProperty('killedIn')
  })

  it('keeps the cause of a verdict and the scope when they are set', () => {
    let report = createRunReport()
    report.mutants[3]!.cause = 'assertion'
    report.mutants[3]!.scope = 'fits'

    expect(slimRunMutant(report.mutants[3]!)).toMatchObject({
      cause: 'assertion',
      scope: 'fits',
    })
  })

  it('gives a mutant to act on the position of the change its source lines show, and a killed one the start of its range', () => {
    let [killed, , survived] = createRunReport().mutants
    let lifted = {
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
      endColumn: 10,
      endLine: 7,
      column: 3,
      start: 22,
      line: 2,
      end: 88,
    }

    expect(slimRunMutant({ ...survived!, ...lifted })).toMatchObject({
      before: ['    role="search"'],
      column: 5,
      line: 3,
    })
    expect(slimRunMutant({ ...killed!, ...lifted })).toMatchObject({
      column: 3,
      line: 2,
    })
  })

  it('orders the fields as --json prints them', () => {
    let [killed, , survived] = createRunReport().mutants

    expect(JSON.stringify(slimRunMutant(killed!))).toBe(
      '{"killedIn":"test/cart.test.ts","mutator":"string-literal","column":19,"file":"src/cart.ts","line":1,"id":"killed000001","path":"batch","status":"Killed"}',
    )
    expect(JSON.stringify(slimRunMutant(survived!))).toBe(
      '{"mutator":"comparison-operator","column":10,"status":"Survived","before":["  return size < limit"],"after":["  return size <= limit"],"file":"src/cart.ts","line":4,"id":"survived0001","testFiles":{"test/cart.test.ts":2,"test/other.test.ts":0},"test":{"line":12,"file":"test/cart.test.ts","name":"fits > small sizes"},"tests":2,"recheck":"mootant run src --mutant survived0001"}',
    )
  })
})
