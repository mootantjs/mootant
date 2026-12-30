import { readFileSync, closeSync, openSync, rmSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import path from 'node:path'

import type { Scenario } from './types/scenario'
import type { Sample } from './types/sample'

import { readReport } from './read-report.ts'

/**
 * Milliseconds after which a run counts as hung.
 */
const TIME_LIMIT = 300_000

/**
 * Runs a scenario once and measures the whole process. Its output goes to
 * files, so reading it takes no time from the run.
 *
 * @param scenario - Scenario to run.
 * @param checkout - Built checkout of mootant with the projects.
 * @param output - Path for the output without an extension: `.json` gets the
 *   report, `.log` the rest.
 * @returns Measurements and the report.
 * @throws {Error} When mootant fails, hangs or prints a broken report.
 */
export function measureRun(
  scenario: Scenario,
  checkout: string,
  output: string,
): Sample {
  let project = path.join(checkout, scenario.project)
  if (scenario.cache === 'empty') {
    rmSync(path.join(project, 'node_modules/.cache'), {
      recursive: true,
      force: true,
    })
  }

  let report = openSync(`${output}.json`, 'w')
  let log = openSync(`${output}.log`, 'w')
  let start = performance.now()
  let run = spawnSync(
    process.execPath,
    [path.join(checkout, 'bin/bench.js'), ...scenario.command],
    {
      stdio: ['ignore', report, log, 'pipe'],
      timeout: TIME_LIMIT,
      encoding: 'utf8',
      cwd: project,
    },
  )
  let ms = performance.now() - start
  closeSync(report)
  closeSync(log)

  if (run.status !== 0) {
    throw new Error(
      `mootant ended with ${run.signal ?? run.status}.\n${readFileSync(`${output}.log`, 'utf8')}`,
    )
  }
  let text = readFileSync(`${output}.json`, 'utf8')
  return {
    ...readReport(text),
    stdout: Buffer.byteLength(text),
    memory: Number(run.output[3]),
    ms,
  }
}
