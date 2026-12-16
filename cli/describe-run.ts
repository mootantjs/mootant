import type { RunEvent } from '../types/run/run-event'

import { pluralize } from '../core/text/pluralize'

/**
 * Names a run of the test runner for people, with a shorter name for a narrow
 * terminal.
 *
 * @param event - Start of the run.
 * @returns Name of the phase and its short form.
 */
export function describeRun(event: Extract<RunEvent, { kind: 'run-start' }>): {
  rounded: boolean
  label: string
  short: string
} {
  let mutants = pluralize(event.mutants, 'mutant')
  let survivors = pluralize(event.mutants, 'survivor')
  switch (event.run) {
    case 'confirmation':
      return {
        label: `confirming ${pluralize(event.mutants, 'timeout')}`,
        short: `confirming ${event.mutants}`,
        rounded: false,
      }
    case 'isolated':
      return event.round === 1 ?
          { label: `testing ${mutants}`, short: mutants, rounded: false }
        : describeRound(event)
    case 'recovery':
      return {
        label: `recovering ${mutants} of lost batch tries`,
        short: `recovering ${mutants}`,
        rounded: false,
      }
    case 'batch':
      return event.round === 1 ?
          {
            label: `batch testing ${mutants}`,
            short: `batch ${mutants}`,
            rounded: false,
          }
        : {
            label: `batch testing ${survivors} with more tests`,
            short: `batch round ${event.round}: ${survivors}`,
            rounded: true,
          }
  }
}

/**
 * Names an isolated round after the first by what it holds: survivors that run
 * with more test files, timeouts it confirms and mutants it runs again after a
 * lost result, an inconclusive unit, a crash or a kill.
 *
 * @param event - Start of the round.
 * @returns Name of the phase and its short form.
 */
function describeRound(event: Extract<RunEvent, { kind: 'run-start' }>): {
  rounded: boolean
  label: string
  short: string
} {
  let { confirming, survivors, retrying, mutants, round } = event
  if (survivors === 0 && retrying === 0) {
    return {
      label: `confirming ${pluralize(confirming, 'timeout')}`,
      short: `confirming ${confirming}`,
      rounded: false,
    }
  }
  if (survivors === 0 && confirming === 0) {
    return {
      label: `retrying ${pluralize(retrying, 'mutant')}`,
      short: `retrying ${retrying}`,
      rounded: false,
    }
  }
  let parts = [
    survivors > 0 &&
      `testing ${pluralize(survivors, 'survivor')} with more test files`,
    confirming > 0 && `confirming ${pluralize(confirming, 'timeout')}`,
    retrying > 0 && `retrying ${pluralize(retrying, 'mutant')}`,
  ].filter(part => part !== false)
  return {
    short:
      confirming + retrying === 0 ?
        `round ${round}: ${pluralize(survivors, 'survivor')}`
      : `round ${round}: ${pluralize(mutants, 'mutant')}`,
    label: parts.join(', '),
    rounded: true,
  }
}
