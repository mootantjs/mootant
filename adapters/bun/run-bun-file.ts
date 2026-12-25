import type { ChildProcess } from 'node:child_process'

import { readFileSync, existsSync, rmSync } from 'node:fs'

import type { ProcessWatch } from '../shared/types/process-watch'
import type { BunOutcome } from './types/bun-outcome'
import type { BunRecord } from './types/bun-record'
import type { BunHandle } from './types/bun-handle'
import type { BunUnit } from './types/bun-unit'

import { foldLateRecords } from '../shared/fold-late-records'
import { createBunInvocation } from './create-bun-invocation'
import { runTestFile } from '../shared/run-test-file'
import { startBunProcess } from './start-bun-process'
import { readJunitReport } from './read-junit-report'
import { readBunErrors } from './read-bun-errors'
import { REACHED_MARKER } from './reached-marker'

/**
 * Characters of the standard error of a process that are kept, from its
 * beginning. A mutant can make a test print gigabytes, and no string holds
 * them.
 */
const KEPT_ERRORS = 16_000_000

/**
 * Runs one test file in a test process of Bun (`runTestFile`) and reads the
 * report that Bun writes at its end and what it printed about failures. Bun
 * prints those to standard error, which shared code gives only mixed with
 * standard output, so the process is started here (`startBunProcess`) and
 * handed on like a spare one. Where a process gets its unit in a variable,
 * `runTestFile` has to start it, and both streams are read. The mark that the
 * process prints as the mutant is reached stays out of the output that the
 * context gets. When the test command has `--parallel`, the process takes the
 * lowest free number of the session until its end.
 *
 * @param handle - Live session.
 * @param input - What the process runs, its deadline and a spare process of the
 *   test file, if any.
 * @returns What the process left behind.
 * @throws The reason of the context's signal once it aborted.
 */
export async function runBunFile(
  handle: BunHandle,
  input: {
    deadline(watch: ProcessWatch<BunRecord>): number
    spare?: ChildProcess
    file: string
  } & Omit<
    BunUnit,
    'directory' | 'commonjs' | 'plugins' | 'restore' | 'root' | 'slot' | 'out'
  >,
): Promise<BunOutcome> {
  let { context, runtime, restore, slots, state } = handle
  let { spare, file } = input
  context.signal?.throwIfAborted()
  let printed = ''
  /**
   * Keeps what the process prints, up to the most characters.
   *
   * @param text - What arrived.
   */
  function keep(text: string): void {
    if (printed.length < KEPT_ERRORS) {
      printed += text
    }
  }
  let child = spare
  if (child === undefined && handle.pipe) {
    child = startBunProcess(handle, file)
  }
  child?.stderr?.setEncoding('utf8').on('data', keep)
  let { report, args } =
    child === undefined ?
      createBunInvocation(handle)
    : state.invocations.get(child)!
  let own: BunHandle = {
    ...handle,
    context: {
      ...context,
      onOutput: text => {
        if (child === undefined) {
          keep(text)
        }
        let shown = text.replace(`\n${REACHED_MARKER}\n`, '')
        if (shown !== '') {
          context.onOutput?.(shown, file)
        }
      },
    },
    args,
  }
  let slot = slots === null ? null : Math.min(...slots)
  slots?.delete(slot!)
  try {
    let outcome = await runTestFile<BunUnit, BunRecord>(own, {
      ...input,
      ...(child !== undefined && { spare: child }),
      plugins: runtime.preloads.length > 0,
      restore,
      slot,
    })
    let text = existsSync(report) ? readFileSync(report, 'utf8') : ''
    return {
      ...outcome,
      cases: readJunitReport(text)?.flat() ?? null,
      records: foldLateRecords(outcome.records),
      errors: readBunErrors(printed),
    }
  } finally {
    slots?.add(slot!)
    rmSync(report, { force: true })
  }
}
