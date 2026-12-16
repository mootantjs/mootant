import { describe, expect, it } from 'vitest'

import type { LiveState } from '../../../../types/html/live-state'

import { describeLiveState } from '../../../../cli/html/client/describe-live-state'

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

describe('describeLiveState', () => {
  it.each<{ fields: Partial<LiveState>; stalled?: boolean; text: string }>([
    {
      fields: { command: 'mootant run src/a.ts', status: 'running' },
      text: 'Running mootant run src/a.ts',
    },
    {
      fields: { status: 'running', outcome: null },
      text: 'Running mootant run src',
      stalled: true,
    },
    {
      text: 'Still stopping mootant run src. If it does not end, press Ctrl+C in the terminal to end Mootant.',
      fields: { status: 'stopping', outcome: null },
      stalled: true,
    },
    {
      fields: { status: 'running', outcome: 'failed', run: 2 },
      text: 'Running mootant run src',
    },
    {
      fields: { status: 'stopping', outcome: null, report: 0 },
      text: 'Stopping mootant run src',
    },
    {
      fields: { message: 'Cannot find Vitest.', outcome: 'failed' },
      text: '',
    },
    {
      fields: { outcome: 'stopped', run: 2 },
      text: '',
    },
    {
      fields: {},
      text: '',
    },
    {
      text: 'Nothing has run yet: run the command from the header, or a folder or a file from the list.',
      fields: { command: null, outcome: null, report: 0, run: 0 },
    },
  ])('words the state as "$text"', ({ stalled = false, fields, text }) => {
    expect(describeLiveState(createState(fields), stalled)).toBe(text)
  })
})
