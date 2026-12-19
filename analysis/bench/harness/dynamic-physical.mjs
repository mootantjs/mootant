/** Run each mutation with a missing killedBy against ordinary Mocha. */
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { strict as assert } from 'node:assert'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { tmpdir } from 'node:os'

let [, , rawProject, report, cache] = process.argv
let project = resolve(rawProject)
let { mutants, schemaVersion, listed } = JSON.parse(readFileSync(report))
let { entries } = JSON.parse(readFileSync(resolve(cache, 'run-v9.json')))
let { phase } = JSON.parse(readFileSync(resolve(cache, 'dry-v9.json')))
assert.equal(schemaVersion, 5)
assert.equal(listed, 'all')
let dry = new Set(phase.dry.tests.map(t => t.id))
let fixture = mkdtempSync(resolve(tmpdir(), 'sprintf-title-'))
let source = readFileSync(resolve(project, 'src/sprintf.js'), 'utf8')
let file = 'test/test_validation.js'
let samples = mutants.filter(m => !Object.hasOwn(m, 'killedBy'))
assert.equal(samples.length, 17)

function digest(parts) {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex')
}

try {
  for (let dir of ['src', 'test']) {
    cpSync(resolve(project, dir), resolve(fixture, dir), { recursive: true })
  }
  for (let m of [null, ...samples]) {
    if (m) {
      assert.equal(m.status, 'Killed')
      assert.equal(m.file, 'src/sprintf.js')
      assert.equal(m.killedIn, file)
      assert.equal(source.slice(m.start, m.end), m.original)
      assert.ok(['expression', 'block'].includes(m.kind))
      let text = m.kind === 'expression' ? '(' + m.replacement + ')' : '{' + m.replacement + '}'
      let edited = source.slice(0, m.start) + text + source.slice(m.end)
      writeFileSync(resolve(fixture, m.file), edited)
    }
    let result = spawnSync(process.execPath, [
      resolve(project, 'node_modules/mocha/bin/mocha.js'), '--reporter', 'json', 'test/*.js'
    ], { cwd: fixture, encoding: 'utf8', timeout: 15000 })
    if (result.signal || result.error || !result.stdout) throw result.error ?? Error(result.stderr)
    let { stats, tests } = JSON.parse(result.stdout)
    assert.equal(stats.tests, 28)
    if (!m) {
      assert.equal(result.status, 0)
      console.log(JSON.stringify({ id: 'original', code: result.status, passed: stats.passes }))
      continue
    }
    // All relevant titles belong to the one suite "sprintfjs" in the validation file.
    let slot = digest([m.id, file, '', 'isolated', '']).slice(0, 32)
    let target = entries[slot].test
    let counts = new Map()
    let matches = []
    for (let test of tests) {
      if (resolve(fixture, test.file) !== resolve(fixture, file)) continue
      let suite = test.fullTitle.slice(0, -test.title.length).trim()
      let name = suite + ' > ' + test.title
      let count = counts.get(name) ?? 0
      counts.set(name, count + 1)
      if (digest([file, name, count]).slice(0, 16) === target) {
        matches.push({ name, count, failed: Object.keys(test.err).length > 0 })
      }
    }
    console.log(JSON.stringify({
      id: m.id, code: result.status, file, target, dry: dry.has(target),
      passed: stats.passes, failed: stats.failures, matches
    }))
  }
} finally {
  rmSync(fixture, { recursive: true, force: true })
}
