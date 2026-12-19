import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { strict as assert } from 'node:assert'
import path from 'node:path'

let [, , directory, output] = process.argv
assert.ok(directory && output)
let controls = []
for (let name of ['entry', 'tdd']) {
  let ordinary = readFileSync(path.join(directory, name + '-ordinary.log'), 'utf8')
  assert.ok(ordinary.includes('1 passing'))
  for (let variant of ['base', 'cjs', 'esm']) {
    let prefix = path.join(directory, name + '-' + variant)
    let exit = Number(readFileSync(prefix + '.exit', 'utf8'))
    let stderr = readFileSync(prefix + '.err', 'utf8')
    let report = readFileSync(prefix + '.json', 'utf8')
    let cli = report.length === 0 ? null : JSON.parse(report)
    let strict = existsSync(prefix + '.strict') ?
      JSON.parse(readFileSync(prefix + '.strict', 'utf8')) : null
    controls.push({
      name,
      variant,
      ordinaryPassed: true,
      exit,
      usesESM: stderr.includes('AUDIT-MOCHA: ESM'),
      score: cli?.summary?.score,
      same: strict?.summary?.same,
      differences: strict?.differences,
      outcomes: cli?.mutants?.map((m: Record<string, unknown>) => ({
        id: m.id,
        replacement: m.replacement,
        status: m.status,
        file: m.killedIn,
        test: m.killedBy,
        cause: m.cause,
        message: m.message,
      })),
    })
  }
}
let esm = [1, 2, 3].map(n => {
  let file = path.join(directory, 'esm-' + n + '.err')
  return readFileSync(file, 'utf8').includes('AUDIT-MOCHA: ESM')
})
let matrix = []
for (let variant of ['base', 'cjs', 'esm']) {
  for (let runner of ['node-test', 'vitest', 'jest', 'mocha']) {
    let file = path.join(directory, 'matrix', variant, runner + '.strict')
    let strict = JSON.parse(readFileSync(file, 'utf8'))
    matrix.push({ variant, runner, same: strict.summary.same, differences: strict.differences })
  }
}
writeFileSync(output, JSON.stringify({ controls, esm, matrix }, null, 2) + '\n')
