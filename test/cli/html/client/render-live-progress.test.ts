import { describe, expect, it, vi } from 'vitest'

import type { TimeEstimator } from '../../../../cli/create-time-estimator'
import type { LiveProgress } from '../../../../types/html/live-progress'

import { renderLiveProgress } from '../../../../cli/html/client/render-live-progress'

/**
 * Builds the progress of a run.
 *
 * @param fields - Fields that differ from the first round of 569 mutants in 569
 *   units, started at a second and with no unit finished or mutant decided.
 * @returns Progress as the live page keeps it.
 */
function createProgress(fields: Partial<LiveProgress>): LiveProgress {
  return {
    label: 'testing 569 mutants',
    estimator: null,
    verdicts: null,
    started: 1000,
    total: 569,
    note: null,
    done: 0,
    ...fields,
  }
}

/**
 * Builds an estimate that tells the same time left whenever it is asked.
 *
 * @param left - Milliseconds left, or null while the estimate does not know.
 * @returns The estimate.
 */
function createEstimator(left: number | null): TimeEstimator {
  return {
    left: vi.fn<TimeEstimator['left']>(() => left),
    end: vi.fn<TimeEstimator['end']>(),
  }
}

describe('renderLiveProgress', () => {
  it('shows the phase, its runs, the counts, its time and the time left as the terminal does', () => {
    let estimator = createEstimator(70_000)
    let progress = createProgress({
      verdicts: { survived: 14, killed: 120, timeout: 0, error: 0 },
      done: 312,
      estimator,
    })

    expect(renderLiveProgress(progress, 42_000)).toBe(
      'testing 569 mutants · 312/569 test runs · killed 120 · <span class="hot">survived 14</span> · 41.0s · ~1m 10s left in round',
    )
    expect(estimator.left).toHaveBeenCalledExactlyOnceWith(42_000)
  })

  it('shows timeouts and errors once there are some, and no survivor plainly', () => {
    let progress = createProgress({
      verdicts: { survived: 0, timeout: 2, killed: 5, error: 1 },
      estimator: createEstimator(null),
      done: 9,
    })

    expect(renderLiveProgress(progress, 4000)).toBe(
      'testing 569 mutants · 9/569 test runs · killed 5 · survived 0 · timeout 2 · <span class="live-error">error 1</span> · 3.0s',
    )
  })

  it('shows only the runs of a phase before the first counts', () => {
    let progress = createProgress({ label: 'confirming 1 timeout', total: 2 })

    expect(renderLiveProgress(progress, 1500)).toBe(
      'confirming 1 timeout · 0/2 test runs · 0.5s',
    )
  })

  it('counts the test files of the dry run, whose units are unknown', () => {
    let progress = createProgress({ label: 'dry run', total: null, done: 1 })

    expect(renderLiveProgress(progress, 3000)).toBe(
      'dry run · 1 test file · 2.0s',
    )
    progress.done = 3

    expect(renderLiveProgress(progress, 3000)).toBe(
      'dry run · 3 test files · 2.0s',
    )
  })

  it('shows only the phase and its time before the first unit of the dry run', () => {
    let progress = createProgress({ label: 'preparing 6 mutants', total: null })

    expect(renderLiveProgress(progress, 1000)).toBe(
      'preparing 6 mutants · 0.0s',
    )
  })

  it('shows only the phase and its time while the types of survivors are checked', () => {
    let progress = createProgress({
      verdicts: { survived: 2, killed: 120, timeout: 0, error: 0 },
      label: 'checking types of 2 survivors',
      total: null,
    })

    expect(renderLiveProgress(progress, 2200)).toBe(
      'checking types of 2 survivors · 1.2s',
    )
  })

  it('escapes the name of the phase', () => {
    let progress = createProgress({ label: '<b>"a" & b</b>', total: null })

    expect(renderLiveProgress(progress, 1000)).toBe(
      '&lt;b&gt;&quot;a&quot; &amp; b&lt;/b&gt; · 0.0s',
    )
  })
})
