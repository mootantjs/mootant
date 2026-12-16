import { createElement } from './create-element'
import { getLiveIcon } from './get-live-icon'
import { escapeHtml } from './escape-html'
import { parseRoute } from './parse-route'

/**
 * Adds a Re-check button above the command of the panel of the selected mutant,
 * for a run of that mutant alone from the page of `mootant run --ui`. The
 * mutant is the one the location names, by its id or the first id it starts, as
 * the report finds it. An ignored mutant has no command, so it gets no button
 * either.
 *
 * @param document - Page of the report.
 * @param ids - Ids of the mutants of the report, in its order.
 * @param disabled - Whether the button does nothing for now.
 */
export function decorateMutantPanel(
  document: Document,
  ids: readonly string[],
  disabled: boolean,
): void {
  let actions = document.querySelector('#panel .actions')
  let route = parseRoute(document.defaultView!.location.hash)
  if (
    !actions ||
    actions.querySelector('[data-live-mutant]') ||
    route.name !== 'mutant'
  ) {
    return
  }
  let id =
    ids.includes(route.id) ?
      route.id
    : ids.find(entry => entry.startsWith(route.id))
  if (id !== undefined) {
    actions.prepend(
      createElement(
        document,
        `<button class="text-button" type="button" data-live-mutant="${escapeHtml(id)}" aria-disabled="${disabled}">${getLiveIcon('refresh')}Re-check</button>`,
      ),
    )
  }
}
