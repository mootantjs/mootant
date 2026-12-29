import { describe, expect, it, vi } from 'vitest'

import { getForcedTestJustifier } from '../../../../core/mutators/shared/get-forced-test-justifier'
import { createRunContext } from '../../../../core/mutators/shared/create-run-context'
import { createTestContext } from '../../../helpers/create-test-context'

describe('getForcedTestJustifier', () => {
  it.each<{
    coarseMutants?: boolean
    expected: string | null
    ownable: boolean
    source: string
  }>([
    {
      expected: 'owned condition x, exact',
      source: 'if (x) go()',
      ownable: true,
    },
    {
      expected: 'toward condition x, exact',
      source: 'if (x) go()',
      ownable: false,
    },
    {
      expected: 'owned condition seen.has(key), guessed',
      source: 'if (seen.has(key)) go()',
      ownable: true,
    },
    {
      expected: 'toward comparison-operator x > 1, exact',
      source: 'if (x > 1) go()',
      ownable: true,
    },
    {
      expected: 'toward comparison-operator x > 1, exact',
      source: 'if (map.delete(key) && x > 1) go()',
      ownable: true,
    },
    {
      expected: 'toward comparison-operator x > 1, guessed',
      source: 'if (x > 1 && seen.has(key)) go()',
      ownable: true,
    },
    {
      source: 'if (x > 1 && map.delete(key)) go()',
      expected: null,
      ownable: true,
    },
    {
      source: 'if (map.delete(key)) go()',
      expected: null,
      ownable: true,
    },
    {
      expected: 'owned condition cursor.ready, guessed',
      source: 'if (cursor.ready) go()',
      ownable: true,
    },
    {
      expected: 'toward condition cursor.ready, guessed',
      source: 'if (cursor.ready) go()',
      ownable: false,
    },
    {
      expected: 'toward comparison-operator cursor.left > 1, exact',
      source: 'if (cursor.left > 1) go()',
      ownable: true,
    },
    {
      source: 'if (map.delete(key) && (cursor.ready ? x : false)) go()',
      expected: 'toward condition cursor.ready, guessed',
      ownable: true,
    },
    {
      source: 'if (cursor.ready) go()',
      coarseMutants: true,
      expected: null,
      ownable: true,
    },
    {
      source: 'if (seen.has(key)) go()',
      coarseMutants: true,
      expected: null,
      ownable: true,
    },
    {
      source: 'if (cursor.ready) go()',
      coarseMutants: true,
      expected: null,
      ownable: false,
    },
    {
      expected: 'toward comparison-operator x > 1, exact',
      source: 'if (cursor.ready && x > 1) go()',
      coarseMutants: true,
      ownable: true,
    },
    {
      expected: 'owned condition x, exact',
      source: 'if (x) go()',
      coarseMutants: true,
      ownable: true,
    },
  ])(
    'justifies the forced test of $source, owner allowed: $ownable, coarse mutants: $coarseMutants',
    ({ coarseMutants, expected, ownable, source }) => {
      let { context, find } = createTestContext(source, { coarseMutants })
      let found = getForcedTestJustifier(
        {
          candidate: {
            node: find('ExpressionStatement'),
            mutator: 'statement-removal',
          },
          decision: find('IfStatement').test,
          value: false,
        },
        createRunContext(context),
        ownable,
      )

      expect(
        found &&
          `${found.owned ? 'owned' : 'toward'} ${found.by.mutator} ${context.sourceCode.getText(found.by.node)}, ${found.heuristic ? 'guessed' : 'exact'}`,
      ).toBe(expected)
    },
  )

  it.each<[string, (test: string) => string]>([
    ['cursor.ready', test => `(${test} ? true : false)`],
    ['cursor.ready', test => `(${test} ? x : false)`],
    ['cache.has(key)', test => `(${test} ? x : false)`],
    ['cache.has(key)', test => `(x > 1 && ${test} ? true : false)`],
  ])(
    'asks about the tests of conditionals nested around %s a polynomial number of times',
    (innermost, nest) => {
      /**
       * Counts the questions about condition tests that one search asks.
       *
       * @param depth - Number of nested conditionals.
       * @returns Number of questions.
       */
      function countQuestions(depth: number): number {
        let test = innermost
        for (let level = 0; level < depth; level++) {
          test = nest(test)
        }
        let { context, find } = createTestContext(`if (${test}) go()`)
        let isConditionTest = vi.spyOn(context.syntax, 'isConditionTest')
        getForcedTestJustifier(
          {
            candidate: {
              node: find('ExpressionStatement'),
              mutator: 'statement-removal',
            },
            decision: find('IfStatement').test,
            value: false,
          },
          createRunContext(context),
          true,
        )
        return isConditionTest.mock.calls.length
      }

      /*
       * Twice the depth asks up to 16 times as often when the growth is at most
       * of the fourth power, and at least 64 times when each level doubles it.
       */
      expect(countQuestions(12)).toBeLessThanOrEqual(16 * countQuestions(6))
    },
  )
})
