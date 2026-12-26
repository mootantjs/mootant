import { describe, expect, it } from 'vitest'

import type { FileView } from '../../../../types/html/file-view'

import { renderFileWorkspace } from '../../../../cli/html/client/render-file-workspace'
import { renderFilesView } from '../../../../cli/html/client/render-files-view'
import { createHtmlReport } from '../../../helpers/create-html-report'
import { indexReport } from '../../../../cli/html/client/index-report'
import { renderTree } from '../../../../cli/html/client/render-tree'
import { squashHtml } from '../../../helpers/squash-html'

describe('renderFilesView', () => {
  it('lays out the filtered file list and the shown file', () => {
    let index = indexReport(createHtmlReport())
    let view: FileView = {
      file: index.files[0]!,
      showSkipped: false,
      treeQuery: 'cart',
      selected: null,
      filter: 'all',
      skip: null,
    }
    let html = squashHtml(renderFilesView(index, view))

    expect(html).toContain(squashHtml('value="cart" data-tree-filter'))
    expect(html).toContain(
      squashHtml(renderTree(index.files, view.file, 'cart')),
    )
    expect(html).toContain(
      squashHtml(
        `<div class="file-workspace" id="workspace">${renderFileWorkspace(index, view)}</div>`,
      ),
    )
  })
})
