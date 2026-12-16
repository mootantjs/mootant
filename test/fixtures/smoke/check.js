import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'

// Runs the mootant installed in the project of the working directory, as
// `mootant run src --all --json`, and compares its mutants with expected.json
// there: file, line, column, mutator and status of each, in report order.
// Exits with code 1 when mootant fails or a mutant differs.

let run = spawnSync(
  process.execPath,
  [
    path.join('node_modules', 'mootant', 'bin', 'mootant.js'),
    'run',
    'src',
    '--all',
    '--json',
  ],
  { stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8' },
)
if (run.error) {
  throw run.error
}
if (run.status !== 0) {
  console.error(run.stdout)
  console.error(`mootant ended with ${run.status ?? run.signal}.`)
  process.exit(1)
}

let report = JSON.parse(run.stdout)
for (let { severity, message, code } of report.diagnostics) {
  console.info(`${severity} ${code}: ${message}`)
}
let mutants = report.mutants.map(
  ({ mutator, column, status, line, file }) =>
    `${file}:${line}:${column} ${mutator} ${status}`,
)
let expected = JSON.parse(readFileSync('expected.json', 'utf8'))
console.info(mutants.join('\n'))
if (JSON.stringify(mutants) !== JSON.stringify(expected)) {
  console.error(`Expected:\n${expected.join('\n')}`)
  process.exitCode = 1
}
