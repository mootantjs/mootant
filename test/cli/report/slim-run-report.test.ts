import { describe, expect, it } from 'vitest'

import { slimRunReport } from '../../../cli/report/slim-run-report'
import { slimRunMutant } from '../../../cli/report/slim-run-mutant'
import { createRunReport } from '../../helpers/create-run-report'

describe('slimRunReport', () => {
  it('shapes each mutant as slimRunMutant does', () => {
    let report = createRunReport()

    expect(slimRunReport(report).mutants).toStrictEqual(
      report.mutants.map(mutant => slimRunMutant(mutant)),
    )
  })

  it('keeps the counts, scores, total duration and the run settings, without null fields', () => {
    let report = createRunReport()

    expect(slimRunReport(report)).toMatchObject({
      summary: {
        duration: { total: 1300 },
        totalCompileError: 1,
        totalErrorMutants: 1,
        coveredScore: 66.67,
        totalNoCoverage: 1,
        totalSurvived: 1,
        totalWarnings: 1,
        totalIgnored: 1,
        totalTimeout: 1,
        totalMutants: 7,
        totalKilled: 1,
        totalErrors: 0,
        totalTests: 3,
        totalBatch: 1,
        totalFiles: 1,
        passed: false,
        score: 50,
      },
      diagnostics: report.diagnostics,
      mootantVersion: '1.2.3',
      configHash: '0123abcd',
      preset: 'recommended',
      filteredById: false,
      incremental: false,
      runner: 'vitest',
      schemaVersion: 6,
      command: 'run',
      listed: 'all',
      mode: 'fast',
    })
    expect(Object.keys(slimRunReport(report))).not.toContain('since')
    expect(Object.keys(slimRunReport(report).summary)).not.toContain(
      'threshold',
    )
  })

  it('keeps the threshold and the revision of --since, and leaves out what is null', () => {
    let report = createRunReport()
    report.summary.threshold = 80
    report.summary.score = null
    report.summary.coveredScore = null
    report.summary.totalBatch = null
    report.since = { base: 'abc123', ref: 'main' }

    let slim = slimRunReport(report)

    expect(slim.since).toStrictEqual({ base: 'abc123', ref: 'main' })
    expect(slim.summary.threshold).toBe(80)
    expect(Object.keys(slim.summary)).not.toContain('score')
    expect(Object.keys(slim.summary)).not.toContain('coveredScore')
    expect(Object.keys(slim.summary)).not.toContain('totalBatch')
  })

  it('keeps the mark of parallel units only when they were on', () => {
    let report = createRunReport()

    expect(slimRunReport(report)).not.toHaveProperty('parallelUnits')

    report.parallelUnits = true

    expect(slimRunReport(report).parallelUnits).toBe(true)
  })

  it('keeps the plugins, also those without a version, only when there are some', () => {
    let report = createRunReport()

    expect(slimRunReport(report)).not.toHaveProperty('plugins')

    report.plugins = { acme: '2.0.1', bare: null }

    expect(slimRunReport(report).plugins).toStrictEqual({
      acme: '2.0.1',
      bare: null,
    })
  })

  it('puts the mutants last, after the counts, diagnostics and settings', () => {
    let report = createRunReport()
    report.since = { base: 'abc123', ref: 'main' }
    report.plugins = { acme: '2.0.1' }

    expect(Object.keys(slimRunReport(report))).toStrictEqual([
      'summary',
      'mootantVersion',
      'schemaVersion',
      'filteredById',
      'incremental',
      'diagnostics',
      'configHash',
      'command',
      'listed',
      'runner',
      'preset',
      'mode',
      'since',
      'plugins',
      'mutants',
    ])
  })
})
