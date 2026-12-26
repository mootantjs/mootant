import type { ReportIndex } from '../../../types/html/report-index'
import type { FileView } from '../../../types/html/file-view'

import { renderFileWorkspace } from './render-file-workspace'
import { renderTree } from './render-tree'
import { escapeHtml } from './escape-html'
import { getIcon } from './get-icon'
import { html } from './html'

/**
 * Renders the files page, laid out like a page of the docs guide: the file list
 * on the side, then the shown file with its panel.
 *
 * @param index - Index of the report.
 * @param view - What the page shows.
 * @returns HTML of the page.
 */
export function renderFilesView(index: ReportIndex, view: FileView): string {
  return html`<div class="files-layout container">
    <nav
      class="tree"
      aria-label="Files"
    >
      <button
        class="tree-toggle"
        type="button"
        aria-expanded="false"
        aria-controls="file-list"
        data-toggle-tree
      >
        Browse files ${getIcon('chevron-right')}
      </button>
      <div
        id="file-list"
        data-scrollbar
      >
        <label class="filter"
          >${getIcon('filter')}<input
            type="text"
            placeholder="Filter files"
            value="${escapeHtml(view.treeQuery)}"
            data-tree-filter
            aria-label="Filter files"
        /></label>
        <ul
          class="tree-list"
          id="tree"
        >
          ${renderTree(index.files, view.file, view.treeQuery)}
        </ul>
        <p class="tree-note">
          Green badges count survivors. Outlined badges count mutants without
          coverage.
        </p>
      </div>
    </nav>
    <div
      class="file-workspace"
      id="workspace"
    >
      ${renderFileWorkspace(index, view)}
    </div>
  </div>`
}
