// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'

import type { ReportIndex } from '../../../../types/html/report-index'

import { renderFilesView } from '../../../../cli/html/client/render-files-view'
import { decorateTree } from '../../../../cli/html/client/decorate-tree'
import { createHtmlReport } from '../../../helpers/create-html-report'
import { indexReport } from '../../../../cli/html/client/index-report'
import { renderTree } from '../../../../cli/html/client/render-tree'
import { setMarkup } from '../../../../cli/html/client/set-markup'

/**
 * Files of the report of these tests besides `src/cart.ts`: one at the root,
 * one in a nested folder with characters that markup escapes, and ones outside
 * the project root: above it, at an absolute path and on another drive.
 */
const FILES = [
  'index.ts',
  'src/lib/"a" & <b>.ts',
  '../shared/util.ts',
  '/abs/x.ts',
  'C:/x.ts',
]

/**
 * Shows the files page of the report of these tests, with its file list.
 *
 * @returns Index of the report.
 */
function show(): ReportIndex {
  let report = createHtmlReport()
  report.files.push(...FILES.map(file => ({ parsed: true, source: '', file })))
  let index = indexReport(report)
  setMarkup(
    document.body,
    `<main id="main">${renderFilesView(index, {
      file: index.files[0]!,
      showSkipped: false,
      selected: null,
      treeQuery: '',
      filter: 'all',
      skip: null,
    })}</main>`,
  )
  return index
}

/**
 * Describes the Run buttons of the page, in page order.
 *
 * @returns Path, label, title and state of each button.
 */
function describeButtons(): {
  path: undefined | string
  disabled: string | null
  label: string | null
  title: string
}[] {
  return [...document.querySelectorAll<HTMLElement>('.live-run')].map(
    button => ({
      disabled: button.getAttribute('aria-disabled'),
      label: button.getAttribute('aria-label'),
      path: button.dataset['livePath'],
      title: button.title,
    }),
  )
}

describe('decorateTree', () => {
  it.each([false, true])(
    'adds a Run button to each folder and file inside the project root and none outside it or to the heading of the root, disabled: %s',
    disabled => {
      show()
      decorateTree(document, disabled)
      let state = String(disabled)

      expect(describeButtons()).toStrictEqual([
        { label: 'Run src/', title: 'Run src/', disabled: state, path: 'src' },
        {
          label: 'Run src/cart.ts',
          title: 'Run src/cart.ts',
          path: 'src/cart.ts',
          disabled: state,
        },
        {
          label: 'Run src/lib/',
          title: 'Run src/lib/',
          path: 'src/lib',
          disabled: state,
        },
        {
          label: 'Run src/lib/"a" & <b>.ts',
          title: 'Run src/lib/"a" & <b>.ts',
          path: 'src/lib/"a" & <b>.ts',
          disabled: state,
        },
        {
          label: 'Run index.ts',
          title: 'Run index.ts',
          path: 'index.ts',
          disabled: state,
        },
      ])
      expect(document.querySelectorAll('.tree-directory')).toHaveLength(6)
      expect(document.querySelector('.tree-root > .live-run')).toBeNull()
      expect(document.querySelectorAll('.tree-file')).toHaveLength(6)
      expect(
        document.querySelectorAll('.tree-directory > .live-run'),
      ).toHaveLength(2)
      expect(
        document.querySelectorAll('li > .tree-file + .live-run'),
      ).toHaveLength(3)
      expect(
        document.querySelector('.live-run svg')!.getAttribute('class'),
      ).toBe('icon icon-player-play')
    },
  )

  it('adds no second button to a row that has one, and adds buttons to rows shown again', () => {
    let index = show()
    decorateTree(document, true)
    decorateTree(document, false)

    expect(describeButtons()).toHaveLength(5)
    expect(
      document.querySelectorAll('.live-run[aria-disabled="true"]'),
    ).toHaveLength(5)
    setMarkup(
      document.querySelector('#tree')!,
      renderTree(index.files, null, 'lib'),
    )
    decorateTree(document, false)

    expect(describeButtons()).toStrictEqual([
      {
        label: 'Run src/lib/',
        title: 'Run src/lib/',
        disabled: 'false',
        path: 'src/lib',
      },
      {
        label: 'Run src/lib/"a" & <b>.ts',
        title: 'Run src/lib/"a" & <b>.ts',
        path: 'src/lib/"a" & <b>.ts',
        disabled: 'false',
      },
    ])
  })

  it('adds no button to a row of the file list that names no folder or file', () => {
    setMarkup(
      document.body,
      '<ul class="tree-list" id="tree"><li class="tree-directory">/</li><li><a class="tree-file" href="#/files">Files</a></li><li><a class="tree-file" href="#/mutants">Mutants</a></li></ul>',
    )
    decorateTree(document, false)

    expect(document.querySelector('.live-run')).toBeNull()
  })
})
