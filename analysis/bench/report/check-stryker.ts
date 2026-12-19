import { readFileSync } from 'node:fs'
import { deepStrictEqual, strictEqual } from 'node:assert'
import { join } from 'node:path'

interface Result {
  status: string
  files: string[]
  changed: string
}

let [, , root] = process.argv
let rows = []
for (let project of ['cheerio', 'path-to-regexp', 'fast-json-stringify', 'perfectionist', 'ms', 'sprintf']) {
  let reference = new Map<string, Result>()
  for (let run of [1, 2, 3]) {
    let stem = join(root!, project + '.s-cold.' + run)
    let report = JSON.parse(readFileSync(stem + '.json', 'utf8'))
    let log = readFileSync(stem + '.out', 'utf8')
    let initial = /Initial test run succeeded\. Ran (\d+) tests/u.exec(log)
    strictEqual(report.config.coverageAnalysis, 'perTest')
    strictEqual(report.config.concurrency, 3)
    strictEqual(report.config.incremental, false)
    let tests = new Map<string, string>()
    for (let file of Object.keys(report.testFiles)) {
      for (let test of report.testFiles[file].tests) {
        if (tests.has(test.id)) {
          strictEqual(tests.get(test.id), file)
        }
        tests.set(test.id, file)
      }
    }
    let current = new Set<string>()
    let differentStatus = []
    let differentFiles = []
    let unresolved = 0
    for (let file of Object.keys(report.files)) {
      for (let mutant of report.files[file].mutants) {
        let id = file + ':' + mutant.id
        strictEqual(current.has(id), false)
        current.add(id)
        let files = new Set<string>()
        for (let test of mutant.killedBy ?? []) {
          if (tests.has(test)) {
            files.add(tests.get(test)!)
          } else {
            unresolved++
          }
        }
        let { status, location, replacement, mutatorName } = mutant
        let changed = JSON.stringify([location, replacement, mutatorName])
        let result = { status, files: [...files].sort(), changed }
        if (run === 1) {
          reference.set(id, result)
          continue
        }
        let before = reference.get(id)!
        strictEqual(before.changed, changed)
        if (before.status !== status) {
          differentStatus.push(id)
        } else if (status === 'Killed' && JSON.stringify(before.files) !== JSON.stringify(result.files)) {
          differentFiles.push({ id, before: before.files, after: result.files })
        }
      }
    }
    deepStrictEqual(current, new Set(reference.keys()))
    rows.push({
      project, run, initial: Number(initial![1]), testFiles: Object.keys(report.testFiles).length,
      reportedTestIds: tests.size, unresolved, mutants: current.size, differentStatus, differentFiles,
    })
  }
}
console.log(JSON.stringify(rows, null, 2))
