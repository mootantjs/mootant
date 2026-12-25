import { writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { stripVTControlCharacters } from 'node:util'
import path from 'node:path'

import type { DryRunRequest } from '../../types/adapter/dry-run-request'
import type { DryRunResult } from '../../types/adapter/dry-run-result'
import type { DryTest } from '../../types/adapter/dry-test'
import type { BunHandle } from './types/bun-handle'
import type { BunCase } from './types/bun-case'

import { compareCodeUnits } from '../../core/compare-code-units'
import { getDisplayPath } from '../../core/run/get-display-path'
import { createBunInvocation } from './create-bun-invocation'
import { readJunitReport } from './read-junit-report'
import { failsReally } from '../shared/fails-really'
import { cleanTestName } from './clean-test-name'
import { joinNames } from './join-names'
import { askBun } from './ask-bun'

/**
 * Milliseconds that the whole run may take beyond what the test files took one
 * by one.
 */
const EXTRA_TIME = 60_000

/**
 * End of what Bun prints, when it counted errors outside tests.
 */
const ERRORS = /^ *\d+ fail\n *\d+ errors?$/mu

/**
 * Title of a failed suite hook in the report.
 */
const HOOK = '(unnamed)'

/**
 * Runs the project's whole suite once after a dry run without switched files,
 * the core's run of the test files that failed with them, when some file failed
 * there in a way the core counts as real (`failsReally`), since the run then
 * stops. A dry run that reported a hang is left alone, as the core stops on the
 * hang before it looks at failures, and so is a project with one test file,
 * whose whole run is that file alone. A file that failed passes in the whole
 * run when it passes all tests of its own run there and nothing else of it
 * fails (`passesThere`). When no file does, or the whole run tells nothing
 * (`runWholeSuite`), the result of the dry run stands as it is, and the core
 * stops with its failures.
 *
 * @param handle - Live session.
 * @param request - Request of the dry run.
 * @param result - What the dry run reported.
 * @throws {Error} When files that failed alone pass in the whole run, naming
 *   them, with what may be the cause and what to do about it.
 * @throws The reason of the context's signal once it aborted.
 */
export async function findWholeRunFiles(
  handle: BunHandle,
  request: DryRunRequest,
  result: DryRunResult,
): Promise<void> {
  if (
    request.instrumented ||
    result.hung.length > 0 ||
    handle.order.length === 1
  ) {
    return
  }
  let failed = result.files.filter(entry =>
    failsReally(entry, result.tests, handle.state.dry.get(entry.file)),
  )
  if (failed.length === 0) {
    return
  }
  let suites = await runWholeSuite(handle)
  if (suites === null) {
    return
  }
  let tests = new Map<string, DryTest[]>(failed.map(({ file }) => [file, []]))
  for (let test of result.tests) {
    tests.get(test.file)?.push(test)
  }
  let names = failed
    .filter(({ file }) => passesThere(tests.get(file)!, suites.get(file)!))
    .map(({ file }) => getDisplayPath(file, handle.context.root))
    .toSorted(compareCodeUnits)
  if (names.length === 0) {
    return
  }
  throw new Error(
    describeFiles(names, Math.min(handle.workers, result.files.length) > 1),
  )
}

/**
 * Runs all test files in one process of `bun test`, in Bun's own order and with
 * the isolation of the test command. It gets no unit, so mootant's preload does
 * nothing in it. It may take as long as all files took one by one, and a minute
 * more.
 *
 * @param handle - Live session.
 * @returns Cases of the report by test file, or null when the run did not come
 *   to its end, or when something failed there outside tests. Bun tells that
 *   with one file or with none: it loads a preload and what the files share
 *   once, runs the suite hooks of preloads with the first or the last file
 *   only, and leaves an error with several build errors out of the report. So
 *   any file may only seem to pass.
 * @throws The reason of the context's signal once it aborted.
 */
async function runWholeSuite(
  handle: BunHandle,
): Promise<Map<string, BunCase[]> | null> {
  let { isolation, runtime, context, groups, order, state, env } = handle
  let directory = path.dirname(runtime.unitConfig)
  let list = path.join(directory, 'whole-run.txt')
  let { report, args } = createBunInvocation(handle)
  writeFileSync(list, order.join('\n'))
  try {
    let { printed } = await askBun(
      { directory, context, groups, env },
      {
        args: [
          ...args,
          ...(isolation === null ? [] : [isolation]),
          `--files-from=${list}`,
        ],
        limit: [...state.dry.values()].reduce(
          (sum, { time }) => sum + time,
          EXTRA_TIME,
        ),
        out: path.join(directory, 'whole-run.jsonl'),
        bun: runtime.binary,
      },
    )
    /**
     * Bun gives every file of the list a suite, in the order of the list.
     */
    let suites = readJunitReport(
      existsSync(report) ? readFileSync(report, 'utf8') : '',
    )
    if (
      suites?.length !== order.length ||
      ERRORS.test(stripVTControlCharacters(printed)) ||
      suites
        .flat()
        .some(({ outcome, title }) => outcome === 'failed' && title === HOOK)
    ) {
      return null
    }
    return new Map(order.map((file, index) => [file, suites[index]!]))
  } finally {
    rmSync(report, { force: true })
  }
}

/**
 * Tells of the files that pass only together. The last sentence tells a file
 * that mootant's own preload breaks, which runs in every dry run and does
 * nothing in the whole run, from one that needs the others.
 *
 * @param names - Paths of the files, from the project root.
 * @param together - Whether test files ran at the same time in the dry run.
 * @returns The message.
 */
function describeFiles(names: readonly string[], together: boolean): string {
  let subject =
    names.length === 1 ?
      `${names[0]!} fails when mootant runs it alone, but passes`
    : `${joinNames(names)} fail when mootant runs each file alone, but pass`
  let clash =
    together ?
      ' It may also share a port, a path or a database with files that run at the same time: set --concurrency 1.'
    : ''
  return `${subject} in the project's whole run. Such a file may need another test file, for example one that sets globals or registers hooks: import what it needs, or load it with preload under [test] in bunfig.toml.${clash} If bun test ./${names[0]!} passes, what mootant adds to a test process breaks it.`
}

/**
 * Tells whether a test file that failed alone passes in the project's whole
 * run: nothing of it failed there, some test of it passed, and so did every
 * test of its own run, as often as there are tests of its name, but those that
 * skipped themselves alone, which ask nothing of the whole run.
 *
 * @param tests - Tests of its own run.
 * @param cases - Its cases in the report of the whole run.
 * @returns True when the file passes in the whole run.
 */
function passesThere(
  tests: readonly DryTest[],
  cases: readonly BunCase[],
): boolean {
  let passed = new Map<string, number>()
  for (let { outcome, name } of cases) {
    if (outcome === 'failed') {
      return false
    }
    if (outcome === 'passed') {
      passed.set(name, (passed.get(name) ?? 0) + 1)
    }
  }
  return (
    passed.size > 0 &&
    tests.every(test => {
      if (test.tries[0]!.skipped) {
        return true
      }
      let name = cleanTestName(test.name)
      let left = passed.get(name) ?? 0
      passed.set(name, left - 1)
      return left > 0
    })
  )
}
