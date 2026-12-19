import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import assert from 'node:assert/strict'

import { span } from './span.ts'

let [, , directory, output] = process.argv
let samples = []
let cached = process.argv.includes('--snapshot')
for (let point of cached ? ['run'] : ['small', 'list', 'warm']) {
  let reference
  for (let variant of ['control', cached || point === 'warm' ? 'hash' : 'lazy']) {
    let group = []
    for (let i = cached ? 0 : 1; i <= 5; i++) {
      let stem = join(directory!, [point, variant, i].join('-'))
      let timer = JSON.parse(readFileSync(stem + '.partial', 'utf8'))
      assert.equal(timer.exit, 0)
      let content = readFileSync(stem + '.out', 'utf8')
      let report = JSON.parse(content)
      let data = cached || point === 'warm'
        ? JSON.stringify(report.mutants.map((row: Record<string, unknown>) =>
            [row.id, row.status, row.killedIn, row.killedBy, row.cause]))
        : content
      let fingerprint = createHash('sha256').update(data).digest('hex')
      reference ??= fingerprint
      assert.equal(reference, fingerprint)
      let { totalMutants, totalCached, runs, score } = report.summary
      samples.push({ point, variant, i, timer, totalMutants, totalCached, runs, score, fingerprint })
      if (cached) {
        assert.equal(totalCached, i === 0 ? 0 : 7)
        assert.equal(runs.dry ?? 0, i === 0 ? 1 : 0)
      }
      if (i !== 0) group.push(timer.ms)
    }
    console.log('| ' + [point, variant, span(group, 1)].join(' | ') + ' |')
  }
}
writeFileSync(output!, JSON.stringify(samples, null, 2) + '\n')
