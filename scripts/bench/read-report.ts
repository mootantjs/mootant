import type { BenchMutant, BenchReport } from './types/bench-report'

/**
 * Part of the JSON report of mootant that the bench reads. A list has neither
 * evidence nor runs.
 */
interface JsonReport {
  /**
   * Everything the command lists: all mutants for `list` and for `run --all`.
   */
  mutants?: {
    /**
     * Test that killed the mutant.
     */
    killedBy?: { line: number | null; name: string; file: string } | null
    killedIn?: string | null
    cause?: string | null
    mutator: string
    status: string
    column: number
    file: string
    line: number
    id?: string
  }[]

  /**
   * Totals, of which the bench needs the runs of the test runner by kind.
   */
  summary?: { runs?: Record<string, number>; totalCached?: number | null }

  /**
   * Command that printed the report.
   */
  command?: 'list' | 'run'

  /**
   * Test runner of a run.
   */
  runner?: string
}

/**
 * Reads the mutants and the runs of the test runner from a JSON report.
 *
 * @param text - Standard output of mootant.
 * @returns What the bench compares.
 * @throws {Error} When the text is not a whole report, a run does not tell its
 *   test runs, or a mutant has no id or the id of another one.
 */
export function readReport(text: string): BenchReport {
  let report = JSON.parse(text) as JsonReport
  if (!report.mutants?.length) {
    throw new Error('The report has no mutants.')
  }
  let mutants = new Map<string, BenchMutant>()
  for (let mutant of report.mutants) {
    let { killedBy, killedIn, mutator, status, column, cause, file, line, id } =
      mutant
    let place = `${file}:${line}:${column}`
    if (!id || mutants.has(id)) {
      throw new Error(`No id of its own for ${mutator} at ${place}.`)
    }
    let evidence = [
      status,
      cause,
      killedIn ?? killedBy?.file,
      killedBy && [killedBy.name, killedBy.line].filter(Boolean).join(':'),
    ]
    mutants.set(id, {
      verdict: evidence.filter(Boolean).join(', '),
      mutator,
      status,
      place,
    })
  }
  return { runs: describeRuns(report), mutants }
}

/**
 * Describes how a run reached its verdicts: the test runner, its runs by kind
 * and the mutants from the cache.
 *
 * @param report - Report of a run or a list.
 * @returns Text such as `jest: dry 1, isolated 2`, or `none` for a list.
 * @throws {Error} When a run does not tell its test runs.
 */
function describeRuns({ command, summary, runner }: JsonReport): string {
  if (command !== 'run') {
    return 'none'
  }
  if (!summary?.runs) {
    throw new Error('The report has no test runs.')
  }
  let counts = Object.entries(summary.runs)
    .map(([kind, count]) => `${kind} ${count}`)
    .toSorted()
  if (summary.totalCached) {
    counts.push(`cached ${summary.totalCached}`)
  }
  return `${runner}: ${counts.join(', ')}`
}
