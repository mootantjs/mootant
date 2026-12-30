import type { ScenarioResult } from './types/scenario-result'
import type { Sample } from './types/sample'
import type { Side } from './types/side'

import { compareTimes } from './compare-times.ts'
import { getMedian } from './get-median.ts'

/**
 * Formats the measurements as Markdown: times, what the runs reported, and the
 * differences between the reports.
 *
 * @param results - Results of the scenarios in order.
 * @param commits - Hash of the commit on each side.
 * @param environment - Machine and versions that the times belong to.
 * @returns Markdown text.
 */
export function formatResults(
  results: ScenarioResult[],
  commits: Record<Side, string>,
  environment: string,
): string {
  let measured = results.filter(({ problem }) => problem === null)
  let times = measured.map(({ differences, pairs, name }) => {
    let base = pairs.map(pair => pair.base.ms)
    let head = pairs.map(pair => pair.head.ms)
    let { slowerPairs, isSlower, ratios, delta, ratio } = compareTimes(
      base,
      head,
    )
    return [
      name,
      formatRange(base),
      formatRange(head),
      `${formatSigned((ratio - 1) * 100, 1)}%, ${formatSigned(delta, 0)} ms`,
      `${slowerPairs} of ${pairs.length}`,
      ratios
        .map((value, index) => `${pairs[index]!.order} ${value.toFixed(2)}`)
        .join(', '),
      [
        ...(isSlower ? ['**slower**'] : []),
        ...(differences.length > 0 ? ['other results'] : []),
      ].join(', '),
    ]
  })
  let reports = measured.map(({ pairs, name }) => [
    name,
    formatChange(pairs, countStatuses),
    formatChange(pairs, sample => sample.runs),
    ...(['base', 'head'] as const).map(side =>
      formatRange(pairs.map(pair => pair[side].stdout)),
    ),
    ...(['base', 'head'] as const).map(side =>
      formatRange(pairs.map(pair => pair[side].memory / 1024)),
    ),
  ])
  let differences = measured.flatMap(result => result.differences)
  let agreement =
    measured.length > 0 ?
      'None: the same mutants, verdicts and test runs.'
    : 'Unknown, since nothing was compared.'
  let problems = results
    .filter(({ problem }) => problem !== null)
    .map(({ problem, name }) => `- ${name}. ${problem!.split('\n', 1)[0]}`)

  return `## Bench

- Base: \`${commits.base}\`
- Head: \`${commits.head}\`
- ${environment}

### Time

${formatTable(
  ['Scenario', 'Base, ms', 'Head, ms', 'Change', 'Slower', 'Pairs', ''],
  times,
)}

Each cell is a median [min–max]. A pair is the time of the head divided by the time of the base, and the base ran first in AB. The change is the median of the pairs. A time next to other results does not compare like with like.

### Reports

${formatTable(
  [
    'Scenario',
    'Mutants',
    'Test runs',
    'Base, bytes',
    'Head, bytes',
    'Base, MiB',
    'Head, MiB',
  ],
  reports,
)}

Bytes are the size of stdout. Memory is the peak of the main process, without the test processes.

### Differences

${
  differences.length > 0 ?
    `\`\`\`json\n${JSON.stringify(differences, null, 2)}\n\`\`\``
  : agreement
}
${problems.length > 0 ? `\n### Not compared\n\n${problems.join('\n')}\n` : ''}`
}

/**
 * Formats what a build reported, or both values when the builds differ.
 *
 * @param pairs - Pairs of the scenario.
 * @param format - Gives the text for a run.
 * @returns Text of the cell.
 */
function formatChange(
  pairs: ScenarioResult['pairs'],
  format: (sample: Sample) => string,
): string {
  let base = new Set(pairs.map(pair => format(pair.base)))
  let head = new Set(pairs.map(pair => format(pair.head)))
  let [before, after] = [base, head].map(texts => [...texts].join(' or '))
  return before === after ? before! : `${before} → ${after}`
}

/**
 * Counts the mutants of a run by status.
 *
 * @param sample - Run of a scenario.
 * @returns Text such as `1 Killed, 2 Survived`.
 */
function countStatuses(sample: Sample): string {
  let counts = new Map<string, number>()
  for (let { status } of sample.mutants.values()) {
    counts.set(status, (counts.get(status) ?? 0) + 1)
  }
  return Array.from(
    counts,
    ([status, count]) => `${formatNumber(count)} ${status}`,
  )
    .toSorted()
    .join(', ')
}

/**
 * Formats the median of the values with the smallest and the largest one.
 *
 * @param values - Values of one build.
 * @returns Text such as `141 [139–145]`.
 */
function formatRange(values: number[]): string {
  let [median, min, max] = [
    getMedian(values),
    Math.min(...values),
    Math.max(...values),
  ].map(value => formatNumber(Math.round(value)))
  return min === max ? median! : `${median} [${min}–${max}]`
}

/**
 * Formats rows as a Markdown table.
 *
 * @param header - Names of the columns.
 * @param rows - Cells of each row.
 * @returns Markdown table.
 */
function formatTable(header: string[], rows: string[][]): string {
  return [header, header.map(() => '---'), ...rows]
    .map(cells => `| ${cells.join(' | ')} |`)
    .join('\n')
}

/**
 * Formats a change with its sign.
 *
 * @param value - Change.
 * @param digits - Digits after the point.
 * @returns Text such as `+1.5`.
 */
function formatSigned(value: number, digits: number): string {
  return `${value < 0 ? '' : '+'}${value.toFixed(digits)}`
}

/**
 * Formats a number with separators of thousands.
 *
 * @param value - Whole number.
 * @returns Text such as `7,306,233`.
 */
function formatNumber(value: number): string {
  return value.toLocaleString('en-US')
}
