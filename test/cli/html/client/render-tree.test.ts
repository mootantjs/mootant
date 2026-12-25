import { describe, expect, it } from 'vitest'

import type { IndexedFile } from '../../../../types/html/indexed-file'

import { createHtmlReport } from '../../../helpers/create-html-report'
import { indexReport } from '../../../../cli/html/client/index-report'
import { renderTree } from '../../../../cli/html/client/render-tree'
import { squashHtml } from '../../../helpers/squash-html'

/**
 * Paths of a report of these tests, in report order: files of the root and of
 * three directories, never next to another file of their directory, with one
 * name in two directories, capitals, spaces, a `#` and a `:`.
 */
const PATHS = [
  'src/Cart.ts',
  'index.ts',
  'my app/#1: a.ts',
  'src/a.ts',
  'Config.ts',
  'my app/a.ts',
  'src/lib/cart.ts',
  'src/b.ts',
]

/**
 * Indexes a report of the files of `PATHS`, which have no mutants.
 *
 * @returns Files of a fresh index, in report order.
 */
function indexPaths(): IndexedFile[] {
  return indexReport({
    ...createHtmlReport(),
    files: PATHS.map(file => ({ parsed: true, source: '', file })),
    mutants: [],
    skipped: [],
  }).files
}

/**
 * Lists the rows of a tree.
 *
 * @param html - HTML of the tree.
 * @returns Texts of the headings and names of the files, in order.
 */
function listRows(html: string): string[] {
  return [
    ...html.matchAll(
      /class="(?:tree-directory[^"]*|file-name)">(?<text>[^<]+)</gu,
    ),
  ].map(match => match.groups!['text']!)
}

describe('renderTree', () => {
  let report = createHtmlReport()
  report.files.push(
    { file: 'index.ts', parsed: true, source: 'x' },
    { file: 'src/a.ts', parsed: true, source: '' },
  )
  report.mutants.push({
    ...report.mutants[0]!,
    status: 'Error',
    id: 'other',
    start: 0,
    file: 1,
    end: 1,
  })
  let index = indexReport(report)

  it('groups files by directory with their badges, the files of the root last under ./', () => {
    let html = renderTree(index.files, index.files[0]!, '')

    expect(squashHtml(html)).toBe(
      squashHtml(
        '<li class="tree-directory">src/</li><li><a class="tree-file nested" href="#/file/src/a.ts"><span class="file-name">a.ts</span></a></li><li><a class="tree-file nested" href="#/file/src/cart.ts" aria-current="page"><span class="file-name">cart.ts</span><span class="tally status-survived" title="1 survived">1</span><span class="tally status-no-coverage" title="1 without coverage">1</span><span class="tally status-error" title="1 error">1</span></a></li><li class="tree-directory tree-root">./</li><li><a class="tree-file" href="#/file/index.ts"><span class="file-name">index.ts</span><span class="tally status-error" title="1 error">1</span></a></li>',
      ),
    )
  })

  it('puts no heading over the files of the root when they are all there is', () => {
    expect(squashHtml(renderTree(index.files, null, 'index'))).toBe(
      squashHtml(
        '<li><a class="tree-file" href="#/file/index.ts"><span class="file-name">index.ts</span><span class="tally status-error" title="1 error">1</span></a></li>',
      ),
    )
  })

  it('keeps the files whose path has the text', () => {
    expect(squashHtml(renderTree(index.files, null, 'CART'))).not.toContain(
      squashHtml('index.ts'),
    )
    expect(squashHtml(renderTree(index.files, null, 'none'))).toBe(
      squashHtml('<li class="tree-empty">No file matches.</li>'),
    )
  })

  it.each([
    [
      '',
      [
        'my app/',
        '#1: a.ts',
        'a.ts',
        'src/',
        'a.ts',
        'b.ts',
        'Cart.ts',
        'src/lib/',
        'cart.ts',
        './',
        'Config.ts',
        'index.ts',
      ],
    ],
    ['cart', ['src/', 'Cart.ts', 'src/lib/', 'cart.ts']],
    ['SRC/CART', ['src/', 'Cart.ts']],
    ['config', ['Config.ts']],
    ['My App', ['my app/', '#1: a.ts', 'a.ts']],
    [' a.', ['my app/', '#1: a.ts']],
    ['#1', ['my app/', '#1: a.ts']],
    [':', ['my app/', '#1: a.ts']],
    ['none', []],
  ])('gathers the files that match %j by directory', (query, expected) => {
    expect(listRows(renderTree(indexPaths(), null, query))).toStrictEqual(
      expected,
    )
  })

  it('escapes a space, # and : in the link of a file', () => {
    let files = indexPaths()

    expect(squashHtml(renderTree(files, files[2]!, '#1'))).toBe(
      squashHtml(
        '<li class="tree-directory">my app/</li><li><a class="tree-file nested" href="#/file/my%20app/%231%3A%20a.ts" aria-current="page"><span class="file-name">#1: a.ts</span></a></li>',
      ),
    )
  })

  it('marks the current file alone, and no file when the filter hides it', () => {
    let files = indexPaths()
    let current = files[3]!

    expect(
      squashHtml(renderTree(files, current, '')).match(
        /href="[^"]+" aria-current="page"/gu,
      ),
    ).toStrictEqual(['href="#/file/src/a.ts" aria-current="page"'])
    expect(renderTree(files, current, 'cart')).not.toContain('aria-current')
  })

  it('filters the same files again from the start and leaves them as they were', () => {
    let files = indexPaths()
    let whole = renderTree(files, null, '')
    let narrow = renderTree(files, null, 'cart')

    expect(renderTree(files, null, 'none')).toBe(
      '<li class="tree-empty">No file matches.</li>',
    )
    expect(renderTree(files, null, 'cart')).toBe(narrow)
    expect(renderTree(files, null, '')).toBe(whole)
    expect(files).toStrictEqual(indexPaths())
  })
})
