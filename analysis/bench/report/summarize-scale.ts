import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'

import { span } from './span.ts'

let [, , directory, output] = process.argv
let samples = []
for (let size of [100, 1000, 5000]) {
  for (let point of ['small', 'help', 'list', 'cold', 'warm']) {
    if (size !== 100 && ['small', 'help'].includes(point)) {
      continue
    }
    let run = ['cold', 'warm'].includes(point)
    let reference
    for (let variant of ['scale', run ? 'hash' : 'lazy']) {
      let group = []
      for (let i = 1; i <= 3; i++) {
        let name = join(directory!, [size, variant, point, i].join('-'))
        let log = readFileSync(name + '.err', 'utf8')
        let timer = JSON.parse(readFileSync(name + '.partial', 'utf8'))
        assert.equal(timer.exit, 0)
        let peak = Number(log.match(/peakKiB=(\d+)\s*$/u)?.[1])
        assert.ok(peak > 0)
        let content = readFileSync(name + '.out', 'utf8')
        let report = point === 'help' ? null : JSON.parse(content)
        let actual = run ? JSON.stringify(report.mutants.map((row: Record<string, unknown>) => [row.id, row.status, row.killedIn, row.cause, row.killedBy])) : content
        reference ??= actual
        assert.equal(actual === reference, true, name)
        let cache
        if (run) {
          assert.equal(report.summary.score, 33.33)
          assert.equal(report.summary.totalCached ?? 0, point === 'cold' ? 0 : 3)
          cache = Number(readFileSync(join(directory!, [size, variant, i].join('-') + '.bytes'), 'utf8').split('\t')[0])
        }
        let data = {
          size, variant, point, i, start: timer.start, end: timer.end, ms: timer.ms,
          peak, bytes: statSync(name + '.out').size, cache,
          mutants: report?.summary.totalMutants, cached: report?.summary.totalCached,
          durations: report?.summary.duration, runs: report?.summary.runs,
        }
        samples.push(data)
        group.push(data)
      }
      console.log('| ' + [size, point, variant, group[0]?.mutants ?? '—',
        span(group.map(row => row.ms), 1), span(group.map(row => row.peak / 1024), 1),
        span(group.map(row => row.bytes), 0), span(group.map(row => row.cache!), 0)].join(' | ') + ' |')
    }
  }
}
writeFileSync(output!, JSON.stringify(samples, null, 2) + '\n')
