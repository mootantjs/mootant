import path from 'node:path'

import type { BunInvocation } from './types/bun-invocation'
import type { BunHandle } from './types/bun-handle'

/**
 * Makes what one more test process is started with: the arguments of the
 * session, and a report of its own.
 *
 * @param handle - Live session.
 * @returns The arguments and the report they name, in the folder `report`
 *   beside the configs of the session.
 */
export function createBunInvocation(
  handle: Pick<BunHandle, 'runtime' | 'state' | 'args'>,
): BunInvocation {
  let { runtime, state, args } = handle
  state.reports += 1
  let report = path.join(
    path.dirname(runtime.unitConfig),
    'report',
    `${state.reports}.xml`,
  )
  return {
    args: [...args, '--reporter=junit', `--reporter-outfile=${report}`],
    report,
  }
}
