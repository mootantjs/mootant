import { strict as assert } from 'node:assert'
import { isDeepStrictEqual } from 'node:util'
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

interface Test {
  ancestorTitles: string[]
  title: string
  status: string
  failureMessages: string[]
  duration: number
}

/**
 * Keep a record of an independent Vitest invocation. Missing, incomplete
 * and invalid reports abort summarization. Never count them as timeouts.
 *
 * @param directory - One fresh Vitest process's files.
 * @returns File and target counts, states, failures and times.
 */
function readTrial(directory: string) {
  let report = JSON.parse(readFileSync(path.join(directory, 'vitest.json'), 'utf8'))
  let timing = JSON.parse(readFileSync(path.join(directory, 'time.json'), 'utf8'))
  assert.equal(timing.signal, null)
  assert.ok([0, 1].includes(timing.status))
  assert.equal(report.testResults.length, 1)
  let tests: Test[] = report.testResults[0].assertionResults
  let target = tests.filter(t =>
    t.title === 'sorts imports by specifier names when sortBy is "specifier"' &&
    t.ancestorTitles.includes('custom'),
  )
  assert.equal(target.length, 1)
  let names = tests.map(t => [...t.ancestorTitles, t.title].join(' > '))
  let failures = tests.flatMap((t, index) =>
    t.status === 'failed' ? [{
      name: names[index],
      messages: t.failureMessages.map(message => message.split('\n')[0]),
    }] : [],
  )
  assert.equal(report.numTotalTests, tests.length)
  assert.equal(report.numFailedTests, failures.length)
  assert.equal(report.numPassedTests + report.numFailedTests, tests.length)
  assert.equal(timing.status, Number(failures.length > 0))
  assert.equal(report.success, timing.status === 0)
  return {
    names,
    result: {
      timing,
      total: tests.length,
      passed: report.numPassedTests,
      failures,
      target: target[0].status,
      durationMs: target[0].duration,
    },
  }
}

let [, , out, destination, reports] = process.argv
assert.ok(out && destination && reports)
let variants = ['original', 'asv80s0983n3', 'chxfh94ynfsp']
let mootant = JSON.parse(readFileSync(path.join(out, 'mootant.json'), 'utf8'))
let summaries = []
for (let series of ['m-cold', 'm-warm']) {
  for (let round of [1, 2, 3]) {
    let prefix = 'perfectionist.' + series + '.' + round
    let { summary } = JSON.parse(readFileSync(path.join(reports, prefix + '.json'), 'utf8'))
    let { totalKilled, totalTimeout, totalSurvived, totalNoCoverage, totalCompileError,
      totalTests, totalCached, totalMutants, score, runs, duration } = summary
    summaries.push({
      prefix, totalKilled, totalTimeout, totalSurvived, totalNoCoverage, totalCompileError,
      totalTests, totalCached, totalMutants, score, runs, duration,
      ...(series === 'm-warm' && {
        progress: readFileSync(path.join(reports, prefix + '.err'), 'utf8').trim().split('\n')
          .filter(line => /testing|confirming|cached|dry run/u.test(line)),
      }),
    })
  }
}
let reference = readTrial(path.join(out, 'default.1.original'))
let runs = []
let probes = []
let comparator = JSON.parse(
  readFileSync(path.join(out, 'probe.1.original/comparisons.json'), 'utf8'),
)
for (let variant of variants) {
  for (let series of ['default', 'extended']) {
    for (let round of [1, 2, 3]) {
      let { result, names } = readTrial(path.join(out, [series, round, variant].join('.')))
      assert.deepEqual(names, reference.names)
      runs.push({ variant, series, round, ...result })
    }
  }
  let directory = path.join(out, 'probe.1.' + variant)
  let { names, result } = readTrial(directory)
  assert.deepEqual(names, reference.names)
  let data = JSON.parse(readFileSync(path.join(directory, 'comparisons.json'), 'utf8'))
  let { calls, builds, characters, codeUnits, beforeCalls, beforeBuilds } = data
  let same = isDeepStrictEqual(calls, comparator.calls)
  probes.push({
    variant, start: result.timing.start, end: result.timing.end,
    total: result.total, passed: result.passed, failures: result.failures,
    codeUnits, characters, beforeCalls, beforeBuilds, builds, count: calls.length,
    same, differences: same ? undefined : calls,
  })
}
let record = {
  summaries,
  mootant,
  runs: runs.toSorted((a, b) => a.timing.start.localeCompare(b.timing.start)),
  probes,
  columns: ['a', 'b', 'result'],
  calls: comparator.calls,
}
writeFileSync(destination, JSON.stringify(record, null, 2) + '\n')
