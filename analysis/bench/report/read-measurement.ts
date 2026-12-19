import { readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

/** Read the timed command and the full raw report, projecting the default CLI from the same result. */
export async function readMeasurement(root: string, stem: string, point: string) {
  let path = join(root, stem)
  let timer = JSON.parse(readFileSync(path + '.time', 'utf8'))
  if (timer.exit || point === 'test') {
    return { timer, rows: [] }
  }
  let data = JSON.parse(readFileSync(path + '.json', 'utf8'))
  let bytes = statSync(path + '.json').size
  let stryker = point === 's-cold'
  let items = stryker
    ? Object.entries(data.files).flatMap(([file, entry]) =>
        (entry as { mutants: Record<string, unknown>[] }).mutants.map(row => ({ ...row, file })),
      )
    : data.mutants
  let counts: Record<string, number> = {}
  let rows = []
  for (let row of items) {
    counts[row.status] = (counts[row.status] ?? 0) + 1
    let key = stryker ? row.file + ':' + row.id : row.id
    rows.push([key, row.status, row.killedIn ?? row.killedBy?.file ?? null, row.killedBy?.name ?? null, row.killedBy?.line ?? null, row.cause ?? null])
  }
  let targeted = (counts.Survived ?? 0) + (counts.NoCoverage ?? 0)
  let detected = (counts.Killed ?? 0) + (counts.Timeout ?? 0)
  let score = detected + targeted === 0 ? null : Math.round(10000 * detected / (detected + targeted)) / 100
  let slimBytes
  let summary = data.summary
  if (!stryker && point !== 'list') {
    if (summary.score !== score || items.length !== summary.totalMutants) {
      throw new Error('Verify counters for ' + path)
    }
    let dist = join(root, '../projects', stem.split('.')[0]!, 'node_modules/mootant/dist/cli/report')
    let { slimRunReport } = await import(join(dist, 'slim-run-report.js'))
    let { ACTIONABLE_STATUSES } = await import(join(dist, 'actionable-statuses.js'))
    let reduced = { ...data, listed: 'actionable', mutants: items.filter((item: { status: string }) => ACTIONABLE_STATUSES.includes(item.status)) }
    slimBytes = Buffer.byteLength(JSON.stringify(slimRunReport(reduced)) + '\n')
  }
  let reasons = data.diagnostics?.map((d: { code: string }) => d.code)
  return {
    timer, counts, score, bytes, slimBytes, targeted, total: rows.length, rows,
    phases: summary?.duration, cached: summary?.totalCached, reasons,
    tests: summary?.totalTests, runner: data.runner, version: data.runnerVersion,
  }
}
