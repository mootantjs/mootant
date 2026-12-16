import { describe, expect, it } from 'vitest'

import type { LiveToast } from '../../../../types/html/live-toast'
import type { LiveState } from '../../../../types/html/live-state'

import { describeLiveOutcome } from '../../../../cli/html/client/describe-live-outcome'

/**
 * Builds a state of the server of `mootant run --ui`.
 *
 * @param fields - Fields that differ from an idle server whose first run ended
 *   with its report.
 * @returns State as the `state` event of the server sends it.
 */
function createState(fields: Partial<LiveState>): LiveState {
  return {
    command: 'mootant run src',
    outcome: 'done',
    status: 'idle',
    elapsed: null,
    message: null,
    report: 1,
    run: 1,
    ...fields,
  }
}

describe('describeLiveOutcome', () => {
  it.each<{ fields: Partial<LiveState>; toast: LiveToast | null }>([
    {
      toast: { title: 'Done: mootant run src', kind: 'done', text: null },
      fields: {},
    },
    {
      toast: { title: 'Stopped: mootant run src', kind: 'stopped', text: null },
      fields: { outcome: 'stopped', run: 2 },
    },
    {
      fields: {
        command: 'mootant run src/a.ts',
        message: 'Cannot find Vitest.',
        outcome: 'failed',
      },
      toast: {
        title: 'Failed: mootant run src/a.ts',
        text: 'Cannot find Vitest.',
        kind: 'error',
      },
    },
    {
      toast: { title: 'Failed: ', kind: 'error', text: null },
      fields: { outcome: 'failed', command: null },
    },
    { fields: { status: 'running', outcome: 'failed', run: 2 }, toast: null },
    { fields: { status: 'stopping' }, toast: null },
    { fields: { outcome: null, report: 0, run: 0 }, toast: null },
  ])('words the end of the run of $fields', ({ fields, toast }) => {
    expect(describeLiveOutcome(createState(fields))).toStrictEqual(toast)
  })
})
