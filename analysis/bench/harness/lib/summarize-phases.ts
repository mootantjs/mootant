import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { strict as assert } from 'node:assert'
import path from 'node:path'

interface Unit {
  index: number
  id: string
  startupMs: number | null
  loadMs: number | null
  durationMs: number
  tries: number
  tryMs: number
  incomplete: string | null
  loadError: boolean
}

/**
 * Computes totals of the adapter's observations. A missing marker is not a
 * zero-length interval. Units can overlap, so this is not elapsed wall time.
 *
 * @param units - All isolated units reported in one CLI invocation.
 * @param field - Recorded measurement.
 * @returns Sum when every unit had the requested marker.
 */
function total(
  units: Unit[],
  field: 'startupMs' | 'loadMs' | 'durationMs' | 'tryMs' | 'tries',
) {
  let sum = 0
  for (let unit of units) {
    let value = unit[field]
    if (value === null) {
      return null
    }
    assert.ok(Number.isFinite(value))
    sum += value
  }
  return sum
}

let [, , records, destination] = process.argv
assert.ok(records && destination, 'Pass records and output directories.')
for (let project of ['ms', 'sprintf', 'path-to-regexp', 'fast-json-stringify']) {
  let trials = []
  let command
  let runner
  let version
  for (let run of [1, 2, 3]) {
    let base = path.join(records, project, String(run))
    let report = JSON.parse(readFileSync(base + '.json', 'utf8'))
    let timing = JSON.parse(readFileSync(base + '.time', 'utf8'))
    let check = JSON.parse(readFileSync(base + '.strict', 'utf8'))
    let rounds = readFileSync(base + '.jsonl', 'utf8')
      .trim()
      .split('\n')
      .map(line => {
        let data: { round: number; planned: number; units: Unit[] } =
          JSON.parse(line)
        data.units.sort((a, b) => a.index - b.index)
        assert.ok(data.units.every(unit => unit.index < data.planned))
        return data
      })
    let units = rounds.flatMap(round => round.units)
    let { summary } = report
    command ??= [timing.command, ...timing.args]
    runner ??= report.runner
    version ??= report.runnerVersion
    assert.equal(timing.exit, 0)
    assert.deepEqual([timing.command, ...timing.args], command)
    assert.equal(report.runner, runner)
    assert.equal(report.runnerVersion, version)
    assert.equal(rounds.length, summary.runs.isolated)
    assert.equal(summary.runs.dry, 1)
    assert.equal(summary.totalCached, null)
    assert.equal(check.summary.proto.mutants, 3)
    assert.equal(check.summary.compared, 'status, file, test, cause')
    trials.push({
      run,
      start: timing.start,
      end: timing.end,
      tests: summary.totalTests,
      same: check.summary.same,
      differences: check.differences,
      score: summary.score,
      warnings: summary.totalWarnings,
      errors: summary.totalErrors,
      totals: {
        planned: rounds.reduce((sum, round) => sum + round.planned, 0),
        units: units.length,
        zeroStart: units.filter(unit => unit.startupMs === 0).length,
        loadErrors: units.filter(unit => unit.loadError).length,
        tries: total(units, 'tries'),
        startupMs: total(units, 'startupMs'),
        loadMs: total(units, 'loadMs'),
        durationMs: total(units, 'durationMs'),
        tryMs: total(units, 'tryMs'),
      },
      rounds,
    })
  }
  mkdirSync(destination, { recursive: true })
  let output = {
    project,
    runner,
    version,
    command,
    comparison: 'against CPU sample by id, status, file, test, cause',
    trials,
  }
  writeFileSync(
    path.join(destination, 'isolated-' + project + '.json'),
    JSON.stringify(output, null, 2) + '\n',
  )
}
