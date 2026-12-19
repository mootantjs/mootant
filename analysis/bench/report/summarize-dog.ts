import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'

import { span } from './span.ts'

let [, , source, output] = process.argv
let rows = []
for (let profile of ['text', 'json', 'skipped', 'git', 'terminal', 'identity']) {
  let attempts = []
  let reference
  for (let index = 1; index <= 3; index++) {
    let stem = join(source!, profile + '.' + index)
    let timer = JSON.parse(readFileSync(stem + '.time', 'utf8'))
    let content = readFileSync(stem + '.out', 'utf8')
    let report = profile === 'text' ? null : JSON.parse(content)
    let summary = report?.summary
    let actual = report?.command === 'run'
      ? JSON.stringify(report.mutants.map((row: Record<string, unknown>) =>
          [row.id, row.status, row.killedIn, row.killedBy, row.cause]))
      : content
    let fingerprint = createHash('sha256').update(actual).digest('hex')
    reference ??= fingerprint
    assert.equal(timer.exit, 0)
    let bytes = Buffer.byteLength(content)
    if (report?.command === 'run' && (fingerprint !== reference || index === 1)) {
      let selected = report.mutants.filter((row: { status: string }) =>
        ['Survived', 'NoCoverage', 'Error', 'Timeout'].includes(row.status))
      writeFileSync(join(output!, profile + '-' + index + '.json'), JSON.stringify(selected, null, 2) + '\n')
    }
    let record = { profile, index, timer, summary, bytes, fingerprint, same: fingerprint === reference }
    attempts.push(record)
    rows.push(record)
  }
  let records = attempts.map(attempt => attempt.summary)
  let group = [profile, span(attempts.map(a => a.timer.ms / 1000), 3),
    span(attempts.map(a => a.bytes), 0), span(records.map(s => s?.totalMutants), 0),
    span(records.map(s => s?.totalKilled), 0), span(records.map(s => s?.totalSurvived), 0),
    span(records.map(s => s?.totalNoCoverage), 0), span(records.map(s => s?.totalTimeout), 0),
    span(records.map(s => s?.totalErrorMutants), 0), span(records.map(s => s?.score)),
    attempts.every(attempt => attempt.same) ? 'да' : 'нет']
  console.log('| ' + group.join(' | ') + ' |')
}
writeFileSync(join(output!, 'dog.json'), JSON.stringify(rows, null, 2) + '\n')
