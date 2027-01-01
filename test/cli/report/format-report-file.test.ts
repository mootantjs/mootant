import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { ReportFileContext } from '../../../cli/report/format-report-file'

import { formatSarifReport } from '../../../cli/report/format-sarif-report'
import { createGitLocator } from '../../../cli/report/create-git-locator'
import { formatReportFile } from '../../../cli/report/format-report-file'
import { formatRunReport } from '../../../cli/report/format-run-report'
import { buildRunReport } from '../../../cli/report/build-run-report'
import { createRunResult } from '../../helpers/create-run-result'
import { createTextStyle } from '../../helpers/create-text-style'

describe('formatReportFile', () => {
  let result = createRunResult()
  let recheck = 'mootant run src'
  let getRepository = vi.fn<ReportFileContext['getRepository']>()
  let context = {
    report: buildRunReport(result, { all: false, recheck }),
    command: 'mootant run src --report mootant.html',
    getRepository,
    recheck,
    result,
  }

  beforeEach(() => {
    getRepository.mockReset()
  })

  it('writes as JSON what --json --all --verbose prints, though the command prints fewer mutants', async () => {
    let printed = formatRunReport(
      buildRunReport(result, { all: true, recheck }),
      'json',
      {
        command: 'mootant run src',
        style: createTextStyle(),
        verbose: true,
        idLength: 4,
        recheck,
      },
    )

    expect(context.report.mutants.length).toBeLessThan(result.results.length)
    await expect(formatReportFile('json', context)).resolves.toStrictEqual({
      text: `${printed}\n`,
      note: null,
    })
    expect(getRepository).not.toHaveBeenCalled()
  })

  it('writes the mutants to act on as SARIF', async () => {
    let repository = {
      locate: createGitLocator(result.files),
      base: 'packages/app',
    }
    getRepository.mockResolvedValue(repository)

    await expect(formatReportFile('sarif', context)).resolves.toStrictEqual({
      text: formatSarifReport(
        context.report,
        repository.base,
        repository.locate,
      ).text,
      note: null,
    })
  })

  it('writes the page with the command lines of the run as HTML', async () => {
    let { note, text } = await formatReportFile('html', context)

    expect(text).toMatch(/^<!doctype html>/u)
    expect(text).toContain('"command":"mootant run src --report mootant.html"')
    expect(text).toContain('"recheck":"mootant run src"')
    expect(note).toBeNull()
    expect(getRepository).not.toHaveBeenCalled()
  })
})
