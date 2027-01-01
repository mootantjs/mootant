import { describe, expect, it } from 'vitest'
import path from 'node:path'

import { getReportFiles } from '../../../core/run/get-report-files'

describe('getReportFiles', () => {
  let root = path.resolve('/project')
  let cwd = path.join(root, 'packages', 'app')
  let whole = { picked: false, root, cwd }
  let picked = { picked: true, root, cwd }

  it('writes no report unless the option or the configuration asks for one', () => {
    expect(getReportFiles(undefined, undefined, whole)).toStrictEqual([])
    expect(getReportFiles(undefined, [], whole)).toStrictEqual([])
  })

  it('resolves the paths of the option against the working directory, in their order', () => {
    expect(
      getReportFiles(
        ['mootant.sarif', '../reports/mootant.html', '/tmp/mootant.json'],
        undefined,
        whole,
      ),
    ).toStrictEqual([
      { file: path.join(cwd, 'mootant.sarif'), format: 'sarif' },
      {
        file: path.join(root, 'packages/reports/mootant.html'),
        format: 'html',
      },
      { file: path.resolve('/tmp/mootant.json'), format: 'json' },
    ])
  })

  it('resolves the paths of the configuration against the project root', () => {
    let html = { file: path.join(root, 'mootant.html'), format: 'html' }

    expect(getReportFiles(undefined, 'mootant.html', whole)).toStrictEqual([
      html,
    ])
    expect(
      getReportFiles(undefined, ['mootant.html', 'out/mootant.json'], whole),
    ).toStrictEqual([
      html,
      { file: path.join(root, 'out', 'mootant.json'), format: 'json' },
    ])
  })

  it('lets the option replace the reports of the configuration', () => {
    expect(
      getReportFiles(['mootant.json'], 'mootant.html', whole),
    ).toStrictEqual([{ file: path.join(cwd, 'mootant.json'), format: 'json' }])
    expect(getReportFiles([], 'mootant.html', whole)).toStrictEqual([])
  })

  it('lets a run of single mutants write only the reports of the option', () => {
    expect(getReportFiles(undefined, 'mootant.html', picked)).toStrictEqual([])
    expect(
      getReportFiles(['mootant.html'], 'mootant.json', picked),
    ).toStrictEqual([{ file: path.join(cwd, 'mootant.html'), format: 'html' }])
  })

  it('writes a path given twice once', () => {
    expect(
      getReportFiles(['mootant.json', './mootant.json'], undefined, whole),
    ).toStrictEqual([{ file: path.join(cwd, 'mootant.json'), format: 'json' }])
  })
})
