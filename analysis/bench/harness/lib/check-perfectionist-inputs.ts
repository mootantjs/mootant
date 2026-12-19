import { strict as assert } from 'node:assert'
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

let [, , runs, out] = process.argv
assert.ok(runs && out)
let source = readFileSync(path.join(out, 'original.ts'), 'utf8')
let observations = []
for (let series of ['m-cold', 'm-warm']) {
  for (let round of [1, 2, 3]) {
    let prefix = 'perfectionist.' + series + '.' + round
    let report = JSON.parse(readFileSync(path.join(runs, prefix + '.json'), 'utf8'))
    assert.equal(report.runner, 'vitest')
    let timing = JSON.parse(readFileSync(path.join(runs, prefix + '.time'), 'utf8'))
    for (let id of ['asv80s0983n3', 'chxfh94ynfsp']) {
      let mutant = report.mutants.find((entry: { id: string }) => entry.id === id)
      let { file, start, end, original, replacement, status, killedBy, message, cause, cached, duration } = mutant
      assert.equal(file, 'utils/compare/compare-by-custom-sort.ts')
      assert.equal(source.slice(start, end), original)
      let expected = source.slice(0, start) + replacement + source.slice(end)
      assert.equal(readFileSync(path.join(out, id + '.ts'), 'utf8'), expected)
      observations.push({
        prefix, startUtc: timing.start, endUtc: timing.end, version: report.runnerVersion,
        id, file, start, end, original, replacement, status, killedBy, message, cause, cached, duration,
      })
    }
  }
}
writeFileSync(path.join(out, 'mootant.json'), JSON.stringify(observations, null, 2) + '\n')
