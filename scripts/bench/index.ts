import { realpathSync, mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import os from 'node:os'

import type { ScenarioResult } from './types/scenario-result'
import type { Scenario } from './types/scenario'
import type { Side } from './types/side'

import expected from './expected.json' with { type: 'json' }
import { measureScenario } from './measure-scenario.ts'
import { prepareCheckout } from './prepare-checkout.ts'
import { formatResults } from './format-results.ts'
import { compareTimes } from './compare-times.ts'
import { measureRun } from './measure-run.ts'
import { SCENARIOS } from './scenarios.ts'

let [baseRevision, headRevision = 'HEAD'] = process.argv.slice(2)
if (!baseRevision) {
  throw new Error('Pass the commit to compare with: pnpm bench <base> [head].')
}
let commits = {
  base: resolveCommit(baseRevision),
  head: resolveCommit(headRevision),
}
let environment = describeEnvironment()

let directory = realpathSync(
  mkdtempSync(path.join(os.tmpdir(), 'mootant-bench-')),
)
let reports = path.join(directory, 'reports')
let checkouts: Record<Side, string> = {
  base: path.join(directory, 'base'),
  head: path.join(directory, 'head'),
}
mkdirSync(reports)
console.error(`Reports of the last runs: ${reports}`)

let results: ScenarioResult[]
try {
  console.error('Building both commits')
  let builds = await Promise.allSettled([
    prepareCheckout(checkouts.base, commits.base),
    prepareCheckout(checkouts.head, commits.head),
  ])
  for (let build of builds) {
    if (build.status === 'rejected') {
      throw build.reason
    }
  }
  results = SCENARIOS.map(scenario => runScenario(scenario))
} finally {
  for (let checkout of Object.values(checkouts)) {
    rmSync(checkout, { recursive: true, force: true })
  }
}
console.info(formatResults(results, commits, environment))

for (let { problem, pairs, name } of results) {
  if (problem !== null) {
    report('error', `${name} is not compared. ${problem}`)
    process.exitCode = 1
    continue
  }
  let { isSlower, delta, ratio } = compareTimes(
    pairs.map(pair => pair.base.ms),
    pairs.map(pair => pair.head.ms),
  )
  if (isSlower) {
    report(
      'warning',
      `${name} is slower: ${((ratio - 1) * 100).toFixed(1)}%, ${delta.toFixed(0)} ms. Run the bench again to rule out noise.`,
    )
  }
}

let unexpected = results
  .flatMap(result => result.differences)
  .filter(difference => !(expected as string[]).includes(difference))
if (unexpected.length > 0) {
  report(
    'error',
    `${unexpected.length} differences between the builds are not in scripts/bench/expected.json. Add them from the report if the change means them.`,
  )
  process.exitCode = 1
}

/**
 * Measures a scenario on both builds.
 *
 * @param scenario - Scenario to measure.
 * @returns Pairs and differences, each with the name of the scenario.
 */
function runScenario(scenario: Scenario): ScenarioResult {
  console.error(`Measuring ${scenario.name}`)
  let file = scenario.name.replaceAll(/\W+/gu, '-')
  let result = measureScenario(scenario, side =>
    measureRun(scenario, checkouts[side], `${reports}/${file}-${side}`),
  )
  let differences = result.differences.map(
    difference => `${scenario.name}: ${difference}`,
  )
  return { ...result, differences }
}

/**
 * Describes the machine. The load before the bench tells whether something else
 * was running.
 *
 * @returns One line of text.
 */
function describeEnvironment(): string {
  let date = new Date()
  let load = os.loadavg()[0]!.toFixed(1)
  let memory = Math.round(os.totalmem() / 1024 ** 3)
  return `Node ${process.version}, ${process.platform} ${process.arch}, ${os.cpus()[0]!.model} × ${os.availableParallelism()}, ${memory} GiB, load ${load}, ${date.toISOString()}`
}

/**
 * Prints a message to stderr. In GitHub Actions its first line is an annotation
 * of the run.
 *
 * @param level - Level of the message.
 * @param message - Text of the message.
 */
function report(level: 'warning' | 'error', message: string): void {
  let prefix = process.env['GITHUB_ACTIONS'] ? `::${level}::` : `${level}: `
  console.error(`${prefix}${message}`)
}

/**
 * Finds the hash of a commit, so that a branch that moves during the bench
 * changes nothing.
 *
 * @param revision - Hash, tag or branch.
 * @returns Full hash.
 */
function resolveCommit(revision: string): string {
  return execFileSync(
    'git',
    ['rev-parse', '--verify', `${revision}^{commit}`],
    { encoding: 'utf8' },
  ).trim()
}
