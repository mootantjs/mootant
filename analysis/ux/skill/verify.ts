import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'

let [, , path, variant] = process.argv
let report = JSON.parse(readFileSync(path, 'utf8'))
assert.equal(report.mutants.length, 3)
for (let mutant of report.mutants) {
  let { id, file, start, end, original, replacement, status } = mutant
  let source = readFileSync(file, 'utf8')
  assert.equal(source.slice(start, end), original)
  let result
  try {
    writeFileSync(file, source.slice(0, start) + replacement + source.slice(end))
    result = spawnSync('npm', ['test'], { encoding: 'utf8', timeout: 30000 })
  } finally {
    writeFileSync(file, source)
  }
  let expected = variant === 'base' || id === 'je78qrs7ejj9' ? 'Survived' : 'Killed'
  assert.equal(status, expected)
  assert.equal(result.status, expected === 'Killed' ? 1 : 0)
  if (result.status) {
    assert.match(result.stdout + result.stderr, /AssertionError|not ok|SyntaxError/)
  }
  console.log(JSON.stringify({ variant, file, id, status, physicalExit: result.status }))
}
