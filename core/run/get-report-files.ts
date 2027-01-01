import path from 'node:path'

import type { ReportFile } from '../../types/run/report-file'

import { getReportFormat } from './get-report-format'

/**
 * Decides which report files a run writes: those of `--report`, relative to the
 * working directory, over those of `run.report` of the configuration, relative
 * to the project root. A run of single mutants (`--mutant`) writes only the
 * reports of `--report`, so a re-check does not replace the reports of the
 * whole run. A path given twice is written once.
 *
 * @param requested - Paths of `--report`, or undefined without it; an empty
 *   list, as `--no-report` gives it, writes none.
 * @param configured - `run.report` of the configuration, or undefined.
 * @param context - Where the paths start and whether the run picks single
 *   mutants.
 * @param context.picked - Whether `--mutant` picks the mutants of the run.
 * @param context.root - Project root.
 * @param context.cwd - Working directory of the run.
 * @returns The reports, in the order given.
 */
export function getReportFiles(
  requested: readonly string[] | undefined,
  configured: undefined | string[] | string,
  context: { picked: boolean; root: string; cwd: string },
): ReportFile[] {
  let directory = requested === undefined ? context.root : context.cwd
  let paths = requested ?? (context.picked ? [] : [configured ?? []].flat())
  let files = new Set(paths.map(file => path.resolve(directory, file)))
  return [...files].map(file => ({ format: getReportFormat(file)!, file }))
}
