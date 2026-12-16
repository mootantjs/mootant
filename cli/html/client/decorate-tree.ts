import { isProjectPath } from './is-project-path'
import { createElement } from './create-element'
import { getLiveIcon } from './get-live-icon'
import { escapeHtml } from './escape-html'
import { parseRoute } from './parse-route'

/**
 * Slash at the end of the name of a folder in the file list.
 */
const TRAILING_SLASH = /\/$/u

/**
 * Adds a Run button to each folder and file of the file list that does not have
 * one yet, for a run of that folder or file from the page of `mootant run
 * --ui`. Folders and files outside the project root get none, nor does the
 * heading of the files of the root.
 *
 * @param document - Page of the report.
 * @param disabled - Whether the buttons do nothing for now.
 */
export function decorateTree(document: Document, disabled: boolean): void {
  let rows = [
    ...[...document.querySelectorAll('.tree-directory:not(.tree-root)')].map(
      row => ({
        path: row.textContent.replace(TRAILING_SLASH, ''),
        label: row.textContent,
        row,
      }),
    ),
    ...[...document.querySelectorAll('.tree-file')].map(link => {
      let path = parseRoute(link.getAttribute('href')!)
      let file = path.name === 'files' ? (path.path ?? '') : ''
      return { row: link.parentElement!, label: file, path: file }
    }),
  ]
  for (let { label, path, row } of rows) {
    if (path !== '' && isProjectPath(path) && !row.querySelector('.live-run')) {
      row.append(
        createElement(
          document,
          `<button class="live-run" type="button" data-live-path="${escapeHtml(path)}" aria-label="Run ${escapeHtml(label)}" title="Run ${escapeHtml(label)}" aria-disabled="${disabled}">${getLiveIcon('player-play')}</button>`,
        ),
      )
    }
  }
}
