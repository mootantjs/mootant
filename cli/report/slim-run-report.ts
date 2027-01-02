import type { SlimRunReport } from '../../types/report/slim-run-report'
import type { RunReport } from '../../types/report/run-report'

import { slimRunMutant } from './slim-run-mutant'

/**
 * Shapes a run report as `--json` prints it: the counts and scores with the
 * total duration, the versions of mootant and of the schema, diagnostics,
 * command, whether ids limited the run, whether it was incremental, which
 * mutants are listed, runner, preset, mode, parallel units when they were on,
 * the `--since` revision when given and, last, so that output cut short keeps
 * the rest, the mutants (`slimRunMutant`), killed and timed-out ones only with
 * `--all`. Fields that are null are left out; the full report is what `--json
 * --verbose` prints.
 *
 * @param report - Full report of a run.
 * @returns Report as `--json` prints it.
 */
export function slimRunReport(report: RunReport): SlimRunReport {
  let mutants = report.mutants.map(mutant => slimRunMutant(mutant))
  let { summary } = report
  return {
    summary: {
      ...(summary.coveredScore !== null && {
        coveredScore: summary.coveredScore,
      }),
      ...(summary.totalBatch !== null && { totalBatch: summary.totalBatch }),
      ...(summary.threshold !== null && { threshold: summary.threshold }),
      ...(summary.score !== null && { score: summary.score }),
      totalErrorMutants: summary.totalErrorMutants,
      totalCompileError: summary.totalCompileError,
      duration: { total: summary.duration.total },
      totalNoCoverage: summary.totalNoCoverage,
      totalSurvived: summary.totalSurvived,
      totalWarnings: summary.totalWarnings,
      totalIgnored: summary.totalIgnored,
      totalTimeout: summary.totalTimeout,
      totalMutants: summary.totalMutants,
      totalKilled: summary.totalKilled,
      totalErrors: summary.totalErrors,
      totalTests: summary.totalTests,
      totalFiles: summary.totalFiles,
      passed: summary.passed,
    },
    mootantVersion: report.mootantVersion,
    schemaVersion: report.schemaVersion,
    filteredById: report.filteredById,
    incremental: report.incremental,
    diagnostics: report.diagnostics,
    configHash: report.configHash,
    command: report.command,
    listed: report.listed,
    runner: report.runner,
    preset: report.preset,
    mode: report.mode,
    ...(report.parallelUnits && { parallelUnits: true }),
    ...(report.since !== null && { since: report.since }),
    ...(Object.keys(report.plugins).length > 0 && { plugins: report.plugins }),
    mutants,
  }
}
