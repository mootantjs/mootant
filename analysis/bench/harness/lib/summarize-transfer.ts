import { strict as assert } from 'node:assert'
import { readFileSync, writeFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import path from 'node:path'

/**
 * Validate that the cost per useful id uses exactly the replacements and
 * outcomes studied on the initial cold runs. Stryker's local test indices
 * may differ across runs. Its witnesses are checked by summarize-race.
 *
 * @param file - Original CLI JSON.
 * @param stryker - Whether this is the Stryker schema.
 * @returns Canonical per-id contents and the reporting-only fields.
 */
function readTrial(file: string, stryker: boolean) {
  let data = JSON.parse(readFileSync(file, 'utf8'))
  let records = new Map<string, Record<string, unknown>>()
  if (stryker) assert.deepEqual(Object.keys(data.files), ['src/index.ts'])
  for (let item of stryker ? data.files['src/index.ts'].mutants : data.mutants) {
    let { id, location, mutatorName, replacement, status } = item
    assert.ok(!records.has(id))
    records.set(id, stryker ? { id, location, mutatorName, replacement, status } : item)
  }
  return records
}

let [, , directory, original, usefulFile, output] = process.argv
assert.ok(directory && original && usefulFile && output)
let useful: { project: string, tool: string, ids: Record<string, string[]>, excluded: string[], useful: number }[] =
  JSON.parse(readFileSync(usefulFile, 'utf8'))
let rows = []
for (let tool of ['mootant', 'stryker']) {
  let stryker = tool === 'stryker'
  let key = stryker ? 'ms.s-cold.1.json' : 'ms.m-cold.1.json'
  let reference = readTrial(path.join(original, key), stryker)
  let known = useful.find(r => r.project === 'ms' && r.tool === tool)!
  let ids = Object.keys(known.ids).filter(id => !known.excluded.includes(id))
  assert.equal(known.useful, ids.length)
  for (let id of ids) assert.equal(reference.get(id)?.status, 'Survived')
  for (let mode of stryker ? ['stryker'] : ['base', 'ahead', 'combined']) {
    for (let round = 1; round <= 4; round++) {
      let prefix = path.join(directory, mode + '-' + round)
      let timing = JSON.parse(readFileSync(prefix + '.time', 'utf8'))
      assert.equal(timing.exit, 0)
      let trial = readTrial(prefix + '.json', stryker)
      assert.equal(reference.size, trial.size)
      let changed: Record<string, number> = {}
      let candidates = 0
      for (let [id, before] of reference) {
        let after = trial.get(id)!
        assert.ok(after)
        for (let field of new Set([...Object.keys(before), ...Object.keys(after)])) {
          if (!isDeepStrictEqual(before[field], after[field])) {
            assert.ok(!stryker && ['duration', 'recheck'].includes(field), mode + ':' + id + ':' + field)
            changed[field] = (changed[field] ?? 0) + 1
          }
        }
        if (after.status === 'Survived' || after.status === 'NoCoverage') candidates++
      }
      rows.push({
        tool, mode, round, baseline: key, changed, mutants: trial.size, candidates,
        useful: ids, ms: timing.ms, msPerMutant: timing.ms / trial.size,
        secondsPerCandidate: timing.ms / candidates / 1000,
        secondsPerUseful: timing.ms / ids.length / 1000,
      })
    }
  }
}
writeFileSync(output, JSON.stringify(rows, null, 2) + '\n')
