import { readFileSync } from 'node:fs'

interface Assertion {
  ancestorTitles: string[]
  failureMessages?: string[]
  duration?: number
  status: string
  title: string
}

interface FileResult {
  assertionResults: Assertion[]
  startTime: number
  endTime: number
  message?: string
  status: string
  name: string
}

interface Row {
  status: string
  ms: number
}

interface VitestReport {
  testResults: FileResult[]
  numTotalTests: number
  success: boolean
}

/**
 * Summarizes the shell timings from stages.sh and the Vitest JSON reporters.
 * Distinguish projects by the suite that names their major. Do not conflate
 * equal titles in a file. Mark such titles so a changed order can be checked.
 */
let [, , log, ...reports] = process.argv
let stageTimes = new Map<
  string,
  { start: string; end: string; exit: number; ms: number }[]
>()
let attempts = readFileSync(log!, 'utf8')
  .split(/^ROUND /mu)
  .slice(1)
for (let attempt of attempts) {
  let heading = /^\d+ STAGE (\w+)\n(\S+)/u.exec(attempt)
  let output =
    /^real\s+(\d+)m([\d.]+)s[\s\S]*?^EXIT (\d+) pnpm test:(\w+).*\n(\S+)/mu.exec(
      attempt,
    )
  if (!output || !heading || output[4] !== heading[1]) {
    throw new Error('Incomplete timing block ' + attempt.slice(0, 40))
  }
  let stage = heading[1]!
  let times = stageTimes.get(stage) ?? []
  times.push({
    start: heading[2]!,
    end: output[5]!,
    exit: Number(output[3]),
    ms: Math.round(60000 * Number(output[1]) + 1000 * Number(output[2])),
  })
  stageTimes.set(stage, times)
}
let cases = new Map<string, (Row | null)[]>()
let files = new Map<string, (Row | null)[]>()
let collisions = new Set<string>()
let runs = []
for (let [index, report] of reports.entries()) {
  let data: VitestReport = JSON.parse(readFileSync(report, 'utf8'))
  let counts: Record<string, number> = {}
  let failures = []
  let fileErrors = []
  let ids = new Map<string, number>()
  for (let result of data.testResults) {
    let file = result.name
      .replaceAll('\\', '/')
      .replace(/^.*\/test\//u, 'test/')
    let candidates = result.assertionResults.flatMap(test =>
      test.ancestorTitles
        .map(title => title.match(/\b(?:Jest|Mocha) \d+\b/u)?.[0])
        .filter(Boolean),
    )
    let majors = new Set(candidates)
    let project = majors.size === 1 ? ' / ' + candidates[0] : ''
    let path = file + project
    if (result.message) {
      fileErrors.push({ path, message: result.message.split('\n')[0] })
    }
    if (!files.has(path)) {
      files.set(
        path,
        Array.from(reports, () => null),
      )
    }
    let prior = files.get(path)![index]
    let added = result.endTime - result.startTime
    if (prior) {
      collisions.add(path)
    }
    files.get(path)![index] = {
      ms: (prior?.ms ?? 0) + added,
      status: prior?.status === 'failed' ? 'failed' : result.status,
    }
    for (let test of result.assertionResults) {
      counts[test.status] = (counts[test.status] ?? 0) + 1
      let label = [file, ...test.ancestorTitles, test.title].join(' > ')
      let count = (ids.get(label) ?? 0) + 1
      ids.set(label, count)
      if (count > 1) {
        collisions.add(label)
      }
      let name = count > 1 ? label + ' #' + count : label
      if (!cases.has(name)) {
        cases.set(
          name,
          Array.from(reports, () => null),
        )
      }
      cases.get(name)![index] = { status: test.status, ms: test.duration ?? 0 }
      if (test.status === 'failed') {
        failures.push({
          name,
          message: (test.failureMessages ?? [])
            .join('\n')
            .split('\n')[0]
            ?.slice(0, 300),
        })
      }
    }
  }
  runs.push({
    success: data.success,
    files: data.testResults.length,
    cases: data.numTotalTests,
    counts,
    failures,
    fileErrors,
  })
}
let totals = []
for (let [title, rows] of [
  ['files', files],
  ['tests', cases],
] as const) {
  let byMedian = []
  let changes = []
  for (let [name, sample] of rows) {
    let statuses = sample.map(entry => entry?.status ?? 'missing')
    if (new Set(statuses).size > 1) {
      changes.push({ name, statuses })
    }
    let ms = sample
      .filter(row => row !== null)
      .map(row => Math.round(row.ms))
      .toSorted((a, b) => a - b)
    if (ms.length !== reports.length || ms.length === 0) {
      continue
    }
    let middle = Math.floor(ms.length / 2)
    let median = (ms[middle]! + ms[ms.length - middle - 1]!) / 2
    byMedian.push({ name, median, min: ms[0]!, max: ms.at(-1)!, statuses })
  }
  totals.push({
    title,
    changes,
    slowest: byMedian
      .toSorted((left, right) => right.median - left.median)
      .slice(0, 20),
  })
}
let stages = [...stageTimes].map(([name, samples]) => {
  let ms = samples.map(sample => sample.ms).toSorted((a, b) => a - b)
  let middle = Math.floor(ms.length / 2)
  return {
    name,
    samples,
    median: (ms[middle]! + ms[ms.length - middle - 1]!) / 2,
    min: ms[0]!,
    max: ms.at(-1)!,
  }
})
console.log(
  JSON.stringify(
    { stages, runs, totals, collisions: [...collisions] },
    null,
    2,
  ),
)
