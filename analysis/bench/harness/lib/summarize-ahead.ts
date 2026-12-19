import { readFileSync, writeFileSync } from 'node:fs'
import { strict as assert } from 'node:assert'
import path from 'node:path'

/**
 * Returns the instrumented compiler's own measurement. A fallback is not
 * a zero-duration speculative check. Missing markers remain explicit.
 *
 * @param prefix - Prefix of the CLI's records.
 * @returns The worker marker, or null.
 */
function marker(prefix: string) {
  let err = readFileSync(prefix + '.err', 'utf8')
  let line = err.match(/\{"mark":"ahead".*\}/u)?.[0]
  return line ? JSON.parse(line) : null
}

let [, , directory, output] = process.argv
assert.ok(directory && output)
let flags = []
let trials = []
let transfer = path.basename(directory) === 'transfer-results'
for (let variant of transfer ? ['base', 'ahead', 'combined'] : ['base', 'ahead']) {
  for (let round of transfer ? [1, 2, 3, 4] : [1, 2, 3]) {
    let prefix = path.join(directory, variant + '-' + round)
    trials.push({ variant, round, marker: marker(prefix) })
  }
  if (variant === 'combined') continue
  for (let type of ['boolean', 'true', 'changed']) {
    let prefix = path.join(directory, 'flag-' + type + '-' + variant)
    let report = JSON.parse(readFileSync(prefix + '.json', 'utf8'))
    let strict = JSON.parse(readFileSync(prefix + '.strict', 'utf8'))
    let observed = type === 'changed' && variant === 'ahead' ?
        readFileSync(prefix + '.ready', 'utf8').trim() !== ''
      : null
    flags.push({
      variant,
      type,
      preparationCompletedBeforeEdit: observed,
      ...(transfer && {
        rejectedObservationsOrScope: readFileSync(prefix + '.err', 'utf8').includes(
          'audit rejected the initial observations or scope',
        ),
      }),
      marker: marker(prefix),
      warnings: report.diagnostics.map((d: { code: string }) => d.code),
      same: strict.summary.same,
      differences: strict.differences,
      results: report.mutants.map(
        ({ id, status, message }: { id: string; status: string; message: string }) =>
          ({ id, status, message }),
      ),
    })
  }
}
writeFileSync(output, JSON.stringify({ trials, flags }, null, 2) + '\n')
