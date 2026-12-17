import type { LiveProgress } from '../../../types/html/live-progress'
import type { RunEvent } from '../../../types/run/run-event'

import { createTimeEstimator } from '../../create-time-estimator'
import { pluralize } from '../../../core/text/pluralize'
import { describeRun } from '../../describe-run'

/**
 * Takes the next event of a run into its progress, as the terminal does: the
 * phase it names, the units finished in it, the counts of decided mutants, the
 * time left in a run of the test runner (`createTimeEstimator`) and the last
 * note. What the tests write never reaches the page.
 *
 * @param progress - Progress of the run so far, changed in place.
 * @param event - What the run reported, such as the end of a unit.
 * @param time - When the event came, in milliseconds of `performance.now()` of
 *   the page.
 */
export function applyRunEvent(
  progress: LiveProgress,
  event: RunEvent,
  time: number,
): void {
  switch (event.kind) {
    case 'typecheck-start':
      Object.assign(progress, {
        label: `checking types of ${pluralize(event.mutants, 'survivor')}`,
        estimator: null,
        started: time,
        total: null,
        done: 0,
      })
      break
    case 'dry-failed':
    case 'output':
      break
    case 'run-start':
      Object.assign(progress, {
        estimator: createTimeEstimator(event, time),
        label: describeRun(event).label,
        total: event.units,
        started: time,
        done: 0,
      })
      break
    case 'dry-start':
    case 'dry-end':
      Object.assign(progress, {
        label: event.kind === 'dry-start' ? 'dry run' : 'planning',
        estimator: null,
        started: time,
        total: null,
        done: 0,
      })
      break
    case 'dry-again':
    case 'note':
      progress.note = event.message
      break
    case 'verdicts': {
      let { survived, timeout, killed, error } = event
      progress.verdicts = { survived, timeout, killed, error }
      break
    }
    case 'unit-end':
      progress.done += 1
      progress.estimator?.end(event, time)
      break
    case 'mutants':
      progress.label = `preparing ${pluralize(event.total, 'mutant')}`
      break
  }
}
