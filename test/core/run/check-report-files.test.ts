import {
  writeFile,
  realpath,
  mkdtemp,
  symlink,
  link,
  rm,
} from 'node:fs/promises'
import { beforeEach, afterEach, describe, expect, it } from 'vitest'
import { tmpdir } from 'node:os'
import path from 'node:path'

import type { ReportFile } from '../../../types/run/report-file'

import { checkReportFiles } from '../../../core/run/check-report-files'

describe('checkReportFiles', () => {
  let directory: string
  let config: string

  beforeEach(async () => {
    directory = await realpath(await mkdtemp(path.join(tmpdir(), 'mootant-')))
    config = path.join(directory, 'mootant.json')
    await writeFile(config, '{}')
  })

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true })
  })

  /**
   * Builds the JSON report files of a run.
   *
   * @param names - Names of the files in the directory of the test.
   * @returns The report files.
   */
  function json(...names: string[]): ReportFile[] {
    return names.map(name => ({
      file: path.join(directory, name),
      format: 'json',
    }))
  }

  it('takes other files, whether they exist or not', async () => {
    await writeFile(path.join(directory, 'old.json'), '{}')

    await expect(
      checkReportFiles(json('old.json', 'out/new.json'), config),
    ).resolves.toBeUndefined()
  })

  it('takes any file without a configuration file', async () => {
    await expect(
      checkReportFiles(json('mootant.json'), null),
    ).resolves.toBeUndefined()
  })

  it('rejects the configuration file among other reports', async () => {
    await expect(
      checkReportFiles(json('new.json', 'mootant.json'), config),
    ).rejects.toThrow(
      `The report ${config} would replace the configuration file; give it another path.`,
    )
  })

  it.each([
    ['symbolic', symlink],
    ['hard', link],
  ])('rejects a %s link to the configuration file', async (_, createLink) => {
    let linked = path.join(directory, 'linked.json')
    await createLink(config, linked)

    await expect(checkReportFiles(json('linked.json'), config)).rejects.toThrow(
      `The report ${linked} would replace`,
    )
  })

  it.each([
    ['symbolic', symlink],
    ['hard', link],
  ])(
    'rejects a report that is a %s link to a report of another format',
    async (_, createLink) => {
      let html = path.join(directory, 'report.html')
      let target = path.join(directory, 'report.json')
      await writeFile(target, '{}')
      await createLink(target, html)

      await expect(
        checkReportFiles(
          [...json('report.json'), { format: 'html', file: html }],
          null,
        ),
      ).rejects.toThrow(
        `The reports ${target} and ${html} would be written to the same file; give them different paths.`,
      )
    },
  )

  it('rejects a link to a report of another format that no run wrote yet', async () => {
    let html = path.join(directory, 'report.html')
    await symlink('report.json', html)

    await expect(
      checkReportFiles(
        [{ format: 'html', file: html }, ...json('report.json')],
        null,
      ),
    ).rejects.toThrow(
      `The reports ${html} and ${path.join(directory, 'report.json')} would be written to the same file`,
    )
  })

  it('takes two paths of one file for reports of one format', async () => {
    let old = path.join(directory, 'old.json')
    await writeFile(old, '{}')
    await link(old, path.join(directory, 'same.json'))

    await expect(
      checkReportFiles(json('old.json', 'same.json'), config),
    ).resolves.toBeUndefined()
  })
})
