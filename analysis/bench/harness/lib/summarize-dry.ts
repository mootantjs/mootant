import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { strict as assert } from 'node:assert'
import path from 'node:path'

import type { DrySnapshot } from '../../../../types/cache/dry-snapshot'

/**
 * Displays the median and absolute range of three independent observations.
 * Missing observations stay missing. Never multiply one saved snapshot by the
 * number of runs that later reused it.
 *
 * @param observations - Milliseconds, one value per cold run.
 * @returns Median and range, or an explicit gap.
 */
function summarize(observations: (number | null)[]): string {
  let values = observations.filter(value => value !== null)
  if (values.length !== 3) {
    return '—'
  }
  assert.ok(values.every(value => Number.isFinite(value) && value >= 0))
  let [low, middle, high] = values
    .toSorted((left, right) => left - right)
    .map(value => Number(value.toFixed(2)))
  return `${middle} [${low}–${high}]`
}

let [, , directory, ...projects] = process.argv
assert.ok(directory, 'Pass the output directory and optional project names.')
if (projects.length === 0) {
  projects.push(
    'sprintf',
    'ms',
    'path-to-regexp',
    'fast-json-stringify',
    'cheerio',
    'perfectionist',
  )
}
let rows = []
let table = [
  '# Разбор холодного прогона',
  '',
  'Миллисекунды, медиана и [минимум–максимум] по трём успешным прогонам. Прочерк означает, что тройки нет. Первая таблица содержит интервалы главного процесса. Во второй суммируются интервалы по файлам и тестам в сохранённом dry run, включая возможные пересечения. Данные разных таблиц нельзя складывать.',
  '',
  '| Проект | Прогонов | Весь CLI | startup | dryRun | isolated |',
  '|---|---:|---:|---:|---:|---:|',
]
let details = [
  '',
  '| Проект | Снимков | Загрузка и сбор | Вне попыток после загрузки | Попытки тестов с хуками |',
  '|---|---:|---:|---:|---:|',
]
for (let project of projects) {
  let runs = []
  for (let run of [1, 2, 3]) {
    let base = path.join('runs', `${project}.m-cold.${run}`)
    if (!existsSync(base + '.time')) {
      continue
    }
    let time = JSON.parse(readFileSync(base + '.time', 'utf8'))
    assert.equal(time.exit, 0)
    let report = JSON.parse(readFileSync(base + '.json', 'utf8'))
    let { runner, runnerVersion, summary } = report
    let file = path.join(base + '.cache', 'dry-v9.json')
    let snapshot: DrySnapshot | null =
      existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null
    let dry = snapshot?.phase.dry
    if (snapshot) {
      assert.equal(snapshot.version, 9)
      assert.equal(summary.runs.dry, 1)
      assert.equal(snapshot.session.version, runnerVersion)
      assert.equal(snapshot.phase.dry.tests.length, summary.totalTests)
    }
    let tries = dry?.tests.flatMap(test => test.tries) ?? []
    runs.push({
      project,
      runner,
      runnerVersion,
      run,
      start: time.start,
      end: time.end,
      wallMs: time.ms,
      phasesMs: summary.duration,
      runs: summary.runs,
      tests: summary.totalTests,
      dry:
        dry ?
          {
            files: dry.files.length,
            concurrentFiles: dry.files.filter(entry => entry.concurrent).length,
            tries: tries.length,
            skipped: tries.filter(attempt => attempt.skipped).length,
            loadMs: dry.files.reduce(
              (sum, entry) => sum + entry.loadDuration,
              0,
            ),
            hookMs: dry.files.reduce(
              (sum, entry) => sum + entry.hookDuration,
              0,
            ),
            tryMs: tries.reduce((sum, attempt) => sum + attempt.duration, 0),
          }
        : null,
    })
  }
  rows.push(...runs)
  let values = [
    project,
    runs.length,
    summarize(runs.map(run => run.wallMs)),
    summarize(runs.map(run => run.phasesMs.startup)),
    summarize(runs.map(run => run.phasesMs.dryRun)),
    summarize(runs.map(run => run.phasesMs.isolated)),
  ]
  table.push(`| ${values.join(' | ')} |`)
  let counts = [
    project,
    runs.filter(run => run.dry !== null).length,
    summarize(runs.map(run => run.dry?.loadMs ?? null)),
    summarize(runs.map(run => run.dry?.hookMs ?? null)),
    summarize(runs.map(run => run.dry?.tryMs ?? null)),
  ]
  details.push(`| ${counts.join(' | ')} |`)
}
assert.ok(rows.length, 'No complete m-cold runs in this checkout.')
mkdirSync(directory, { recursive: true })
writeFileSync(
  path.join(directory, 'dry.json'),
  JSON.stringify(rows, null, 2) + '\n',
)
writeFileSync(
  path.join(directory, 'dry.md'),
  [...table, ...details, ''].join('\n'),
)
