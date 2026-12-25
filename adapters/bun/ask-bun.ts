import { writeFileSync, rmSync } from 'node:fs'

import type { BunSessionStart } from './types/bun-session-start'
import type { BunAnswer } from './types/bun-answer'

import { runTestProcess } from '../shared/run-test-process'

/**
 * Characters of the end of what the process prints that are kept.
 */
const KEPT_OUTPUT = 100_000

/**
 * Runs a process of Bun with no unit in the project root (`runTestProcess`),
 * such as a helper, which answers with records in an out file, and stops it
 * past its time limit.
 *
 * @param start - What the start of the session has so far.
 * @param question - Arguments, time limit in milliseconds, out file and further
 *   variables of the process.
 * @param question.env - Variables added to those of the test processes.
 * @param question.args - Arguments after the binary.
 * @param question.limit - Milliseconds it may take.
 * @param question.out - Absolute path of its out file, removed once read.
 * @param question.bun - Path of the binary.
 * @returns What the process left behind, with the end of what it printed.
 * @throws {Error} When the binary cannot start.
 * @throws The reason of the context's signal once it aborted.
 */
export async function askBun<Entry>(
  start: BunSessionStart,
  question: {
    env?: Record<string, string>
    args: string[]
    limit: number
    out: string
    bun: string
  },
): Promise<BunAnswer<Entry>> {
  let { context, groups, env } = start
  let { limit, args, out } = question
  context.signal?.throwIfAborted()
  writeFileSync(out, '')
  let printed = ''
  try {
    let outcome = await runTestProcess<Entry>({
      onOutput: text => {
        printed = (printed + text).slice(-KEPT_OUTPUT)
      },
      deadline: ({ spawned }) => spawned + limit,
      env: { ...env, ...question.env },
      node: question.bun,
      cwd: context.root,
      groups,
      args,
      out,
    })
    context.signal?.throwIfAborted()
    return { ...outcome, printed }
  } finally {
    rmSync(out, { force: true })
  }
}
