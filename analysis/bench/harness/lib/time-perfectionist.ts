import { spawnSync } from 'node:child_process'
import { closeSync, openSync, writeFileSync } from 'node:fs'
import path from 'node:path'

let [, , directory, ...args] = process.argv
let stdout = openSync(path.join(directory, 'stdout'), 'w')
let stderr = openSync(path.join(directory, 'stderr'), 'w')
let start = new Date()
let before = performance.now()
let trial = spawnSync('timeout', ['-k', '5s', '90s', ...args], { stdio: ['ignore', stdout, stderr] })
let ms = performance.now() - before
let end = new Date()
closeSync(stdout)
closeSync(stderr)
let { signal, status } = trial
let row = { start, end, ms, signal, status }
writeFileSync(path.join(directory, 'time.json'), JSON.stringify(row) + '\n')
console.log(start, path.basename(directory), status, ms)
