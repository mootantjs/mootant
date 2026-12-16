import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { writeFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { buildPageReport } from '../../../cli/html/build-page-report'
import { buildHtmlReport } from '../../../cli/html/build-html-report'
import { createRunResult } from '../../helpers/create-run-result'
import { version } from '../../../package.json'

describe('buildPageReport', () => {
  let root = ''

  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'mootant-page-report-'))
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-16T21:52:04.120Z'))
  })

  afterEach(async () => {
    vi.useRealTimers()
    await rm(root, { recursive: true, force: true })
  })

  it('builds the report with the project of the root, the shortest unique ids, the version and the time now', async () => {
    await writeFile(path.join(root, 'package.json'), '{"name":"@acme/cart"}')
    let result = { ...createRunResult(), root }
    result.listedIds = [...result.listedIds, 'survived0002']

    expect(
      buildPageReport(result, {
        command: 'mootant run src --ui',
        recheck: 'mootant run src',
      }),
    ).toStrictEqual(
      buildHtmlReport(result, {
        date: '2026-12-16T21:52:04.120Z',
        command: 'mootant run src --ui',
        recheck: 'mootant run src',
        project: '@acme/cart',
        idLength: 12,
        version,
      }),
    )
  })
})
