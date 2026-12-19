import { readFileSync, writeFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import { strict as assert } from 'node:assert'
import path from 'node:path'

interface Witness {
  file: string | null
  name: string
  line: number | null
}

interface TestFile {
  tests: {
    id: string
    name: string
    location?: { start: { line: number } }
  }[]
}

interface Subject {
  file: string
  id: string
  mutator: string
  replacement: string
  location: object
  status: string
  killedBy: Witness[]
}

/**
 * Compare Stryker to its own first run by file and id. Normalize each local
 * test id to a location since the order of loaded test files can vary.
 *
 * @param prefix - Path to the trial, without the extension.
 * @returns Settings, external timing and outcomes without stack traces.
 */
function competitor(prefix: string) {
  let report = JSON.parse(readFileSync(prefix + '.json', 'utf8'))
  let timing = JSON.parse(readFileSync(prefix + '.time', 'utf8'))
  let { config, framework } = report
  assert.equal(timing.exit, 0)
  assert.equal(config.coverageAnalysis, 'perTest')
  assert.equal(config.incremental, false)
  assert.equal(config.concurrency, 3)
  let tests = new Map<string, Witness>()
  for (let [file, data] of Object.entries(report.testFiles as Record<string, TestFile>)) {
    for (let test of data.tests) {
      tests.set(test.id, {
        file, name: test.name, line: test.location?.start.line ?? null,
      })
    }
  }
  let statuses: Record<string, number> = {}
  let mutations = new Map<string, Subject>()
  for (let file of Object.keys(report.files)) {
    for (let item of report.files[file].mutants) {
      let { id, status, mutatorName, replacement, location } = item
      let killedBy: Witness[] = (item.killedBy ?? []).map((test: string) => {
        // A generated Mocha title may occur literally instead of a test id.
        return tests.get(test) ?? { name: test, file: null, line: null }
      })
      statuses[status] = (statuses[status] ?? 0) + 1
      let key = file + ':' + id
      assert.ok(!mutations.has(key))
      mutations.set(key, { file, id, status, location, replacement, mutator: mutatorName, killedBy })
    }
  }
  return {
    mutations,
    trial: {
      timing,
      statuses,
      name: framework.name,
      version: framework.version,
      files: config.mutate,
      coverageAnalysis: config.coverageAnalysis,
      concurrency: config.concurrency,
      incremental: config.incremental,
      tests: tests.size,
      total: mutations.size,
    },
  }
}

let [, , directory, output] = process.argv
assert.ok(directory && output)
let first = competitor(path.join(directory, 'stryker-1'))
let trials = []
let transfer = path.basename(directory) === 'transfer-results'
for (let round of transfer ? [1, 2, 3, 4] : [1, 2, 3]) {
  let { mutations, trial } = competitor(path.join(directory, 'stryker-' + round))
  let changed = []
  let changedKills = []
  for (let id of new Set([...first.mutations.keys(), ...mutations.keys()])) {
    let before = first.mutations.get(id)
    let after = mutations.get(id)
    if (!before || !after || !isDeepStrictEqual({ ...before, killedBy: [] }, { ...after, killedBy: [] })) {
      changed.push({ id, after })
    } else if (!isDeepStrictEqual(before.killedBy, after.killedBy)) {
      changedKills.push({ id, after: after.killedBy })
    }
  }
  trials.push({ round, ...trial, changed, changedKills })
}
let sorted = trials.map(t => t.timing.ms).sort((a, b) => a - b)
let minMs = sorted[0]
let maxMs = sorted.at(-1)
let medianMs = transfer ? (sorted[1] + sorted[2]) / 2 : sorted[1]
writeFileSync(output, JSON.stringify({
  comparison: 'Stryker versus first Stryker run. Changed test witnesses are separate.',
  minMs, medianMs, maxMs, trials, first: [...first.mutations.values()],
}, null, 2) + '\n')
