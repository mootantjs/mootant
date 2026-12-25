import type { ChildProcess } from 'node:child_process'

import type { BunHandle } from './types/bun-handle'

import { startTestProcess } from '../shared/start-test-process'
import { createBunInvocation } from './create-bun-invocation'

/**
 * Starts a test process of Bun for a test file (`startTestProcess`), which
 * waits for its unit on file descriptor 3, and keeps what it was started with
 * in the session, so that the report is found once it ended.
 *
 * @param handle - Live session.
 * @param file - Absolute path of the test file.
 * @returns The process, which may still be starting.
 */
export function startBunProcess(handle: BunHandle, file: string): ChildProcess {
  let { context, groups, state, node, env } = handle
  let invocation = createBunInvocation(handle)
  let child = startTestProcess({
    env: { ...env, MOOTANT_UNIT_FD: '3' },
    args: [...invocation.args, file],
    cwd: context.root,
    output: 'pipe',
    pipe: true,
    groups,
    node,
  })
  state.invocations.set(child, invocation)
  return child
}
