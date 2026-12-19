import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'

import { span } from './span.ts'

let [, , directory, output] = process.argv
let samples = []
for (let size of [100, 1000, 5000]) {
  let reference
  for (let mode of ['cold', 'warm', 'low']) {
    if (size !== 5000 && mode === 'low') {
      continue
    }
    let group = []
    for (let i = 1; i <= 3; i++) {
      let name = join(directory!, [size, i, mode].join('-'))
      let timer = JSON.parse(readFileSync(name + '.partial', 'utf8'))
      let log = readFileSync(name + '.err', 'utf8')
      let bytes = statSync(name + '.out').size
      if (mode === 'low') {
        samples.push({ size, mode, i, timer, bytes, message: log.split('\n').find(line => line.includes('FATAL ERROR')) })
        continue
      }
      assert.equal(timer.exit, 0)
      let peak = Number(log.match(/peakKiB=(\d+)\s*$/u)?.[1])
      let report = JSON.parse(readFileSync(name + '.out', 'utf8'))
      let actual = JSON.stringify(report.mutants.map((row: Record<string, unknown>) => [row.id, row.status, row.killedIn, row.cause, row.killedBy]))
      let fingerprint = createHash('sha256').update(actual).digest('hex')
      reference ??= fingerprint
      assert.equal(fingerprint, reference)
      let cache = Number(readFileSync(name + '.size', 'utf8').split('\t')[0])
      let { staticCost, ...summary } = report.summary
      let data = { size, mode, i, timer, bytes, peak, cache, fingerprint, summary, staticFiles: staticCost?.length }
      samples.push(data)
      group.push(data)
    }
    if (mode !== 'low') {
      console.log('| ' + [size, mode, group[0]?.summary.totalMutants, group[0]?.summary.totalNoCoverage,
        span(group.map(row => row.timer.ms / 1000), 3), span(group.map(row => row.peak / 1024), 1),
        span(group.map(row => row.bytes), 0), span(group.map(row => row.cache), 0)].join(' | ') + ' |')
    }
  }
}
writeFileSync(output!, JSON.stringify(samples, null, 2) + '\n')
