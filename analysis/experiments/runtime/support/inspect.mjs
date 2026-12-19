// Store the full id and status for each row instead of truncating to four characters.
import { readFileSync } from 'node:fs'

let [label, version, exit, file] = process.argv.slice(2)
let content = readFileSync(file, 'utf8')
let report = content.trim() ? JSON.parse(content) : {}
let { summary, diagnostics, mutants, runner } = report
console.log(JSON.stringify({
  label, version, exit: Number(exit),
  runner: runner?.name ?? runner,
  score: summary?.score,
  warnings: diagnostics?.map(item => item.code),
  mutants: mutants?.map(item => [item.id, item.status]),
  ...(report.error ? { error: report.error } : {}),
  ...(!mutants ? { stderr: readFileSync(file + '.err', 'utf8').slice(-800) } : {}),
}))
