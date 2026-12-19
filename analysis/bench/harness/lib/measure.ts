import { spawnSync } from 'node:child_process'
import { closeSync, openSync, writeFileSync } from 'node:fs'

let [, , path, command, ...args] = process.argv
let stdout = openSync(path + '.out', 'w')
let stderr = openSync(path + '.err', 'w')
let start = new Date()
let before = performance.now()
let result = spawnSync(command, args, { stdio: ['ignore', stdout, stderr] })
let ms = performance.now() - before
let end = new Date()
closeSync(stdout)
closeSync(stderr)
let record = { command, args, start, end, ms, exit: result.status, signal: result.signal }
writeFileSync(path + '.partial', JSON.stringify(record) + '\n')
console.log(path, start, ms, result.status)
if (result.status !== 0) {
  process.exitCode = 1
}
