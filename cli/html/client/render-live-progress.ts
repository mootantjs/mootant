import type { LiveProgress } from '../../../types/html/live-progress'

import { formatTimeLeft } from '../../report/format-time-left'
import { formatDuration } from '../../report/format-duration'
import { pluralize } from '../../../core/text/pluralize'
import { escapeHtml } from './escape-html'

/**
 * Renders the progress of a run as the terminal shows it on its line, such as
 * `testing 569 mutants · 312/569 test runs · killed 120 · survived 14 · 41.0s ·
 * ~1m 10s left in round`: the phase, the units it finished out of its plan, the
 * mutants decided so far, with timeouts and errors once there are some, the
 * time of the phase and the time left in it.
 *
 * @param progress - Progress of the run.
 * @param now - Current time, in milliseconds of `performance.now()`.
 * @returns HTML of the line.
 */
export function renderLiveProgress(
  progress: LiveProgress,
  now: number,
): string {
  let parts = [escapeHtml(progress.label)]
  if (progress.total !== null) {
    parts.push(`${progress.done}/${progress.total} test runs`)
    if (progress.verdicts) {
      let { survived, timeout, killed, error } = progress.verdicts
      parts.push(
        `killed ${killed}`,
        survived > 0 ?
          `<span class="hot">survived ${survived}</span>`
        : 'survived 0',
      )
      if (timeout > 0) {
        parts.push(`timeout ${timeout}`)
      }
      if (error > 0) {
        parts.push(`<span class="live-error">error ${error}</span>`)
      }
    }
  } else if (progress.done > 0) {
    parts.push(pluralize(progress.done, 'test file'))
  }
  parts.push(formatDuration(now - progress.started))
  let left = progress.estimator?.left(now) ?? null
  if (left !== null) {
    parts.push(`${formatTimeLeft(left)} left in round`)
  }
  return parts.join(' · ')
}
