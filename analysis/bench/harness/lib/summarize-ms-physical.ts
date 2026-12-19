import { readFileSync, writeFileSync } from 'node:fs'
import { strict as assert } from 'node:assert'

interface Entry {
  killedBy: null | { name: string; line: number }
  killedIn: string | null
  mootant: string
  failed: string[] | null
  timedOut?: boolean
  variant: string
  signal: string | null
  oracle: string
  code: number
  replacement: string
  original: string
  mutator: string
  file: string
  line: number
  id: string
}

let [, , physical, reference, output] = process.argv
assert.ok(physical && reference && output, 'Pass physical.jsonl, a full report and the output filename.')
let rows = readFileSync(physical, 'utf8')
  .trim()
  .split('\n')
  .map((text): Entry => JSON.parse(text))
let actual = new Map(rows.map(entry => [entry.id, entry]))
let report = JSON.parse(readFileSync(reference, 'utf8'))
assert.equal(rows.length, actual.size)
assert.equal(rows.length, report.mutants.length)
let checked = []
for (let item of report.mutants) {
  let entry = actual.get(item.id)!
  assert.equal(entry.mootant, item.status)
  assert.equal(entry.mutator, item.mutator)
  assert.equal(entry.file, item.file)
  assert.equal(entry.line, item.line)
  assert.equal(entry.original, item.original)
  assert.equal(entry.replacement, item.replacement)
  assert.equal(entry.killedIn, item.killedIn)
  assert.equal(entry.killedBy?.name, item.killedBy?.name)
  assert.equal(entry.killedBy?.line, item.killedBy?.line)
  let { failed, oracle, signal, code, variant } = entry
  let names = failed ?? []
  let failures = new Set(names.map(name => name.split(' > ')[0]))
  let expected =
    item.status === 'Killed' ? 'killed'
    : item.status === 'Survived' || item.status === 'NoCoverage' ? 'survived'
    : null
  // Jest joins ancestors with spaces. The adapter uses ' > '.
  let name = item.killedBy?.name.replaceAll(' > ', ' ')
  let witness = item.killedIn + ' > ' + name
  let matches =
    expected !== null &&
    expected === oracle &&
    signal === null &&
    failed !== null &&
    !entry.timedOut &&
    (oracle === 'killed' ?
      code === 1 && failures.has(item.killedIn) && names.includes(witness)
    : code === 0 && names.length === 0)
  checked.push({
    id: item.id,
    file: item.file,
    line: item.line,
    mutator: item.mutator,
    original: item.original,
    replacement: item.replacement,
    status: item.status,
    killedIn: item.killedIn,
    killedBy: item.killedBy?.name,
    variant,
    code,
    oracle,
    failedCount: names.length,
    failedFiles: [...failures].sort(),
    matches,
    examples: matches ? undefined : names.slice(0, 5),
  })
}
let mismatches = checked.filter(item => !item.matches).map(item => item.id)
let record = {
  project: 'ms',
  runner: report.runner,
  version: report.runnerVersion,
  referenceTests: report.summary.totalTests,
  compared: checked.length,
  mismatches,
  checked,
}
writeFileSync(output, JSON.stringify(record, null, 2) + '\n')
