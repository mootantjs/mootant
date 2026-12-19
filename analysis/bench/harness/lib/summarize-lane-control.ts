import { readFileSync, writeFileSync } from 'node:fs'
import { strict as assert } from 'node:assert'
import path from 'node:path'

let [, , directory, output] = process.argv
assert.ok(directory && output)
let rows = []
for (let kind of ['kill', 'mask']) {
  let root = path.join(directory, kind)
  let physical = readFileSync(path.join(root, 'oracle.jsonl'), 'utf8')
    .trim().split('\n').map(line => JSON.parse(line))
  assert.equal(physical.length, 4)
  for (let mode of ['warm', 'cached', 'alone', 'fresh']) {
    let report = JSON.parse(readFileSync(path.join(root, mode + '.json'), 'utf8'))
    let observations = []
    for (let item of report.mutants) {
      let control = physical.find(row => row.id === item.id)
      assert.ok(control)
      assert.equal(control.signal, null)
      assert.equal(control.timedOut, false)
      observations.push({
        id: item.id, replacement: item.replacement, status: item.status,
        cached: item.cached, killedIn: item.killedIn, killedBy: item.killedBy,
        witness: control.failed, code: control.code, physical: control.oracle,
        same: item.status.toLowerCase() === control.oracle,
      })
    }
    rows.push({
      kind,
      mode,
      parallel: report.parallelUnits === true,
      version: report.runnerVersion,
      score: report.summary.score,
      cached: report.summary.totalCached,
      observations,
    })
  }
}
writeFileSync(output, JSON.stringify(rows, null, 2) + '\n')
