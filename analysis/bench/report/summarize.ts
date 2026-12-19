import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { resolve, join } from 'node:path'

import { readMeasurement } from './read-measurement.ts'
import { span } from './span.ts'

let [, , source, november, destination] = process.argv
let root = resolve(source!)
let old = resolve(november!)
let out = resolve(destination!)
let previous = JSON.parse(readFileSync(join(old, 'data/bench/run-1-summaries.json'), 'utf8'))
let runs = []
let ledger: Record<string, unknown> = {}
let lines = [
  '# Измерения на шести проектах',
  '',
  'Медиана [минимум–максимум]. Одно значение означает совпадение после округления. Время в секундах, только завершённые серии из трёх успешных запусков. Ноябрьские данные взяты из [архива](https://github.com/mootantjs/mootant/tree/380804aa3b96bcc3bc01e9851e77b35e185bdc3f/analysis/data). «Кандидаты» означает Survived + NoCoverage. Все поля после времени относятся к декабрю.',
  '',
]
let projects = ['cheerio', 'path-to-regexp', 'fast-json-stringify', 'perfectionist', 'ms', 'sprintf']
for (let project of projects) {
  lines.push('## ' + project, '')
  let oldList = join(old, 'data/competitors/lists', project + '-list.json')
  let currentList = join(root, project + '.list.json')
  if (existsSync(currentList)) {
    let current = JSON.parse(readFileSync(currentList, 'utf8')).summary
    let prior = existsSync(oldList)
      ? JSON.parse(readFileSync(oldList, 'utf8')).summary.totalPending
      : '—'
    lines.push(
      'Мутанты Pending на этих исходниках. Ноябрь ' + prior + ', декабрь ' + current.totalPending +
        '. Декабрьский list --json занимает ' + statSync(currentList).size + ' байт.',
      '',
    )
  }
  let full = join(root, project + '.list-all.json')
  let skipped = join(root, project + '.list-skipped.json')
  if (existsSync(skipped) && existsSync(full)) {
    let prior = existsSync(oldList) ? statSync(oldList).size : '—'
    lines.push('Байты list --skipped --json. Ноябрь ' + prior + ', декабрь ' + statSync(skipped).size + ', с декабрьским --verbose ' + statSync(full).size + '.', '')
  }
  let measures: string[] = []
  let phases = []
  let cold: unknown[][] | undefined
  for (let point of ['m-cold', 's-cold', 'm-warm', 'm-edit-inc', 'm-since', 'm-one', 'm-fast', 'm-parallel', 'test', 'list']) {
    let files = readdirSync(root).filter(name => name.startsWith(project + '.' + point + '.') && name.endsWith('.time')).sort()
    if (files.length !== 3) {
      continue
    }
    let group = []
    let reference
    for (let file of files) {
      let stem = file.slice(0, -5)
      let { rows, ...record } = await readMeasurement(root, stem, point)
      if (record.timer.exit !== 0 || record.timer.signal !== null) {
        throw new Error('Incomplete benchmark observation: ' + stem)
      }
      group.push(record)
      let key = project + '.' + point
      let control = ['m-fast', 'm-parallel', 'm-warm'].includes(point) ? cold : reference
      if (point === 'm-cold') {
        cold ??= rows
      }
      let base = new Map(control?.map(row => [row[0], row]))
      let diff = []
      if (control) {
        for (let row of rows) {
          let prior = base.get(row[0])
          if (JSON.stringify(row) !== JSON.stringify(prior)) {
            diff.push([prior ?? null, row])
          }
          base.delete(row[0])
        }
        for (let value of base.values()) {
          diff.push([value, null])
        }
      } else {
        ledger[key] = rows
      }
      reference ??= rows
      runs.push({ project, point, stem, ...record, differences: diff })
    }
    let name = point === 'm-parallel'
      ? 'results-proto_parallel-units_on_' + project + '_m-cold'
      : 'results_' + project + '_' + point
    let archived = join(old, 'data/bench/' + name + '_hyperfine.json')
    let before = existsSync(archived) ? span(JSON.parse(readFileSync(archived, 'utf8')).results[0].times) : '—'
    let cells = [point, group.length, before, span(group.map(row => row.timer.ms / 1000)),
      span(group.map(row => row.total), 0), span(group.map(row => row.targeted), 0),
      span(group.map(row => row.score)), span(group.map(row => row.cached), 0),
      span(group.map(row => row.timer.ms / row.total), 1),
      span(group.map(row => row.timer.ms / 1000 / row.targeted)),
      span(group.map(row => row.bytes), 0), span(group.map(row => row.slimBytes), 0)]
    if (point === 'list') {
      cells[5] = '—'
      cells[9] = '—'
      cells[11] = cells[10]
      cells[10] = '—'
    }
    measures.push('| ' + cells.join(' | ') + ' |')
    if (group[0]?.phases) {
      let times = ['startup', 'dryRun', 'batch', 'isolated', 'typecheck', 'total'].map(phase =>
        span(group.map(row => row.phases[phase] === null ? NaN : row.phases[phase] / 1000), 3),
      )
      times.push(span(group.map(row => (row.timer.ms - row.phases.total) / 1000), 3))
      phases.push('| ' + [point, ...times].join(' | ') + ' |')
    }
  }
  if (measures.length) {
    lines.push('| Точка | n | Ноябрь, с | Декабрь, с | Всего | Кандидаты | Score, % | Из кэша | мс/мутант | с/кандидат | Полный JSON, байт | Компактный, байт |',
      '|---|---:|---|---|---|---|---|---|---|---|---|---|', ...measures, '')
  } else {
    lines.push('В этом срезе нет завершённых троек измерений. По числу Pending нельзя определить score или время полного запуска.', '')
  }
  if (phases.length) {
    lines.push('| Фаза, с | Startup | Dry run | Batch | Isolated | Typecheck | Total | Вне total |', '|---|---|---|---|---|---|---|---|', ...phases, '')
  }
  let priorStryker = previous['results/' + project + '/s-cold']?.stryker
  if (priorStryker) {
    let total = (Object.values(priorStryker) as number[]).reduce((sum, count) => sum + count, 0)
    let detected = (priorStryker.Killed ?? 0) + (priorStryker.Timeout ?? 0)
    let scored = detected + (priorStryker.Survived ?? 0) + (priorStryker.NoCoverage ?? 0)
    let score = (100 * detected / scored).toFixed(2)
    lines.push('Ноябрь, первый холодный run Stryker — ' + total + ' мутантов, score ' + score + '%.', '')
  }
  let oldCold = previous['results/' + project + '/m-cold']?.summary
  if (oldCold) {
    lines.push('Ноябрь, первый холодный run Mootant — ' + oldCold.totalMutants + ' мутантов, score ' + oldCold.score + '%.', '')
  }
}
let latest = runs.map(row => row.timer.end).toSorted().at(-1)
if (latest) {
  lines.splice(2, 0, 'Завершено серий — ' + runs.length / 3 + ', запусков — ' + runs.length +
    '. Последнее измерение завершилось ' + latest.slice(0, 19).replace('T', ' ') +
    ' UTC. [Параметры и время](cells.json) · [Сверка замен](comparisons.json) · [Методика](../../04-performance.md).', '')
}
writeFileSync(join(out, 'cells.json'), JSON.stringify(runs, null, 2) + '\n')
writeFileSync(join(out, 'verdicts.json'), JSON.stringify(ledger) + '\n')
writeFileSync(join(out, 'measurements.md'), lines.join('\n') + '\n')
