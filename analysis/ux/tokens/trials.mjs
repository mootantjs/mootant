import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

import { count } from './count.mjs'

let reports = []
for (let path of process.argv.slice(2)) {
  let records = join(path, 'cases/records')
  let trial = path.split('/').at(-1)
  let calls = []
  for (let entry of readdirSync(records)) {
    let dir = join(records, entry)
    let args = readFileSync(join(dir, 'args'), 'utf8').trim().split('\n')
    let utc = readFileSync(join(dir, 'utc'), 'utf8').trim()
    let status = Number(readFileSync(join(dir, 'status'), 'utf8'))
    let out = readFileSync(join(dir, 'out'), 'utf8')
    let err = readFileSync(join(dir, 'err'), 'utf8')
    let project = entry.split('.')[0]
    let hits = Number(err.match(/Reused cached verdicts for (\d+)/u)?.[1] ?? 0)
    calls.push({ utc, project, args, status, stdout: count(out), stderr: count(err), hits })
  }
  calls.sort((left, right) => left.utc.localeCompare(right.utc))
  let runs = calls.filter(call => call.args[0] === 'run').length
  let skill = trial.startsWith('plain') ? 0 : count(readFileSync(join(path, 'skills/mootant/SKILL.md'), 'utf8')).o200k
  let output = calls.reduce((sum, call) => sum + call.stdout.o200k + call.stderr.o200k, 0)
  reports.push({ trial, runs, commands: calls.length, skill, output, total: output + skill, calls })
}
console.log(JSON.stringify(reports, null, 2))
