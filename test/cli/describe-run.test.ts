import { describe, expect, it } from 'vitest'

import type { RunEvent } from '../../types/run/run-event'

import { describeRun } from '../../cli/describe-run'

/**
 * Start of a run of the test runner.
 */
type RunStart = Extract<RunEvent, { kind: 'run-start' }>

/**
 * Builds the start of a run of the test runner with nine units.
 *
 * @param fields - Fields that differ from the first isolated round of one
 *   mutant.
 * @returns The event.
 */
function startRun(fields: Partial<RunStart>): RunStart {
  return {
    chains: Array.from({ length: 9 }, (_, index) => index),
    costs: Array.from({ length: 9 }, () => 1000),
    kind: 'run-start',
    run: 'isolated',
    confirming: 0,
    survivors: 0,
    retrying: 0,
    mutants: 1,
    workers: 1,
    round: 1,
    units: 9,
    ...fields,
  }
}

describe('describeRun', () => {
  it.each<{
    fields: Partial<RunStart>
    rounded: boolean
    label: string
    short: string
  }>([
    {
      fields: { run: 'batch', mutants: 4 },
      label: 'batch testing 4 mutants',
      short: 'batch 4 mutants',
      rounded: false,
    },
    {
      label: 'batch testing 1 survivor with more tests',
      fields: { run: 'batch', mutants: 1, round: 2 },
      short: 'batch round 2: 1 survivor',
      rounded: true,
    },
    {
      label: 'recovering 2 mutants of lost batch tries',
      fields: { run: 'recovery', mutants: 2 },
      short: 'recovering 2 mutants',
      rounded: false,
    },
    {
      fields: { run: 'confirmation', mutants: 3 },
      label: 'confirming 3 timeouts',
      short: 'confirming 3',
      rounded: false,
    },
    {
      fields: { run: 'isolated', mutants: 1 },
      label: 'testing 1 mutant',
      short: '1 mutant',
      rounded: false,
    },
    {
      label: 'testing 3 survivors with more test files',
      fields: { survivors: 3, mutants: 3, round: 2 },
      short: 'round 2: 3 survivors',
      rounded: true,
    },
    {
      fields: { confirming: 1, mutants: 1, round: 2 },
      label: 'confirming 1 timeout',
      short: 'confirming 1',
      rounded: false,
    },
    {
      fields: { retrying: 2, mutants: 2, round: 3 },
      label: 'retrying 2 mutants',
      short: 'retrying 2',
      rounded: false,
    },
    {
      fields: {
        confirming: 1,
        survivors: 2,
        retrying: 1,
        mutants: 4,
        round: 3,
      },
      label:
        'testing 2 survivors with more test files, confirming 1 timeout, retrying 1 mutant',
      short: 'round 3: 4 mutants',
      rounded: true,
    },
    {
      fields: { confirming: 1, retrying: 1, mutants: 2, round: 2 },
      label: 'confirming 1 timeout, retrying 1 mutant',
      short: 'round 2: 2 mutants',
      rounded: true,
    },
  ])(
    'names the run $label, $short in short',
    ({ rounded, fields, label, short }) => {
      expect(describeRun(startRun(fields))).toStrictEqual({
        rounded,
        label,
        short,
      })
    },
  )
})
