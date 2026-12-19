import { readFileSync, writeFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import { strict as assert } from 'node:assert'
import path from 'node:path'

interface Verdict {
  killedBy: { name: string; line: number | null } | null
  replacement: string
  killedIn: string | null
  cause: string | null
  status: string
  id: string
}

/**
 * Returns the file-specific verdict including the concrete replacement.
 *
 * @param report - Complete Mootant CLI report.
 * @returns All verdicts ordered by full id.
 */
function outcomes(report: { mutants: Verdict[] }) {
  return report.mutants.map(m => [
    m.id, m.replacement, m.status, m.killedIn, m.killedBy?.name ?? null,
    m.killedBy?.line ?? null, m.cause,
  ]).sort((a, b) => String(a[0]).localeCompare(String(b[0])))
}

let [, , directory, reference, output] = process.argv
assert.ok(directory && reference && output)
let base = outcomes(JSON.parse(readFileSync(reference, 'utf8')))
let trials = []
for (let variant of ['plain', 'direct', 'parallel', 'joint']) {
  for (let round of [1, 2, 3]) {
    let prefix = path.join(directory, variant + '-' + round)
    let timing = JSON.parse(readFileSync(prefix + '.partial', 'utf8'))
    let report = JSON.parse(readFileSync(prefix + '.out', 'utf8'))
    let { summary } = report
    assert.equal(timing.exit, 0)
    assert.equal(summary.totalCached, 0)
    assert.equal(report.runner, 'mocha')
    let results = outcomes(report)
    let changes = results.filter((row, index) => !isDeepStrictEqual(row, base[index]))
    trials.push({
      variant,
      round,
      timing,
      runner: report.runner,
      version: report.runnerVersion,
      summary,
      warnings: report.diagnostics.map((d: { code: string }) => d.code),
      same: results.length - changes.length,
      changes,
      missing: base.filter(row => !results.some(test => test[0] === row[0])),
    })
  }
}
let record = {
  comparison: 'against the first complete cold run of sprintf',
  trials: trials.sort((a, b) => a.timing.start.localeCompare(b.timing.start)),
  columns: ['id', 'replacement', 'status', 'file', 'name', 'line', 'cause'],
  base,
}
writeFileSync(output, JSON.stringify(record, null, 2) + '\n')
