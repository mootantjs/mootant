import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { strict as assert } from 'node:assert'
import { isDeepStrictEqual } from 'node:util'
import path from 'node:path'

/**
 * Keep all trial data needed for an independent check, including non-matches
 * in strict comparison. Never discard a slow or non-equivalent observation.
 *
 * @param directory - Completed perf-jest or perf-preload output directory.
 * @param variants - Names of the builds in the timing rotation.
 * @param rounds - Number of independent cold starts per build.
 * @returns Ordered trials and the median and full range per measurement.
 */
function summarize(directory: string, variants: string[], rounds: number) {
  let trials = []
  let control = []
  let matrix = []
  let lanes = path.basename(directory) === 'lane-results'
  let complete = ['lane-results', 'format-results', 'ahead-results', 'mocha-results', 'transfer-results'].includes(
    path.basename(directory),
  )
  let reference: Record<string, unknown>[] = []

  let baselineVerdicts
  let command
  let runner
  let version
  for (let variant of variants) {
    let extra = lanes && variant !== 'base' ? ['--parallel-units'] : []
    if (path.basename(directory).endsWith('-results') && path.basename(directory) !== 'mocha-results') {
      let prefix = path.join(directory, 'control-' + variant)
      let strict = JSON.parse(readFileSync(prefix + '.strict', 'utf8'))
      let report = JSON.parse(readFileSync(prefix + '.json', 'utf8'))
      control.push({
        variant,
        same: strict.summary.same,
        differences: strict.differences,
        score: report.summary.score,
        statuses: strict.summary.proto.statuses,
      })
    }
    let fixture = path.join(directory, 'matrix', variant)
    for (let adapter of ['node-test', 'jest', 'mocha', 'vitest']) {
      let check = path.join(fixture, adapter + '.strict')
      if (existsSync(check)) {
        let strict = JSON.parse(readFileSync(check, 'utf8'))
        matrix.push({
          variant,
          adapter,
          same: strict.summary.same,
          differences: strict.differences,
          score: strict.summary.proto.score,
        })
      }
    }
    for (let round = 1; round <= rounds; round++) {
      let base = path.join(directory, variant + '-' + String(round))
      let timing = JSON.parse(readFileSync(base + '.time', 'utf8'))
      let report = JSON.parse(readFileSync(base + '.json', 'utf8'))
      let strict = JSON.parse(readFileSync(base + '.strict', 'utf8'))
      let { summary, mutants } = report
      let comparison = strict.summary
      command ??= [timing.command, ...timing.args]
      runner ??= report.runner
      version ??= report.runnerVersion
      assert.equal(report.runner, runner)
      assert.equal(report.runnerVersion, version)
      assert.deepEqual([timing.command, ...timing.args], [...command, ...extra])
      assert.equal(timing.exit, 0)
      assert.equal(summary.totalCached, command.includes('--no-cache') ? null : 0)
      if (variant === 'base' && round === 1) {
        baselineVerdicts = []
        reference = mutants
        for (let item of mutants) {
          baselineVerdicts.push([
            item.id,
            item.status,
            item.killedIn ?? item.killedBy?.file ?? null,
            item.killedBy?.name ?? null,
            item.killedBy?.line ?? null,
            item.cause ?? null,
          ])
        }
      }
      assert.equal(summary.totalMutants, mutants.length)
      assert.equal(
        new Set(mutants.map((item: { id: string }) => item.id)).size,
        mutants.length,
      )
      assert.equal(comparison.proto.mutants, mutants.length)
      assert.equal(comparison.compared, 'status, file, test, cause')
      assert.equal(comparison.differences, strict.differences.length)
      let changed: Record<string, number> = {}
      if (complete) {
        // Count even changes outside --strict, including time and recheck flags.
        for (let [index, item] of mutants.entries()) {
          let original = reference[index] ?? {}
          let keys = new Set([...Object.keys(item), ...Object.keys(original)])
          for (let key of keys) {
            if (!isDeepStrictEqual(original[key], item[key])) {
              changed[key] = (changed[key] ?? 0) + 1
            }
          }
        }
      }
      trials.push({
        ...(complete && {
          changedFieldsByPosition: changed,
          parallel: report.parallelUnits === true,
          isolated: summary.totalIsolated,
        }),
        variant,
        extra,
        round,
        start: timing.start,
        end: timing.end,
        wallMs: timing.ms,
        startupMs: summary.duration.startup,
        dryRunMs: summary.duration.dryRun,
        isolatedMs: summary.duration.isolated,
        typecheckMs: summary.duration.typecheck,
        totalMs: summary.duration.total,
        units: summary.staticCost?.reduce(
          (sum: number, file: { units: number }) => sum + file.units,
          0,
        ),
        diagnostics: report.diagnostics.map((item: { code: string }) => item.code),
        cached: summary.totalCached,
        tests: summary.totalTests,
        runs: summary.runs,
        score: summary.score,
        statuses: comparison.proto.statuses,
        errors: summary.totalErrors,
        warnings: summary.totalWarnings,
        same: comparison.same,
        differences: strict.differences,
      })
    }
  }
  let fields = [
    'wallMs',
    'startupMs',
    'dryRunMs',
    'isolatedMs',
    'totalMs',
  ] as const
  let metrics = []
  for (let variant of variants) {
    let values = trials.filter(t => t.variant === variant)
    let baseline = trials.filter(t => t.variant === 'base')
    let distribution = Object.fromEntries(
      fields.map(key => {
        let sorted = values.map(t => t[key]).sort((a, b) => a - b)
        assert.ok(sorted.every(ms => Number.isFinite(ms) && ms >= 0))
        let n = sorted.length
        let median = (sorted[Math.floor(n / 2)] + sorted[Math.floor((n - 1) / 2)]) / 2
        return [key, { median, min: sorted[0], max: sorted[n - 1] }]
      }),
    )
    metrics.push({
      variant,
      distribution,
      pairedWallSavingsPct: values.map((trial, index) =>
        Number(((1 - trial.wallMs / baseline[index]!.wallMs) * 100).toFixed(3)),
      ),
    })
  }
  return {
    command,
    runner,
    version,
    comparison: 'against base-1 by id, status, file, test, cause',
    metrics,
    control,
    matrix,
    trials: trials.sort((a, b) => a.start.localeCompare(b.start)),
    columns: ['id', 'status', 'file', 'test', 'line', 'cause'],
    baselineVerdicts,
  }
}

let [, , destination, ...directories] = process.argv
assert.ok(destination && directories.length > 0, 'Pass output and trial directories.')
let known: Record<string, [string, string[], number]> = {
  'transfer-results': ['jest-transfer', ['base', 'ahead', 'combined'], 4],
  'mocha-results': ['mocha-esm', ['base', 'esm'], 3],
  'ahead-results': ['jest-ahead', ['base', 'ahead'], 3],
  'format-results': ['jest-format', ['base', 'compact', 'both'], 3],
  'lane-results': ['jest-lanes', ['base', 'lanes', 'cache', 'late'], 4],
  'jest-results': ['jest-ms', ['base', 'location', 'compile'], 3],
  'perf-sprintf': ['preload-sprintf', ['base', 'bundle'], 4],
  'perf-fast-json-stringify': ['preload-fast-json-stringify', ['base', 'bundle'], 4],
}
mkdirSync(destination, { recursive: true })
for (let directory of directories) {
  let [file, variants, rounds] = known[path.basename(directory)]!
  let output = summarize(directory, variants, rounds)
  writeFileSync(
    path.join(destination, file + '.json'),
    JSON.stringify(output, null, 2) + '\n',
  )
}
