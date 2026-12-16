import type { ListReportMutator } from '../../../types/report/list-report-mutator'

import { escapeHtml } from './escape-html'
import { getIcon } from './get-icon'
import { html } from './html'

/**
 * Links content to the page that documents a mutator, in a new tab, with an
 * external-link icon after it. The link is labeled with the id of the mutator,
 * so an empty content makes a link of the icon alone.
 *
 * @param mutator - Mutator of the report.
 * @param content - HTML shown in the link before the icon, or an empty string.
 * @returns The link, or the content alone when the mutator has no page.
 */
export function renderDocumentationLink(
  mutator: ListReportMutator,
  content: string,
): string {
  if (mutator.url === null) {
    return content
  }
  let label = escapeHtml(`Documentation of ${mutator.id}`)
  return html`<a
    class="documentation-link"
    href="${escapeHtml(mutator.url)}"
    target="_blank"
    rel="noopener noreferrer"
    title="${label}"
    aria-label="${label}"
    >${content}${getIcon('external-link')}</a
  >`
}
