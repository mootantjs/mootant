import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { span } from './span.ts'

interface Cell {
  counts: { Survived: number }
  differences: unknown[]
  timer: { exit: number; ms: number }
  project: string
  point: string
}

interface Witness {
  category: string
  mootant: string[]
  stryker: string[]
  key: string
}

let data = path.resolve(import.meta.dirname, '../../data')
let bench = path.join(data, 'bench')
let checked = path.join(data, 'competitors/empirical')
let timing: Cell[] = JSON.parse(readFileSync(path.join(bench, 'cells.json'), 'utf8'))
let ledger: Record<string, [string, string][]> = JSON.parse(
  readFileSync(path.join(bench, 'verdicts.json'), 'utf8'),
)
let examples: Record<string, { inputs: Witness[] }> = JSON.parse(
  readFileSync(path.join(checked, 'inputs.json'), 'utf8'),
)
let strict = JSON.parse(readFileSync(path.join(checked, 'strict.json'), 'utf8'))
let results = []
for (let project of ['ms', 'sprintf']) {
  let inputs = examples[project]!.inputs.filter(item => item.category !== 'excluded')
  let invalid = new Set<string>()
  for (let row of strict[project].rows) {
    if (row.status === 'CompileError') invalid.add(row.strykerId)
  }
  for (let tool of ['mootant', 'stryker'] as const) {
    let point = tool === 'mootant' ? 'm-cold' : 's-cold'
    let series = timing.filter(item => item.project === project && item.point === point)
    let rows = ledger[project + '.' + point]!.filter(row => row[1] === 'Survived')
    assert.equal(series.length, 3)
    for (let item of series) {
      assert.equal(item.timer.exit, 0)
      assert.equal(item.counts.Survived, rows.length)
      assert.deepEqual(item.differences, [])
    }
    let ordinary = JSON.parse(
      readFileSync(path.join(checked, tool + '-ordinary.json'), 'utf8'),
    )[project]
    let changed = JSON.parse(
      readFileSync(path.join(checked, tool + '-examples.json'), 'utf8'),
    )
    assert.deepEqual(ordinary.original.failed, [])
    assert.deepEqual(changed[project + '-original'], {})
    let distinct = new Map<string, string[]>()
    let survived = new Set<string>()
    let useful = new Set<string>()
    let witnesses = new Set<string>()
    for (let [label] of rows) {
      let id = label.slice(label.lastIndexOf(':') + 1)
      let key = project + '-' + tool + '-' + id
      let observation = ordinary[key]
      assert.equal(observation.count, ordinary.original.count)
      if (observation.failed.length !== 0) continue
      survived.add(id)
      let hits = []
      for (let input of inputs) {
        let tested = Object.hasOwn(changed[key], input.key)
        assert.equal(tested, input[tool].includes(id))
        if (tested) hits.push(input.key)
      }
      if (!hits.length) continue
      distinct.set(id, hits)
      if (tool === 'stryker' && invalid.has(id)) continue
      useful.add(id)
      for (let hit of hits) witnesses.add(hit)
    }
    let reported = new Set(inputs.flatMap(input => input[tool]))
    assert.deepEqual(new Set(distinct.keys()), reported)
    assert.equal(rows.length + 1, Object.keys(ordinary).length)
    results.push({
      project,
      tool,
      claimed: rows.length,
      verified: survived.size,
      distinguishable: distinct.size,
      useful: useful.size,
      inputs: witnesses.size,
      seconds: span(series.map(item => item.timer.ms / 1000)),
      secondsPerDistinguished: span(series.map(item => item.timer.ms / 1000 / distinct.size)),
      secondsPerUseful: span(series.map(item => item.timer.ms / 1000 / useful.size)),
      secondsPerInput: span(series.map(item => item.timer.ms / 1000 / witnesses.size)),
      ids: Object.fromEntries(distinct),
      excluded: [...distinct.keys()].filter(id => !useful.has(id)),
    })
  }
}
console.log(JSON.stringify(results, null, 2))
