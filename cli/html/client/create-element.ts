import { setMarkup } from './set-markup'

/**
 * Creates the element of a piece of markup of the report's renderers, which
 * escape every value of the report.
 *
 * @param document - Page the element is for.
 * @param markup - HTML of one element.
 * @returns The element, not yet in the page.
 */
export function createElement(document: Document, markup: string): HTMLElement {
  let template = document.createElement('template')
  setMarkup(template, markup)
  return template.content.firstElementChild as HTMLElement
}
