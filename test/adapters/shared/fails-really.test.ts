import { describe, expect, it } from 'vitest'

import type { DryFile } from '../../../types/adapter/dry-file'
import type { DryTest } from '../../../types/adapter/dry-test'

import { failsReally } from '../../../adapters/shared/fails-really'
import { createTryFacts } from '../../helpers/create-try-facts'

/**
 * What a dry run reported of a test file.
 */
interface Report {
  /**
   * Its tests, and those of other files after them.
   */
  tests: DryTest[]

  /**
   * The file itself.
   */
  entry: DryFile
}

/**
 * Builds what a dry run reported of the file `a`.
 *
 * @param fields - Whether the file failed outside its tests, and its tests.
 * @returns Report with every field of the file set.
 */
function createReport(
  fields: { loadFailed?: boolean; tests?: DryTest[] } = {},
): Report {
  let { loadFailed = false, tests = [] } = fields
  return {
    entry: {
      file: '/p/a.test.js',
      concurrent: false,
      hookDuration: 0,
      loadDuration: 0,
      project: '',
      errors: [],
      covers: [],
      loadFailed,
      hits: 0,
    },
    tests,
  }
}

/**
 * Builds the test `x` of a file with its one try.
 *
 * @param failed - Whether its try failed.
 * @param file - Absolute path of its test file.
 * @returns Test whose id comes from the file.
 */
function createTest(failed: boolean, file = '/p/a.test.js'): DryTest {
  let id = `${file} x`
  return {
    tries: [createTryFacts({ test: id, failed })],
    project: '',
    line: null,
    name: 'x',
    file,
    id,
  }
}

describe('failsReally', () => {
  it.each<[string, { before: Report; now: Report }]>([
    [
      'a test that failed in the instrumented run too',
      {
        before: createReport({ tests: [createTest(true)] }),
        now: createReport({ tests: [createTest(true)] }),
      },
    ],
    [
      'a test that the instrumented run never ran, as its file failed outside its tests there',
      {
        now: createReport({ tests: [createTest(true)] }),
        before: createReport({ loadFailed: true }),
      },
    ],
    [
      'a file that failed outside its tests in both runs',
      {
        before: createReport({ loadFailed: true }),
        now: createReport({ loadFailed: true }),
      },
    ],
    [
      'a file that failed outside its tests here, with a test that failed in the instrumented run',
      {
        before: createReport({ tests: [createTest(true)] }),
        now: createReport({ loadFailed: true }),
      },
    ],
  ])('takes %s for real', (_, { before, now }) => {
    expect(failsReally(now.entry, now.tests, before)).toBe(true)
  })

  it.each<[string, { before?: Report; now: Report }]>([
    [
      'a test that passed in the instrumented run and fails only here',
      {
        before: createReport({ tests: [createTest(false)] }),
        now: createReport({ tests: [createTest(true)] }),
      },
    ],
    [
      'a test that the instrumented run never ran in a file that did not fail there',
      {
        now: createReport({ tests: [createTest(true)] }),
        before: createReport(),
      },
    ],
    [
      'a file that failed outside its tests only here',
      {
        now: createReport({ tests: [createTest(false)], loadFailed: true }),
        before: createReport({ tests: [createTest(false)] }),
      },
    ],
    [
      'a file that the instrumented run did not report',
      { now: createReport({ tests: [createTest(true)], loadFailed: true }) },
    ],
    [
      'a test that ran and passed in the instrumented run, though its file failed outside its tests there',
      {
        before: createReport({ tests: [createTest(false)], loadFailed: true }),
        now: createReport({ tests: [createTest(true)] }),
      },
    ],
    [
      "another file's failing test, beside a test of its own that passes here",
      {
        now: createReport({
          tests: [createTest(false), createTest(true, '/p/b.test.js')],
        }),
        before: createReport({ loadFailed: true }),
      },
    ],
  ])('takes %s for a flake', (_, { before, now }) => {
    expect(failsReally(now.entry, now.tests, before)).toBe(false)
  })
})
